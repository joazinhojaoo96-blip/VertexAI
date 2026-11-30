import { key } from './config.js';

export type SearchResult = {
  title: string;
  url: string;
  snippet: string;
  source: string;
};

function clean(value: string): string {
  return value
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function brave(query: string): Promise<SearchResult[]> {
  const apiKey = key('braveApiKey');
  if (!apiKey) return [];

  const response = await fetch(
    `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=6`,
    {
      headers: {
        Accept: 'application/json',
        'X-Subscription-Token': apiKey,
      },
    },
  );
  if (!response.ok) return [];

  const json: any = await response.json();
  return (json.web?.results ?? []).slice(0, 6).map((item: any) => ({
    title: clean(String(item.title ?? '')),
    url: String(item.url ?? ''),
    snippet: clean(String(item.description ?? '')),
    source: 'Brave',
  }));
}

async function tavily(query: string): Promise<SearchResult[]> {
  const apiKey = key('tavilyApiKey');
  if (!apiKey) return [];

  const response = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      search_depth: 'basic',
      max_results: 6,
      include_answer: false,
    }),
  });
  if (!response.ok) return [];

  const json: any = await response.json();
  return (json.results ?? []).slice(0, 6).map((item: any) => ({
    title: clean(String(item.title ?? '')),
    url: String(item.url ?? ''),
    snippet: clean(String(item.content ?? '')),
    source: 'Tavily',
  }));
}

async function duckduckgo(query: string): Promise<SearchResult[]> {
  const response = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    },
  });
  if (!response.ok) return [];

  const html = await response.text();
  const blocks = html.match(/<div class="result results_links[\s\S]*?<div class="clearfix"><\/div>/g) ?? [];
  return blocks.slice(0, 6).map((block) => {
    const href = block.match(/result__a" href="([^"]+)"/)?.[1] ?? '';
    const title = clean(block.match(/result__a"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? '');
    const snippet = clean(block.match(/result__snippet"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? '');
    let url = clean(href);
    if (url.includes('uddg=')) {
      try {
        url = decodeURIComponent(new URL(`https:${url}`).searchParams.get('uddg') ?? url);
      } catch {
        url = clean(href);
      }
    }
    return { title, url, snippet, source: 'Web' };
  });
}

export async function webSearch(query: string): Promise<SearchResult[]> {
  const safeQuery = query.trim().slice(0, 400);
  if (!safeQuery) return [];

  for (const runner of [brave, tavily, duckduckgo]) {
    try {
      const results = await runner(safeQuery);
      if (results.length) return results;
    } catch {
      continue;
    }
  }
  return [];
}

export function formatSearchResults(results: SearchResult[], query: string): string {
  if (!results.length) return `Nenhum resultado encontrado para: ${query}`;
  const lines = results.map(
    (item, index) => `${index + 1}. ${item.title}\n   ${item.url}\n   ${item.snippet}`,
  );
  return `RESULTADOS DA WEB PARA "${query}":\n${lines.join('\n')}`;
}
