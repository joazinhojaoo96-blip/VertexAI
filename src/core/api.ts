import type { Message, SearchSource, VertexSettings } from './types';

export const API_BASE = (import.meta.env.VITE_VERTEX_API_URL || '').replace(/\/$/, '');

function endpoint(path: string): string {
  return `${API_BASE}${path}`;
}

export type StreamHandlers = {
  onStatus: (text: string) => void;
  onDelta: (text: string) => void;
  onImages: (images: string[]) => void;
  onSources: (sources: SearchSource[]) => void;
  onDone: (images: string[]) => void;
  onError: (message: string) => void;
};

export async function streamChat(
  messages: Pick<Message, 'role' | 'content'>[],
  settings: VertexSettings,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(endpoint('/api/chat'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages,
      fullAccess: settings.fullAccess,
      personality: settings.personality,
    }),
    signal,
  });

  if (!response.ok || !response.body) {
    handlers.onError(`HTTP ${response.status}`);
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      let event = 'message';
      let data = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      if (!data) {
        boundary = buffer.indexOf('\n\n');
        continue;
      }

      try {
        const payload = JSON.parse(data);
        if (event === 'status') handlers.onStatus(String(payload.text ?? ''));
        if (event === 'delta') handlers.onDelta(String(payload.text ?? ''));
        if (event === 'images') handlers.onImages(Array.isArray(payload.images) ? payload.images : []);
        if (event === 'tool' && Array.isArray(payload.meta?.results)) handlers.onSources(payload.meta.results);
        if (event === 'done') handlers.onDone(Array.isArray(payload.images) ? payload.images : []);
        if (event === 'error') handlers.onError(String(payload.message ?? 'Erro no servidor'));
      } catch {
        // bloco incompleto: ignora
      }
      boundary = buffer.indexOf('\n\n');
    }
  }
}

export async function transcribe(audio: Blob): Promise<string> {
  const form = new FormData();
  form.append('audio', audio, 'voice.m4a');
  const response = await fetch(endpoint('/api/transcribe'), { method: 'POST', body: form });
  const json = await response.json();
  if (!response.ok) throw new Error(json.error || 'Falha na transcricao');
  return String(json.text ?? '');
}

export async function speak(text: string): Promise<Blob> {
  const response = await fetch(endpoint('/api/speak'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) {
    const json = await response.json().catch(() => ({}));
    throw new Error(json.error || 'Falha na fala');
  }
  return response.blob();
}

export async function searchWeb(query: string): Promise<SearchSource[]> {
  const response = await fetch(endpoint('/api/search'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(json.error || 'Falha na busca');
  return json.results ?? [];
}

export async function generateImage(prompt: string, size = '1024x1024'): Promise<string> {
  const response = await fetch(endpoint('/api/image'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, size }),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(json.error || 'Falha ao criar imagem');
  return String(json.dataUrl ?? '');
}

export async function generateFrames(prompt: string, count: number): Promise<string[]> {
  const response = await fetch(endpoint('/api/frames'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, count }),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(json.error || 'Falha nos frames');
  return (json.frames ?? []).map((frame: any) => frame.dataUrl);
}

export type ModelInfo = { id: string; label: string; note: string };

export type ApiConfigView = {
  keys: Record<'openaiApiKey' | 'deepgramApiKey' | 'braveApiKey' | 'tavilyApiKey', boolean>;
  llmBaseUrl: string;
  llmModel: string;
  imageModel: string;
  imageSize: string;
  freeLlmModel: string;
  sttModel: string;
  sttLanguage: string;
  ttsModel: string;
  configFile: string;
};

export type ApiConfigPatch = Partial<{
  openaiApiKey: string;
  deepgramApiKey: string;
  braveApiKey: string;
  tavilyApiKey: string;
  llmBaseUrl: string;
  llmModel: string;
  imageModel: string;
  imageSize: string;
  freeLlmModel: string;
  sttModel: string;
  sttLanguage: string;
  ttsModel: string;
}>;

export async function getApiConfig(): Promise<ApiConfigView> {
  try {
    const response = await fetch(endpoint('/api/config'));
    if (!response.ok) throw new Error('config');
    return await response.json();
  } catch {
    return {
      keys: { openaiApiKey: false, deepgramApiKey: false, braveApiKey: false, tavilyApiKey: false },
      llmBaseUrl: 'https://api.openai.com/v1',
      llmModel: 'gpt-5.2',
      imageModel: 'gpt-image-2.5-flare',
      imageSize: '1024x1024',
      freeLlmModel: 'openai',
      sttModel: 'nova-3',
      sttLanguage: 'multi',
      ttsModel: 'aura-2-thalia-en',
      configFile: '',
    };
  }
}

export async function saveApiConfig(patch: ApiConfigPatch): Promise<ApiConfigView> {
  const response = await fetch(endpoint('/api/config'), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(json.error || 'Falha ao salvar API');
  return json.config;
}

export async function testApiConfig(which: 'openai' | 'deepgram' | 'brave' | 'tavily'): Promise<{ ok: boolean; status?: number; error?: string }> {
  const response = await fetch(endpoint('/api/config/test'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ which }),
  });
  return await response.json();
}


export async function listModels(): Promise<{ models: ModelInfo[]; engine: string }> {
  try {
    const response = await fetch(endpoint('/api/models'));
    if (!response.ok) throw new Error('models');
    return await response.json();
  } catch {
    return { models: [{ id: 'openai', label: 'Vertex', note: 'modelo integrado' }], engine: 'integrado' };
  }
}
