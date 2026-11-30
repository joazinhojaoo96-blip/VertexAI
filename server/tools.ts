import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { generateFrames, generateImage } from './images.js';
import { formatSearchResults, webSearch } from './search.js';
import { findSkills, renderSkill } from './skills.js';

export type ToolContext = {
  fullAccess: boolean;
  onStatus?: (label: string) => void;
};

export type ToolDefinition = {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export const baseTools: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Pesquisa na web em tempo real e retorna titulos, URLs e trechos.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Termo de busca' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'generate_image',
      description: 'Cria uma imagem a partir de um prompt, como o gerador de imagens do ChatGPT.',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Descricao detalhada da imagem' },
          size: { type: 'string', description: 'Tamanho, por exemplo 1024x1024' },
        },
        required: ['prompt'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'generate_frames',
      description: 'Cria uma sequencia de frames de imagem para storyboard ou animacao.',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Descricao da cena' },
          count: { type: 'integer', description: 'Quantidade de frames, de 2 a 12' },
        },
        required: ['prompt', 'count'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'use_skill',
      description: 'Consulta o roteiro interno de uma habilidade da Vertex (pesquisa, imagem, frames, codigo, voz, escrita, build mobile).',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Nome ou tema da habilidade, por exemplo: pesquisa, imagem, frames, codigo' },
        },
        required: ['query'],
      },
    },
  },
];

export const fullAccessTools: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'execute_command',
      description: 'Executa um comando no ambiente autorizado e retorna stdout e stderr.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Comando a executar' },
          cwd: { type: 'string', description: 'Diretorio de execucao, opcional' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Le um arquivo de texto do ambiente autorizado.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Escreve um arquivo de texto no ambiente autorizado.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_directory',
      description: 'Lista arquivos e pastas de um diretorio.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      },
    },
  },
];

function resolveWorkdir(input?: string): string {
  const root = path.resolve(process.env.VERTEX_WORKDIR || process.cwd());
  if (!input) return root;
  const target = path.resolve(root, input);
  return target.startsWith(root) ? target : root;
}

async function executeCommand(command: string, cwd?: string): Promise<string> {
  if (!command.trim()) return 'Comando vazio.';
  const workdir = resolveWorkdir(cwd);

  return new Promise((resolve) => {
    const child = spawn(command, {
      shell: true,
      cwd: workdir,
      env: process.env,
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    const limit = 120000;
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      if (!settled) {
        settled = true;
        resolve(JSON.stringify({ stdout, stderr: `${stderr}\n[Vertex] timeout apos 120s`, killed: true }));
      }
    }, limit);

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > limit) {
        child.kill('SIGKILL');
      }
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > limit) {
        child.kill('SIGKILL');
      }
    });
    child.on('error', (error) => {
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        resolve(JSON.stringify({ stdout, stderr: error.message }));
      }
    });
    child.on('close', (code) => {
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        resolve(
          JSON.stringify({
            stdout: stdout.slice(0, limit),
            stderr: stderr.slice(0, limit),
            exitCode: code,
            cwd: workdir,
          }),
        );
      }
    });
  });
}

export async function runTool(
  name: string,
  args: Record<string, any>,
  context: ToolContext,
): Promise<{ content: string; images?: string[]; meta?: Record<string, unknown> }> {
  if (name === 'use_skill') {
    const query = String(args.query ?? '');
    context.onStatus?.(`Consultando habilidade: ${query || 'visao geral'}`);
    const skills = findSkills(query);
    return { content: skills.map(renderSkill).join('\n\n'), meta: { skills: skills.map((s) => s.id) } };
  }

  if (name === 'web_search') {
    context.onStatus?.(`Pesquisando: ${args.query}`);
    const results = await webSearch(String(args.query ?? ''));
    return { content: formatSearchResults(results, String(args.query ?? '')), meta: { results } };
  }

  if (name === 'generate_image') {
    context.onStatus?.('Criando imagem');
    const image = await generateImage(String(args.prompt ?? ''), String(args.size ?? '1024x1024'));
    return {
      content: `Imagem criada. Prompt: ${args.prompt}`,
      images: [image.dataUrl],
      meta: { image },
    };
  }

  if (name === 'generate_frames') {
    context.onStatus?.('Criando frames');
    const frames = await generateFrames(String(args.prompt ?? ''), Number(args.count ?? 4));
    return {
      content: `${frames.length} frames criados para: ${args.prompt}`,
      images: frames.map((frame) => frame.dataUrl),
      meta: { frames },
    };
  }

  if (name === 'execute_command') {
    if (!context.fullAccess) return { content: 'Acesso total desativado.' };
    context.onStatus?.('Executando comando');
    const output = await executeCommand(String(args.command ?? ''), args.cwd);
    return { content: output };
  }

  if (name === 'read_file') {
    if (!context.fullAccess) return { content: 'Acesso total desativado.' };
    context.onStatus?.('Lendo arquivo');
    const target = path.resolve(resolveWorkdir(), String(args.path ?? ''));
    const content = await fs.readFile(target, 'utf8');
    return { content: content.slice(0, 120000) };
  }

  if (name === 'write_file') {
    if (!context.fullAccess) return { content: 'Acesso total desativado.' };
    context.onStatus?.('Escrevendo arquivo');
    const target = path.resolve(resolveWorkdir(), String(args.path ?? ''));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, String(args.content ?? ''), 'utf8');
    return { content: `Arquivo escrito: ${target}` };
  }

  if (name === 'list_directory') {
    if (!context.fullAccess) return { content: 'Acesso total desativado.' };
    context.onStatus?.('Listando diretorio');
    const target = resolveWorkdir(String(args.path ?? '.'));
    const entries = await fs.readdir(target, { withFileTypes: true });
    return {
      content: entries
        .slice(0, 500)
        .map((entry) => `${entry.isDirectory() ? '[dir]' : '[file]'} ${entry.name}`)
        .join('\n'),
    };
  }

  return { content: `Ferramenta desconhecida: ${name}` };
}
