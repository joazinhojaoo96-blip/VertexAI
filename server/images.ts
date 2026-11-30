export type GeneratedImage = {
  dataUrl: string;
  source: string;
  revisedPrompt?: string;
};

function sizeToPixels(size: string): { width: number; height: number } {
  const match = size.match(/^(\d+)x(\d+)$/);
  if (!match) return { width: 1024, height: 1024 };
  const width = Math.min(1536, Math.max(512, Number(match[1])));
  const height = Math.min(1536, Math.max(512, Number(match[2])));
  return { width: Math.round(width / 16) * 16, height: Math.round(height / 16) * 16 };
}

async function openaiImage(prompt: string, size: string): Promise<GeneratedImage | null> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;

  const model = process.env.VERTEX_IMAGE_MODEL || 'gpt-image-2.5-flare';
  const response = await fetch(`${process.env.VERTEX_LLM_BASE_URL || 'https://api.openai.com/v1'}/images/generations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model,
      prompt,
      n: 1,
      size,
      output_format: 'png',
    }),
  });
  if (!response.ok) return null;

  const json: any = await response.json();
  const b64 = json.data?.[0]?.b64_json;
  if (!b64) return null;

  return {
    dataUrl: `data:image/png;base64,${b64}`,
    source: `Vertex Image · ${model}`,
    revisedPrompt: json.data?.[0]?.revised_prompt,
  };
}

async function pollinationsImage(prompt: string, size: string, seed: number): Promise<GeneratedImage> {
  const { width, height } = sizeToPixels(size);
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${width}&height=${height}&seed=${seed}&nologo=true&enhance=true`;
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Vertex/1.0 (+https://vertex.local)' },
  });
  if (!response.ok) throw new Error(`Falha ao gerar imagem: HTTP ${response.status}`);

  const array = Buffer.from(await response.arrayBuffer());
  const contentType = response.headers.get('content-type') || 'image/jpeg';
  return {
    dataUrl: `data:${contentType};base64,${array.toString('base64')}`,
    source: 'Vertex Image',
  };
}

export async function generateImage(
  prompt: string,
  size = process.env.VERTEX_IMAGE_SIZE || '1024x1024',
  seed = Date.now() % 100000,
): Promise<GeneratedImage> {
  const safePrompt = prompt.trim().slice(0, 32000);
  if (!safePrompt) throw new Error('Prompt de imagem vazio.');

  try {
    const primary = await openaiImage(safePrompt, size);
    if (primary) return primary;
  } catch {
    // fallback abaixo
  }
  return pollinationsImage(safePrompt, size, seed);
}

export async function generateFrames(prompt: string, count: number): Promise<GeneratedImage[]> {
  const total = Math.min(12, Math.max(2, Math.floor(count)));
  const frames: GeneratedImage[] = [];
  for (let index = 0; index < total; index += 1) {
    const progress = Math.round((index / Math.max(1, total - 1)) * 100);
    const framePrompt = `${prompt}. Frame ${index + 1} de ${total} de uma sequencia cinematografica, progresso ${progress}%, continuidade de cena, mesma personagem e mesmo estilo.`;
    frames.push(await generateImage(framePrompt, '1024x576', 4200 + index * 137));
  }
  return frames;
}
