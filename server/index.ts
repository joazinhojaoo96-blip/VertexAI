import 'dotenv/config';
import cors from 'cors';
import express, { type Request, type Response as ExpressResponse } from 'express';
import multer from 'multer';
import path from 'node:path';
import { buildSystemPrompt } from './prompt.js';
import { key, maskedConfig, saveConfig, setting } from './config.js';
import { speakText, transcribeAudio } from './deepgram.js';
import { generateFrames, generateImage } from './images.js';
import { formatSearchResults, webSearch } from './search.js';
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
  return setting('llmBaseUrl').replace(/\/$/, '');
}

async function callLLM(payload: Record<string, unknown>, stream = false): Promise<Response> {
  const apiKey = key('openaiApiKey');
  if (!apiKey) throw new Error('Modelo de linguagem nao configurado. Adicione a chave em Ajustes > API.');

  const response = await fetch(`${llmBase()}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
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

const FREE_LLM_URL = 'https://text.pollinations.ai/openai';

type FreeChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

async function freeLLM(messages: FreeChatMessage[]): Promise<string> {
  const response = await fetch(FREE_LLM_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: setting('freeLlmModel'), messages, stream: false }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Modelo da Vertex HTTP ${response.status}: ${detail.slice(0, 300)}`);
  }
  const json: any = await response.json();
  return String(json.choices?.[0]?.message?.content ?? '').trim();
}

async function streamChunks(text: string, onDelta: (text: string) => void): Promise<void> {
  const parts = text.match(/[\s\S]{1,24}/g) ?? [];
  for (const part of parts) {
    onDelta(part);
    await new Promise((resolve) => setTimeout(resolve, 12));
  }
}

const IMAGE_INTENT = /(imagem|desenhe|ilustra|foto|retrato|logo|banner|crie uma cena|draw|image)/i;
const SEARCH_INTENT = /(pesquis|noticia|hoje|atual|pre[cç]o|quanto custa|quem e|ultim|recente)/i;

async function fallbackChat(
  res: ExpressResponse,
  incoming: ChatMessage[],
  personality: string,
  fullAccess: boolean,
  collectedImages: string[],
): Promise<void> {
  const question = incoming.at(-1)?.content ?? '';
  let context = '';

  if (SEARCH_INTENT.test(question)) {
    sse(res, 'status', { text: 'Vertex está pesquisando na web' });
    const results = await webSearch(question);
    if (results.length) {
      context = `\n\nRESULTADOS DA WEB (use e cite com titulo e URL):\n${formatSearchResults(results, question)}`;
      sse(res, 'tool', { name: 'web_search', meta: { results } });
    }
  }

  if (IMAGE_INTENT.test(question)) {
    sse(res, 'status', { text: 'Vertex está criando imagem' });
    try {
      const image = await generateImage(question, setting('imageSize'));
      collectedImages.push(image.dataUrl);
      sse(res, 'images', { images: [image.dataUrl] });
    } catch (error) {
      sse(res, 'status', { text: 'Image indisponível no momento' });
    }
  }

  sse(res, 'status', { text: 'Vertex está pensando' });
  const system = buildSystemPrompt(fullAccess, personality)
    + '\n\nResponda em portugues do Brasil. Seja util e objetivo cite fontes quando houver resultados.';
  const promptMessages: FreeChatMessage[] = [
    { role: 'system', content: system.slice(0, 8000) },
    ...incoming.map((item) => ({ role: item.role as 'user' | 'assistant', content: item.content })),
    { role: 'user', content: `${question}${context}` },
  ];
  const answer = await freeLLM(promptMessages);
  sse(res, 'status', { text: 'Vertex está escrevendo' });
  await streamChunks(answer || 'Não consegui responder agora. Tente de novo.', (text) => sse(res, 'delta', { text }));
  sse(res, 'done', { images: collectedImages });
  res.end();
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    name: 'Vertex',
    creator: 'Nexo',
    voice: Boolean(key('deepgramApiKey')),
    languageModel: Boolean(key('openaiApiKey')),
    freeLanguageModel: true,
    webSearch: true,
    images: true,
    fullAccess: true,
    skills: SKILLS.length,
  });
});

app.get('/api/models', (_req, res) => {
  const apiKey = key('openaiApiKey');
  res.json({
    models: apiKey
      ? [
          { id: setting('llmModel'), label: 'Vertex Pro', note: 'modelo principal' },
          { id: 'vertex-lite', label: 'Vertex Rápida', note: 'respostas curtas' },
        ]
      : [{ id: 'openai', label: 'Vertex', note: 'modelo integrado' }],
    engine: apiKey ? 'api' : 'integrado',
  });
});

app.get('/api/config', (_req, res) => {
  res.json(maskedConfig());
});

app.put('/api/config', (req, res) => {
  try {
    const saved = saveConfig(req.body ?? {});
    res.json({ ok: true, config: maskedConfig(), savedFields: Object.keys(saved).filter((field) => saved[field as keyof typeof saved]) });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post('/api/config/test', async (req, res) => {
  const which = String(req.body?.which ?? 'openai');
  try {
    if (which === 'deepgram') {
      const response = await fetch('https://api.deepgram.com/v1/projects', {
        headers: { Authorization: `Token ${key('deepgramApiKey')}` },
      });
      res.json({ ok: response.ok, status: response.status });
      return;
    }
    if (which === 'brave') {
      const response = await fetch('https://api.search.brave.com/res/v1/web/search?q=vertex', {
        headers: { Accept: 'application/json', 'X-Subscription-Token': key('braveApiKey') },
      });
      res.json({ ok: response.ok, status: response.status });
      return;
    }
    if (which === 'tavily') {
      const response = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: key('tavilyApiKey'), query: 'vertex', max_results: 1 }),
      });
      res.json({ ok: response.ok, status: response.status });
      return;
    }
    const response = await fetch(`${llmBase()}/models`, {
      headers: { Authorization: `Bearer ${key('openaiApiKey')}` },
    });
    res.json({ ok: response.ok, status: response.status });
  } catch (error) {
    res.json({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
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
  const model = setting('llmModel');
  const collectedImages: string[] = [];

  try {
    if (!key('openaiApiKey')) {
      await fallbackChat(res, incoming, personality, fullAccess, collectedImages);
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
    const size = String(req.body?.size || setting('imageSize'));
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
