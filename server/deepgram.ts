const DEEPGRAM_BASE = 'https://api.deepgram.com/v1';
import { key, setting } from './config.js';

function requireKey(): string {
  const k = key('deepgramApiKey');
  if (!k) throw new Error('Chave de voz nao configurada. Va em Ajustes > API.');
  return k;
}

export async function transcribeAudio(buffer: Buffer, mimeType: string): Promise<string> {
  const apiKey = requireKey();
  const model = setting('sttModel');
  const language = setting('sttLanguage');
  const url = `${DEEPGRAM_BASE}/listen?model=${encodeURIComponent(model)}&language=${encodeURIComponent(language)}&punctuate=true&smart_format=true&diarize=false`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Token ${apiKey}`,
      'Content-Type': mimeType || 'audio/webm',
    },
    body: new Uint8Array(buffer),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Deepgram STT HTTP ${response.status}: ${detail.slice(0, 500)}`);
  }

  const json: any = await response.json();
  return (
    json.results?.channels?.[0]?.alternatives?.[0]?.transcript ||
    json.results?.channels?.[0]?.alternatives?.[0]?.paragraphs?.transcript ||
    ''
  );
}

export async function speakText(text: string): Promise<Buffer> {
  const apiKey = requireKey();
  const model = setting('ttsModel');
  const response = await fetch(`${DEEPGRAM_BASE}/speak?model=${encodeURIComponent(model)}&encoding=linear16&container=wav`, {
    method: 'POST',
    headers: {
      Authorization: `Token ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ text: text.slice(0, 5000) }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Deepgram TTS HTTP ${response.status}: ${detail.slice(0, 500)}`);
  }
  return Buffer.from(await response.arrayBuffer());
}
