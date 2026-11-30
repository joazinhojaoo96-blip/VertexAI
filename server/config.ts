import fs from 'node:fs';
import path from 'node:path';

/**
 * Configuracao de API trocada pelo usuario dentro do app.
 * As chaves ficam no servidor, num arquivo local, nunca no bundle do app.
 */
export type ApiConfig = {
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
};

const defaults: ApiConfig = {
  openaiApiKey: '',
  deepgramApiKey: '',
  braveApiKey: '',
  tavilyApiKey: '',
  llmBaseUrl: 'https://api.openai.com/v1',
  llmModel: 'gpt-5.2',
  imageModel: 'gpt-image-2.5-flare',
  imageSize: '1024x1024',
  freeLlmModel: 'openai',
  sttModel: 'nova-3',
  sttLanguage: 'multi',
  ttsModel: 'aura-2-thalia-en',
};

function configPath(): string {
  return path.resolve(
    process.env.VERTEX_CONFIG_FILE || path.join(process.env.VERTEX_WORKDIR || process.cwd(), 'data', 'vertex-config.json'),
  );
}

let cached: { mtime: number; value: ApiConfig } | null = null;

export function readConfig(): ApiConfig {
  const file = configPath();
  try {
    const stat = fs.statSync(file);
    if (cached && cached.mtime === stat.mtimeMs) return cached.value;
    const fromFile = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<ApiConfig>;
    const value = { ...defaults, ...fromFile };
    cached = { mtime: stat.mtimeMs, value };
    return value;
  } catch {
    cached = null;
    return { ...defaults };
  }
}

export function saveConfig(patch: Partial<ApiConfig>): ApiConfig {
  const current = readConfig();
  const next: ApiConfig = { ...current };
  for (const [key, raw] of Object.entries(patch)) {
    if (!(key in defaults) || typeof raw !== 'string') continue;
    const value = raw.trim();
    // string vazia = manter o valor atual; "__clear__" = apagar
    if (value === '') continue;
    (next as unknown as Record<string, string>)[key] = value === '__clear__' ? '' : value;
  }
  const file = configPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(temp, file);
  cached = null;
  return readConfig();
}

export function maskedConfig() {
  const cfg = readConfig();
  const env = process.env;
  return {
    keys: {
      openaiApiKey: Boolean(cfg.openaiApiKey || env.OPENAI_API_KEY),
      deepgramApiKey: Boolean(cfg.deepgramApiKey || env.DEEPGRAM_API_KEY),
      braveApiKey: Boolean(cfg.braveApiKey || env.BRAVE_SEARCH_API_KEY),
      tavilyApiKey: Boolean(cfg.tavilyApiKey || env.TAVILY_API_KEY),
    },
    llmBaseUrl: cfg.llmBaseUrl || env.VERTEX_LLM_BASE_URL || defaults.llmBaseUrl,
    llmModel: cfg.llmModel || env.VERTEX_LLM_MODEL || defaults.llmModel,
    imageModel: cfg.imageModel || env.VERTEX_IMAGE_MODEL || defaults.imageModel,
    imageSize: cfg.imageSize || env.VERTEX_IMAGE_SIZE || defaults.imageSize,
    freeLlmModel: cfg.freeLlmModel || env.VERTEX_FREE_LLM_MODEL || defaults.freeLlmModel,
    sttModel: cfg.sttModel || env.DEEPGRAM_STT_MODEL || defaults.sttModel,
    sttLanguage: cfg.sttLanguage || env.DEEPGRAM_STT_LANGUAGE || defaults.sttLanguage,
    ttsModel: cfg.ttsModel || env.DEEPGRAM_TTS_MODEL || defaults.ttsModel,
    configFile: configPath(),
  };
}

export function key(name: 'openaiApiKey' | 'deepgramApiKey' | 'braveApiKey' | 'tavilyApiKey'): string {
  const cfg = readConfig();
  const envKeys: Record<typeof name, string | undefined> = {
    openaiApiKey: process.env.OPENAI_API_KEY,
    deepgramApiKey: process.env.DEEPGRAM_API_KEY,
    braveApiKey: process.env.BRAVE_SEARCH_API_KEY,
    tavilyApiKey: process.env.TAVILY_API_KEY,
  };
  return cfg[name] || envKeys[name] || '';
}

export function setting(name: 'llmBaseUrl' | 'llmModel' | 'imageModel' | 'imageSize' | 'freeLlmModel' | 'sttModel' | 'sttLanguage' | 'ttsModel'): string {
  const cfg = readConfig();
  const envKeys: Record<typeof name, string | undefined> = {
    llmBaseUrl: process.env.VERTEX_LLM_BASE_URL,
    llmModel: process.env.VERTEX_LLM_MODEL,
    imageModel: process.env.VERTEX_IMAGE_MODEL,
    imageSize: process.env.VERTEX_IMAGE_SIZE,
    freeLlmModel: process.env.VERTEX_FREE_LLM_MODEL,
    sttModel: process.env.DEEPGRAM_STT_MODEL,
    sttLanguage: process.env.DEEPGRAM_STT_LANGUAGE,
    ttsModel: process.env.DEEPGRAM_TTS_MODEL,
  };
  return cfg[name] || envKeys[name] || defaults[name];
}
