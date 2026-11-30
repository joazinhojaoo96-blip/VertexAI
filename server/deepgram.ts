const DEEPGRAM_BASE = 'https://api.deepgram.com/v1';

function requireKey(): string {
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) throw new Error('DEEPGRAM_API_KEY nao configurada no servidor.');
  return key;
}

export async function transcribeAudio(buffer: Buffer, mimeType: string): Promise<string> {
  const key = requireKey();
  const model = process.env.DEEPGRAM_STT_MODEL || 'nova-3';
  const url = `${DEEPGRAM_BASE}/listen?model=${encodeURIComponent(model)}&language=multi&punctuate=true&smart_format=true&diarize=false`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Token ${key}`,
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
  const key = requireKey();
  const model = process.env.DEEPGRAM_TTS_MODEL || 'aura-2-thalia-en';
  const response = await fetch(`${DEEPGRAM_BASE}/speak?model=${encodeURIComponent(model)}&encoding=linear16&container=wav`, {
    method: 'POST',
    headers: {
      Authorization: `Token ${key}`,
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
