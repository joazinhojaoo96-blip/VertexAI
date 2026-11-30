import 'dotenv/config';
import cors from 'cors';
import express, { type Request, type Response as ExpressResponse } from 'express';
import multer from 'multer';
import path from 'node:path';
import { buildSystemPrompt } from './prompt.js';
import { speakText, transcribeAudio } from './deepgram.js';
import { generateFrames, generateImage } from './images.js';
import { webSearch } from './search.js';
import { SKILLS } from './skills.js';
import { baseTools, fullAccessTools, runTool, type ToolDefinition } from './tools.js';

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 },
});

app.use(cors());
app.use(express.json({ limit: '20mb' }));

type ChatMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_call_id?: string;
  name?: string;
};

function sse(res: ExpressResponse, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function llmBase(): string {
  return (process.env.VERTEX_LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
}

async function callLLM(payload: Record<string, unknown>, stream = false): Promise<Response> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('Modelo de linguagem nao configurado. Defina OPENAI_API_KEY no servidor.');

  const response = await fetch(`${llmBase()}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({ ...payload, stream }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`LLM HTTP ${response.status}: ${detail.slice(0, 800)}`);
  }
  return response;
}

async function parseUpstreamStream(response: Response, onDelta: (text: string) => void): Promise<void> {
  if (!response.body) throw new Error('Stream vazio do modelo.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const raw = trimmed.slice(5).trim();
      if (raw === '[DONE]') continue;
      try {
        const json: any = JSON.parse(raw);
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) onDelta(String(delta));
      } catch {
        continue;
      }
    }
  }
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    name: 'Vertex',
    creator: 'Nexo',
    voice: Boolean(process.env.DEEPGRAM_API_KEY),
    languageModel: Boolean(process.env.OPENAI_API_KEY),
    webSearch: true,
    images: true,
    fullAccess: true,
    skills: SKILLS.length,
  });
});

app.get('/api/skills', (_req, res) => {
  res.json({ skills: SKILLS });
});

app.post('/api/chat', async (req: Request, res: ExpressResponse) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');

  const body = req.body ?? {};
  const fullAccess = Boolean(body.fullAccess);
  const personality = String(body.personality || 'Direta, inteligente e criativa.');
  const incoming: ChatMessage[] = Array.isArray(body.messages)
    ? body.messages
        .filter((item: any) => item && (item.role === 'user' || item.role === 'assistant'))
        .slice(-30)
        .map((item: any) => ({ role: item.role, content: String(item.content ?? '').slice(0, 20000) }))
    : [];

  const messages: ChatMessage[] = [
    { role: 'system', content: buildSystemPrompt(fullAccess, personality) },
    ...incoming,
  ];

  const tools: ToolDefinition[] = fullAccess ? [...baseTools, ...fullAccessTools] : baseTools;
  const model = process.env.VERTEX_LLM_MODEL || 'gpt-5.2';
  const collectedImages: string[] = [];

  try {
    if (!process.env.OPENAI_API_KEY) {
      const prompt = incoming.at(-1)?.content ?? '';
      const results = await webSearch(prompt);
      const answer = results.length
        ? `Encontrei isso para você:\n\n${results.map((r) => `- [${r.title}](${r.url}) — ${r.snippet}`).join('\n')}`
        : 'Vertex está online. Configure o modelo de linguagem no servidor para respostas completas.';
      sse(res, 'delta', { text: answer });
      sse(res, 'done', { images: [] });
      res.end();
      return;
    }

    let completed = false;
    for (let step = 0; step < 8; step += 1) {
      sse(res, 'status', { text: step === 0 ? 'Vertex está pensando' : 'Vertex está organizando a resposta' });

      let completion: any;
      try {
        const response = await callLLM({ model, messages, tools, tool_choice: 'auto' });
        completion = await response.json();
      } catch (error) {
        const response = await callLLM({ model, messages });
        completion = await response.json();
      }

      const message = completion.choices?.[0]?.message;
      if (!message) throw new Error('Resposta invalida do modelo.');

      const toolCalls = message.tool_calls ?? [];
      if (!toolCalls.length) {
        messages.push({ role: 'assistant', content: String(message.content ?? '') });
        completed = true;
        break;
      }

      messages.push(message);
      for (const call of toolCalls) {
        const name = String(call.function?.name ?? '');
        let args: Record<string, any> = {};
        try {
          args = JSON.parse(call.function?.arguments ?? '{}');
        } catch {
          args = {};
        }

        try {
          const result = await runTool(name, args, {
            fullAccess,
            onStatus: (text) => sse(res, 'status', { text }),
          });
          if (result.images?.length) {
            collectedImages.push(...result.images);
            sse(res, 'images', { images: result.images });
          }
          if (result.meta) sse(res, 'tool', { name, meta: result.meta });
          messages.push({
            role: 'tool',
            tool_call_id: String(call.id ?? `${name}-${step}`),
            content: result.content.slice(0, 60000),
          });
        } catch (error) {
          messages.push({
            role: 'tool',
            tool_call_id: String(call.id ?? `${name}-${step}`),
            content: `Erro na ferramenta ${name}: ${error instanceof Error ? error.message : String(error)}`,
          });
        }
      }
    }

    if (!completed) {
      messages.push({ role: 'assistant', content: 'Limite de etapas atingido. Resuma o que foi feito.' });
    }

    sse(res, 'status', { text: 'Vertex está escrevendo' });
    const streamResponse = await callLLM({ model, messages }, true);
    await parseUpstreamStream(streamResponse, (text) => sse(res, 'delta', { text }));

    sse(res, 'done', { images: collectedImages });
    res.end();
  } catch (error) {
    sse(res, 'error', { message: error instanceof Error ? error.message : String(error) });
    res.end();
  }
});

app.post('/api/transcribe', upload.single('audio'), async (req, res) => {
  try {
    if (!req.file) throw new Error('Nenhum audio recebido.');
    const text = await transcribeAudio(req.file.buffer, req.file.mimetype);
    res.json({ text });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post('/api/speak', async (req, res) => {
  try {
    const text = String(req.body?.text ?? '').trim();
    if (!text) throw new Error('Texto vazio.');
    const audio = await speakText(text);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(audio.length));
    res.send(audio);
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post('/api/search', async (req, res) => {
  try {
    const query = String(req.body?.query ?? '').trim();
    const results = await webSearch(query);
    res.json({ query, results });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post('/api/image', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt ?? '').trim();
    const size = String(req.body?.size || process.env.VERTEX_IMAGE_SIZE || '1024x1024');
    const image = await generateImage(prompt, size);
    res.json(image);
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post('/api/frames', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt ?? '').trim();
    const count = Number(req.body?.count ?? 4);
    const frames = await generateFrames(prompt, count);
    res.json({ frames });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

const port = Number(process.env.PORT || 8787);
app.listen(port, '0.0.0.0', () => {
  console.log(`[Vertex] servidor ativo em http://0.0.0.0:${port}`);
  console.log(`[Vertex] workdir: ${path.resolve(process.env.VERTEX_WORKDIR || process.cwd())}`);
});
