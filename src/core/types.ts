export type Role = 'user' | 'assistant';

export type Attachment = {
  type: 'image';
  url: string;
};

export type SearchSource = {
  title: string;
  url: string;
  snippet: string;
  source: string;
};

export type Message = {
  id: string;
  role: Role;
  content: string;
  attachments?: Attachment[];
  sources?: SearchSource[];
  createdAt: number;
  pending?: boolean;
};

export type VertexSettings = {
  accent: string;
  theme: 'dark' | 'light';
  fontScale: number;
  radius: number;
  personality: string;
  fullAccess: boolean;
  haptics: boolean;
  autoSpeak: boolean;
};

export const defaultSettings: VertexSettings = {
  accent: '#8b5cff',
  theme: 'dark',
  fontScale: 1,
  radius: 20,
  personality: 'Direta, inteligente e criativa. Fala portugues do Brasil.',
  fullAccess: false,
  haptics: true,
  autoSpeak: false,
};
