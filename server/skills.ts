export type VertexSkill = {
  id: string;
  title: string;
  summary: string;
  triggers: string[];
  steps: string[];
  notes?: string;
};

/**
 * Catalogo de habilidades da Vertex.
 * Cada habilidade e um roteiro curto que a IA consulta antes de agir,
 * no mesmo espirito de "skills" que agentes de codigo usam.
 */
export const SKILLS: VertexSkill[] = [
  {
    id: 'web-research',
    title: 'Pesquisa profunda na web',
    summary: 'Pesquisar, comparar e resumir informacoes atuais com fontes citadas.',
    triggers: ['pesquise', 'pesquisar', 'noticias', 'hoje', 'atual', 'quem e', 'quanto custa', 'comparar'],
    steps: [
      'Reescreva o pedido em 1 a 3 consultas curtas e especificas.',
      'Chame web_search para cada consulta, uma por vez, com termos diferentes.',
      'Leia os trechos e descarte o que nao responde a pergunta.',
      'Cruze pelo menos duas fontes quando o dado for sensivel a tempo.',
      'Responda em portugues, com fatos primeiro e depois o contexto.',
      'Cite as fontes como [titulo](url) no fim da resposta.',
    ],
    notes: 'Se a busca voltar vazia, mude as palavras-chave em vez de repetir a mesma consulta.',
  },
  {
    id: 'image-create',
    title: 'Criacao de imagens',
    summary: 'Gerar imagens com prompt detalhado, estilo e composicao controlados.',
    triggers: ['crie uma imagem', 'gere uma imagem', 'desenhe', 'foto de', 'ilustracao', 'logo', 'banner'],
    steps: [
      'Extraia assunto, estilo, luz, paleta, angulo e formato do pedido.',
      'Escreva um prompt em ingles tecnico com 40 a 90 palavras.',
      'Inclua negativos implicitos: sem texto ilegivel, sem marca-dagua, sem distorcao.',
      'Chame generate_image com size adequado: 1024x1024 quadrado, 1024x1536 retrato, 1536x1024 paisagem.',
      'Se o usuario pedir variacoes, gere de novo com seed implicito (outra chamada).',
      'Descreva em uma frase o que foi gerado.',
    ],
    notes: 'Para personagens recorrentes, repita descricao fisica exata em cada prompt.',
  },
  {
    id: 'frames-storyboard',
    title: 'Frames e storyboard',
    summary: 'Criar sequencias coerentes de quadros para animacao, video ou storyboard.',
    triggers: ['frames', 'storyboard', 'quadros', 'sequencia', 'animacao', 'cena'],
    steps: [
      'Defina o arco: inicio, meio e fim em uma frase cada.',
      'Escolha quantidade de frames entre 4 e 8 para clareza.',
      'Mantenha personagem, figurino, paleta e lente identicos entre frames.',
      'Chame generate_frames com a descricao base e a contagem.',
      'Ordene os frames e descreva a progressao em uma linha por frame.',
    ],
  },
  {
    id: 'code-build',
    title: 'Programar e executar',
    summary: 'Escrever codigo completo, executar comandos e validar o resultado.',
    triggers: ['codigo', 'programa', 'script', 'erro', 'compilar', 'build', 'api', 'app'],
    steps: [
      'Antes de escrever, liste arquivos e leia os vizinhos com list_directory e read_file.',
      'Escreva o arquivo inteiro com write_file, sem trechos omitidos.',
      'Execute com execute_command e leia stdout e stderr.',
      'Corrija com base no erro real, nunca por palpite.',
      'So declare pronto depois de rodar e ver a saida correta.',
    ],
    notes: 'Acesso total precisa estar ligado para essas ferramentas.',
  },
  {
    id: 'voice-flow',
    title: 'Voz: ouvir e falar',
    summary: 'Transcrever fala do usuario e responder em audio.',
    triggers: ['voz', 'fale', 'ouvir', 'audio', 'microfone', 'transcrever'],
    steps: [
      'Use o botao de microfone para transcrever a fala.',
      'Se o texto vier cortado, peca para repetir so a parte faltante.',
      'Responda curto quando a resposta sera falada: 2 a 4 frases.',
      'Use o botao ouvir para reproduzir a resposta.',
    ],
  },
  {
    id: 'writing-scene',
    title: 'Escrita e narrativa',
    summary: 'Escrever cenas, roteiros e textos com detalhe sensorial e ritmo.',
    triggers: ['escreva', 'conto', 'historia', 'roteiro', 'cena', 'personagem'],
    steps: [
      'Abra com local, data e hora.',
      'Apresente o personagem com inventario fisico concreto.',
      'Use um pensamento interno por personagem por cena.',
      'Inclua pelo menos tres sentidos alem da visao.',
      'Feche em movimento, nunca em pergunta.',
    ],
  },
  {
    id: 'mobile-ship',
    title: 'Empacotar Android e iOS',
    summary: 'Compilar APK localmente e IPA no GitHub Actions.',
    triggers: ['apk', 'ipa', 'android', 'ios', 'compilar', 'build'],
    steps: [
      'Android: npm run build, npx cap sync android, gradlew assembleRelease.',
      'iOS: commit na main, o workflow Build Vertex IPA gera Vertex.ipa.',
      'Confirme o nome final do artefato antes de entregar.',
    ],
  },
];

export function findSkills(query: string): VertexSkill[] {
  const q = query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!q.trim()) return SKILLS;
  const hits = SKILLS.filter((skill) => {
    const haystack = `${skill.id} ${skill.title} ${skill.summary} ${skill.triggers.join(' ')}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return skill.triggers.some((trigger) => haystack.includes(trigger)) || haystack.includes(q);
  });
  return hits.length ? hits : SKILLS;
}

export function renderSkill(skill: VertexSkill): string {
  const lines = [
    `### ${skill.title} (${skill.id})`,
    skill.summary,
    'Passos:',
    ...skill.steps.map((step, index) => `${index + 1}. ${step}`),
  ];
  if (skill.notes) lines.push(`Nota: ${skill.notes}`);
  return lines.join('\n');
}

export function skillsDigest(): string {
  return SKILLS.map((skill) => `- ${skill.id}: ${skill.title} — ${skill.summary}`).join('\n');
}
