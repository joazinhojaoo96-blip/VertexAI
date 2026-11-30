import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ImpactStyle } from '@capacitor/haptics';
import {
  API_BASE,
  getApiConfig,
  listModels,
  saveApiConfig,
  speak,
  streamChat,
  testApiConfig,
  transcribe,
  type ApiConfigPatch,
  type ApiConfigView,
  type ModelInfo,
} from './core/api';
import { defaultSettings, type Message, type SearchSource, type VertexSettings } from './core/types';

type Panel = 'chat' | 'settings';

type Conversation = {
  id: string;
  title: string;
  messages: Message[];
  createdAt: number;
  temp?: boolean;
};

const STORAGE_CONVERSATIONS = 'vertex.conversations.v3';
const STORAGE_ACTIVE = 'vertex.active.v3';
const STORAGE_SETTINGS = 'vertex.settings.v1';

const uid = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function renderRich(text: string): ReactNode[] {
  const lines = text.split('\n');
  const out: ReactNode[] = [];
  let inCode = false;
  let code: string[] = [];

  lines.forEach((line, index) => {
    if (line.trim().startsWith('```')) {
      if (inCode) {
        out.push(<pre key={`c${index}`}><code>{code.join('\n')}</code></pre>);
        code = [];
      }
      inCode = !inCode;
      return;
    }
    if (inCode) {
      code.push(line);
      return;
    }
    if (line.trim().startsWith('### ')) {
      out.push(<h4 key={index}>{line.trim().slice(4)}</h4>);
      return;
    }
    if (line.trim().startsWith('## ')) {
      out.push(<h3 key={index}>{line.trim().slice(3)}</h3>);
      return;
    }

    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)]+)/g);
    out.push(
      <p key={index}>
        {parts.map((part, partIndex) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return <strong key={partIndex}>{part.slice(2, -2)}</strong>;
          }
          if (part.startsWith('`') && part.endsWith('`')) {
            return <code key={partIndex}>{part.slice(1, -1)}</code>;
          }
          if (safeUrl(part)) {
            return <a key={partIndex} href={part} target="_blank" rel="noreferrer">{part}</a>;
          }
          return <span key={partIndex}>{part}</span>;
        })}
      </p>,
    );
  });
  if (inCode && code.length) out.push(<pre key="c-end"><code>{code.join('\n')}</code></pre>);
  return out;
}

type IconName =
  | 'chat' | 'voice' | 'settings' | 'send' | 'mic' | 'stop' | 'spark' | 'search'
  | 'shield' | 'bolt' | 'plus' | 'copy' | 'edit' | 'trash' | 'check' | 'menu'
  | 'refresh' | 'side';

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    chat: <path d="M4 5.5h16v11H9l-5 4v-15Z" />,
    voice: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2" /></>,
    send: <path d="M4 12 20 4l-5 16-4-6-7-2Z" />,
    mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
    stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
    spark: <path d="M12 2 14.7 9.3 22 12l-7.3 2.7L12 22l-2.7-7.3L2 12l7.3-2.7L12 2Z" />,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></>,
    shield: <path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z" />,
    bolt: <path d="M13 2 5 13h6l-1 9 9-12h-6l1-8Z" />,
    plus: <path d="M12 5v14M5 12h14" />,
    copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
    edit: <><path d="m4 20 4.5-1 10-10a2 2 0 0 0-3-3l-10 10L4 20Z" /><path d="m14 6 4 4" /></>,
    trash: <><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    menu: <path d="M4 7h16M4 12h16M4 17h16" />,
    refresh: <><path d="M20 11a8 8 0 1 0-2 6" /><path d="M20 5v6h-6" /></>,
    side: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></>,
  };
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

function Logo({ small = false }: { small?: boolean }) {
  return (
    <div className={`vertex-logo ${small ? 'small' : ''}`}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <linearGradient id="vg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#b39cff" />
            <stop offset="1" stopColor="#25e8ff" />
          </linearGradient>
        </defs>
        <path d="M8 10h15l9 26 9-26h15L37 56h-10L8 10Z" fill="url(#vg)" />
        <circle cx="32" cy="34" r="4" fill="#ffe08a" />
      </svg>
    </div>
  );
}

function seedConversation(temporary = false): Conversation {
  return { id: uid(), title: temporary ? 'Conversa temporária' : 'Nova conversa', messages: [], createdAt: Date.now(), temp: temporary || undefined };
}

export default function App() {
  const [conversations, setConversations] = useState<Conversation[]>(() => {
    const stored = loadJSON<{ items: Conversation[] }>(STORAGE_CONVERSATIONS, { items: [] });
    return stored.items.length ? stored.items : [seedConversation()];
  });
  const [activeId, setActiveId] = useState<string>(() => localStorage.getItem(STORAGE_ACTIVE) || '');
  const [settings, setSettings] = useState<VertexSettings>(() => loadJSON(STORAGE_SETTINGS, defaultSettings));
  const [panel, setPanel] = useState<Panel>('chat');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [toast, setToast] = useState('');
  const [recording, setRecording] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [modelMenu, setModelMenu] = useState(false);
  const [models, setModels] = useState<ModelInfo[]>([{ id: 'openai', label: 'Vertex', note: 'modelo integrado' }]);
  const [model, setModel] = useState('openai');
  const [webMode, setWebMode] = useState(true);
  const [copiedId, setCopiedId] = useState('');
  const [editingId, setEditingId] = useState('');
  const [renameId, setRenameId] = useState('');
  const [renameText, setRenameText] = useState('');
  const [showScroll, setShowScroll] = useState(false);
  const [apiConfig, setApiConfig] = useState<ApiConfigView | null>(null);
  const [apiDraft, setApiDraft] = useState<ApiConfigPatch>({});
  const [apiSaving, setApiSaving] = useState(false);
  const [apiOpen, setApiOpen] = useState(true);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement>(null);
  const spokenRef = useRef('');

  const active = useMemo(
    () => conversations.find((item) => item.id === activeId) ?? conversations[0] ?? seedConversation(),
    [conversations, activeId],
  );
  const messages = active.messages;

  useEffect(() => {
    const persistable = conversations.filter((item) => !item.temp);
    localStorage.setItem(STORAGE_CONVERSATIONS, JSON.stringify({ items: persistable.slice(-60) }));
  }, [conversations]);
  useEffect(() => {
    localStorage.setItem(STORAGE_ACTIVE, active.id);
  }, [active.id]);
  useEffect(() => {
    localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings));
  }, [settings]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, status]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    void getApiConfig().then(setApiConfig);
  }, []);
  useEffect(() => {
    void listModels().then((result) => {
      setModels(result.models);
      setModel(result.models[0]?.id ?? 'openai');
    });
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        newChat();
      }
      if (event.key === 'Escape') {
        setSidebarOpen(false);
        setModelMenu(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const notify = useCallback((text: string) => setToast(text), []);

  const haptic = useCallback(async () => {
    if (!settings.haptics) return;
    try {
      const { Haptics } = await import('@capacitor/haptics');
      await Haptics.impact({ style: ImpactStyle.Light });
    } catch {
      // web sem vibracao
    }
  }, [settings.haptics]);

  const styleVars = useMemo(
    () => ({
      '--accent': settings.accent,
      '--font-scale': String(settings.fontScale),
      '--bubble-radius': `${settings.radius}px`,
    }) as CSSProperties,
    [settings],
  );

  const patchSettings = useCallback((patch: Partial<VertexSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  const saveApi = useCallback(async () => {
    const patch = Object.fromEntries(
      Object.entries(apiDraft).filter(([, value]) => typeof value === 'string' && value.trim()),
    ) as ApiConfigPatch;
    if (!Object.keys(patch).length) {
      notify('Nada para salvar.');
      return;
    }
    setApiSaving(true);
    try {
      const next = await saveApiConfig(patch);
      setApiConfig(next);
      setApiDraft({});
      const modelResult = await listModels();
      setModels(modelResult.models);
      setModel((current) => (modelResult.models.some((item) => item.id === current) ? current : modelResult.models[0]?.id ?? 'openai'));
      notify('API salva no servidor.');
      await haptic();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha ao salvar API');
    } finally {
      setApiSaving(false);
    }
  }, [apiDraft, haptic, notify]);

  const testApi = useCallback(async (which: 'openai' | 'deepgram' | 'brave' | 'tavily') => {
    notify('Testando API...');
    const result = await testApiConfig(which);
    notify(result.ok ? `${which}: OK (${result.status})` : `${which}: falha${result.status ? ` (${result.status})` : ''}`);
  }, [notify]);

  const clearApi = useCallback(async (field: keyof ApiConfigPatch) => {
    try {
      setApiConfig(await saveApiConfig({ [field]: '__clear__' } as ApiConfigPatch));
      notify('Chave removida.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha ao remover chave');
    }
  }, [notify]);

  const newChat = useCallback((temporary = false) => {
    const created = seedConversation(temporary);
    setConversations((current) => [created, ...current]);
    setActiveId(created.id);
    setInput('');
    setEditingId('');
    setPanel('chat');
    setSidebarOpen(false);
    inputRef.current?.focus();
  }, []);

  const patchActive = useCallback((patch: Partial<Conversation>) => {
    setConversations((current) => current.map((item) => (item.id === active.id ? { ...item, ...patch } : item)));
  }, [active.id]);

  const updateMessage = useCallback((id: string, patch: Partial<Message>) => {
    setConversations((current) =>
      current.map((item) =>
        item.id === active.id
          ? { ...item, messages: item.messages.map((msg) => (msg.id === id ? { ...msg, ...patch } : msg)) }
          : item,
      ),
    );
  }, [active.id]);

  const send = useCallback(
    async (rawText?: string) => {
      const base = (rawText ?? input).trim();
      if (!base || busy) return;
      const text = `${webMode ? 'Pesquise e responda: ' : ''}${base}`;
      setInput('');
      setBusy(true);
      setStatus('Vertex está pensando');
      await haptic();

      const userMessage: Message = { id: uid(), role: 'user', content: base, createdAt: Date.now() };
      const assistantId = uid();
      const editedIndex = editingId ? messages.findIndex((item) => item.id === editingId) : -1;
      const baseMessages = editedIndex >= 0 ? messages.slice(0, editedIndex) : messages;
      const history = [...baseMessages, userMessage].map((item) => ({ role: item.role, content: item.content }));
      const nextMessages: Message[] = [
        ...baseMessages,
        userMessage,
        { id: assistantId, role: 'assistant', content: '', createdAt: Date.now(), pending: true },
      ];
      const title = active.title === 'Nova conversa' ? text.slice(0, 42) : active.title;
      patchActive({ title, messages: nextMessages });
      setEditingId('');

      let answer = '';
      let sources: SearchSource[] = [];
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        await streamChat(history, settings, {
          onStatus: (value) => setStatus(value),
          onDelta: (value) => {
            answer += value;
            updateMessage(assistantId, { content: answer });
          },
          onImages: () => {},
          onSources: (value) => { sources = value; },
          onDone: () => {},
          onError: (value) => { answer += `\n\n[Erro: ${value}]`; },
        }, controller.signal);
      } catch (error) {
        if (!controller.signal.aborted) {
          answer += `\n\n[Erro: ${error instanceof Error ? error.message : String(error)}]`;
        }
      }

      updateMessage(assistantId, { content: answer || (controller.signal.aborted ? 'Gerado até aqui.' : 'Sem resposta.'), sources, pending: false });
      abortRef.current = null;
      setBusy(false);
      setStatus('');
      void haptic();
    },
    [active.title, busy, editingId, haptic, input, messages, patchActive, settings, updateMessage, webMode],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
    setStatus('');
  }, []);

  const regenerate = useCallback(async (index: number) => {
    const target = messages[index];
    if (!target || busy) return;
    const history = messages.slice(0, index).map((item) => ({ role: item.role, content: item.content }));
    const assistantId = uid();
    const next = [...messages.slice(0, index), { ...target, id: assistantId, content: '', pending: true, createdAt: Date.now() }];
    patchActive({ messages: next });
    setBusy(true);
    let answer = '';
    try {
      await streamChat(history, settings, {
        onStatus: setStatus,
        onDelta: (value) => { answer += value; updateMessage(assistantId, { content: answer }); },
        onImages: () => {},
        onSources: () => {},
        onDone: () => {},
        onError: (value) => { answer += `\n[Erro: ${value}]`; },
      });
    } catch (error) {
      answer += `\n[Erro: ${error instanceof Error ? error.message : String(error)}]`;
    }
    updateMessage(assistantId, { content: answer || 'Sem resposta.', pending: false });
    setBusy(false);
    setStatus('');
  }, [busy, messages, patchActive, settings, updateMessage]);

  const editMessage = useCallback((message: Message) => {
    setInput(message.content);
    setEditingId(message.id);
    inputRef.current?.focus();
  }, []);

  const copyMessage = useCallback(async (message: Message) => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedId(message.id);
      window.setTimeout(() => setCopiedId(''), 1500);
      await haptic();
    } catch {
      notify('Não foi possível copiar.');
    }
  }, [haptic, notify]);

  const deleteConversation = useCallback((id: string) => {
    setConversations((current) => {
      const next = current.filter((item) => item.id !== id);
      return next.length ? next : [seedConversation()];
    });
    if (id === active.id) {
      const next = conversations.filter((item) => item.id !== id)[0] ?? seedConversation();
      setActiveId(next.id);
    }
    notify('Conversa apagada.');
  }, [active.id, conversations, notify]);

  const toggleRecording = useCallback(async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/mp4' });
        setStatus('Vertex está transcrevendo');
        try {
          const text = await transcribe(blob);
          setInput(text);
          notify(text ? 'Fala transcrita.' : 'Nada ouvido.');
          inputRef.current?.focus();
        } catch (error) {
          notify(error instanceof Error ? error.message : 'Falha na transcrição');
        }
        setStatus('');
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
      await haptic();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Microfone indisponível');
    }
  }, [haptic, notify, recording]);

  const speakMessage = useCallback(async (text: string) => {
    try {
      setSpeaking(true);
      setStatus('Vertex está falando');
      const blob = await speak(text);
      if (audioRef.current) {
        if (audioRef.current.src) URL.revokeObjectURL(audioRef.current.src);
        audioRef.current.src = URL.createObjectURL(blob);
        await audioRef.current.play();
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha na fala');
    } finally {
      setSpeaking(false);
      setStatus('');
    }
  }, [notify]);

  const startRename = useCallback((conversation: Conversation) => {
    setRenameId(conversation.id);
    setRenameText(conversation.title);
  }, []);

  const commitRename = useCallback(() => {
    if (!renameId) return;
    const title = renameText.trim() || 'Nova conversa';
    setConversations((current) => current.map((item) => (item.id === renameId ? { ...item, title } : item)));
    setRenameId('');
    setRenameText('');
  }, [renameId, renameText]);

  const clearAll = useCallback(() => {
    const fresh = seedConversation();
    setConversations([fresh]);
    setActiveId(fresh.id);
    setPanel('chat');
    notify('Histórico limpo.');
  }, [notify]);

  const exportChat = useCallback(async () => {
    const lines = [`# ${active.title}`, ''];
    messages.forEach((message) => {
      lines.push(`## ${message.role === 'user' ? 'Você' : 'Vertex'}`, '', message.content, '');
      message.sources?.forEach((source) => lines.push(`- [${source.title}](${source.url})`));
    });
    const text = lines.join('\n').trim();
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: 'Conversa com Vertex', text, dialogTitle: 'Exportar conversa' });
    } catch {
      const blob = new Blob([text], { type: 'text/markdown' });
      const anchor = document.createElement('a');
      anchor.href = URL.createObjectURL(blob);
      anchor.download = `vertex-${Date.now()}.md`;
      anchor.click();
      URL.revokeObjectURL(anchor.href);
    }
    notify('Conversa exportada.');
  }, [active.title, messages, notify]);

  const scrollBottom = useCallback(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, []);

  const onMessagesScroll = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    setShowScroll(element.scrollHeight - element.scrollTop - element.clientHeight > 220);
  }, []);

  useEffect(() => {
    if (!settings.autoSpeak) return;
    const last = messages.at(-1);
    if (!last || last.role !== 'assistant' || last.pending || !last.content) return;
    if (spokenRef.current === last.id) return;
    spokenRef.current = last.id;
    void speakMessage(last.content);
  }, [messages, settings.autoSpeak, speakMessage]);

  const searching = /pesquis/i.test(status);
  const filteredConversations = conversations.filter((item) =>
    item.title.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  return (
    <div className={`app theme-${settings.theme}`} style={styleVars}>
      <audio ref={audioRef} onEnded={() => setSpeaking(false)} />

      {sidebarOpen && <div className="scrim" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-head">
          <button className="brand-btn" onClick={() => newChat()}>
            <Logo small />
            <span><strong>Vertex</strong><small>criada por Nexo</small></span>
          </button>
          <button className="icon-btn" onClick={() => setSidebarOpen(false)} title="Fechar menu"><Icon name="side" size={18} /></button>
        </div>

        <button className="new-chat-btn" onClick={() => newChat()}><Icon name="plus" size={17} /> Nova conversa</button>
        <button className="temp-chat-btn" onClick={() => newChat(true)}><Icon name="spark" size={15} /> Conversa temporária</button>

        <label className="conv-search">
          <Icon name="search" size={15} />
          <input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Buscar conversas" />
        </label>

        <div className="conv-list">
          {filteredConversations.map((item) => (
            <div key={item.id} className={`conv-item ${item.id === active.id ? 'active' : ''}`}>
              {renameId === item.id ? (
                <input
                  className="conv-rename"
                  value={renameText}
                  autoFocus
                  onChange={(event) => setRenameText(event.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') commitRename();
                    if (event.key === 'Escape') setRenameId('');
                  }}
                />
              ) : (
                <button className="conv-open" onClick={() => { setActiveId(item.id); setPanel('chat'); setSidebarOpen(false); }}>
                  <Icon name={item.temp ? 'spark' : 'chat'} size={15} />
                  <span>{item.title}</span>
                </button>
              )}
              <button className="conv-del" onClick={() => startRename(item)} title="Renomear"><Icon name="edit" size={14} /></button>
              <button className="conv-del" onClick={() => deleteConversation(item.id)} title="Apagar"><Icon name="trash" size={14} /></button>
            </div>
          ))}
          {!filteredConversations.length && <p className="conv-empty">Nada encontrado.</p>}
        </div>

        <div className="sidebar-foot">
          <button onClick={() => { setPanel('settings'); setSidebarOpen(false); }}><Icon name="settings" size={16} /> Ajustes</button>
          <button onClick={() => void exportChat()}><Icon name="copy" size={16} /> Exportar conversa</button>
          <button onClick={clearAll}><Icon name="trash" size={16} /> Limpar histórico</button>
          <span>{API_BASE ? 'API conectada' : 'API local'}</span>
        </div>
      </aside>

      <div className="main-shell">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setSidebarOpen(true)} title="Menu"><Icon name="menu" size={19} /></button>
          <button className="model-chip" onClick={() => setModelMenu((value) => !value)}>
            <Logo small />
            <span>{models.find((item) => item.id === model)?.label ?? 'Vertex'}</span>
            <small>⌄</small>
          </button>
          {modelMenu && (
            <div className="model-menu">
              {models.map((item) => (
                <button key={item.id} className={item.id === model ? 'selected' : ''} onClick={() => { setModel(item.id); setModelMenu(false); }}>
                  <strong>{item.label}</strong><small>{item.note}</small>
                </button>
              ))}
            </div>
          )}
          <div className="top-actions">
            {active.temp && <span className="temp-badge">temporária</span>}
            <button className="icon-btn" onClick={() => startRename(active)} title="Renomear conversa"><Icon name="edit" size={16} /></button>
            <button className="icon-btn" onClick={() => void exportChat()} title="Exportar conversa"><Icon name="copy" size={16} /></button>
            <span className={`mode-chip ${settings.fullAccess ? 'on' : ''}`}>
              {settings.fullAccess ? <Icon name="bolt" size={13} /> : <Icon name="shield" size={13} />}
              {settings.fullAccess ? 'acesso total' : 'seguro'}
            </span>
            <button className="icon-btn" onClick={() => { setPanel('chat'); newChat(); }} title="Nova conversa"><Icon name="plus" size={18} /></button>
          </div>
        </header>

        {(status || searching) && (
          <div className={`status-banner ${searching ? 'searching' : ''}`}>
            <span className="dots"><i /><i /><i /></span>
            <span>{searching ? `Vertex está pesquisando — ${status}` : status}</span>
            {busy && <button onClick={stop}>parar</button>}
          </div>
        )}

        <main className="content">
          {panel === 'chat' && (
            <section className="chat-screen">
              <div className="messages" ref={scrollRef} onScroll={onMessagesScroll}>
                {messages.length === 0 && (
                  <div className="empty-state">
                    <Logo />
                    <h1>Olá. Eu sou a Vertex.</h1>
                    <p>Pergunte qualquer coisa. Eu pesquiso na web e respondo.</p>
                    <div className="suggestions">
                      {[
                        'Quais as principais notícias de hoje?',
                        'Explique o que é um kernel',
                        'Como funciona a fotossíntese?',
                        'Me dê ideias de projetos para iniciantes',
                      ].map((label) => (
                        <button key={label} onClick={() => void send(label)}>
                          <Icon name="search" size={16} /> {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((message, index) => (
                  <article key={message.id} className={`message ${message.role} ${message.pending ? 'pending' : ''}`}>
                    {message.role === 'assistant' && <div className="avatar"><Logo small /></div>}
                    <div className="message-body">
                      {message.content && <div className="message-text">{renderRich(message.content)}</div>}

                      {message.sources && message.sources.length > 0 && (
                        <div className="sources">
                          <div className="sources-title"><Icon name="search" size={13} /> fontes encontradas</div>
                          {message.sources.slice(0, 5).map((source, sourceIndex) => {
                            const href = safeUrl(source.url);
                            return href ? (
                              <a key={sourceIndex} href={href} target="_blank" rel="noreferrer">
                                <span>{sourceIndex + 1}. {source.title}</span>
                                <small>{new URL(href).hostname}</small>
                              </a>
                            ) : null;
                          })}
                        </div>
                      )}

                      {message.role === 'assistant' && !message.pending && message.content && (
                        <div className="message-actions">
                          <button onClick={() => void copyMessage(message)} title="Copiar">
                            <Icon name={copiedId === message.id ? 'check' : 'copy'} size={15} />
                          </button>
                          <button onClick={() => void speakMessage(message.content)} title="Ouvir" disabled={speaking}>
                            <Icon name="voice" size={15} />
                          </button>
                          <button onClick={() => void regenerate(index)} title="Regenerar" disabled={busy}>
                            <Icon name="refresh" size={15} />
                          </button>
                        </div>
                      )}
                      {message.role === 'user' && !message.pending && (
                        <div className="message-actions user-actions">
                          <button onClick={() => editMessage(message)} title="Editar"><Icon name="edit" size={14} /></button>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>

              {showScroll && (
                <button className="scroll-bottom" onClick={scrollBottom} title="Ir para o fim">
                  <Icon name="refresh" size={17} />
                </button>
              )}

              <div className="composer-wrap">
                {editingId && (
                  <div className="edit-banner">
                    <Icon name="edit" size={14} /> Editando mensagem — envie para substituir
                    <button onClick={() => { setEditingId(''); setInput(''); }}>cancelar</button>
                  </div>
                )}
                <div className="composer">
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        void send();
                      }
                    }}
                    placeholder="Pergunte qualquer coisa..."
                    rows={1}
                  />

                  <button className={`composer-btn ${webMode ? 'active' : ''}`} onClick={() => setWebMode((value) => !value)} title="Pesquisar na web"><Icon name="search" size={19} /></button>
                  <button className={`composer-btn ${recording ? 'active rec' : ''}`} onClick={() => void toggleRecording()} title="Falar"><Icon name={recording ? 'stop' : 'mic'} size={19} /></button>

                  {busy ? (
                    <button className="send-btn stop-mode" onClick={stop} title="Parar"><Icon name="stop" size={16} /></button>
                  ) : (
                    <button className="send-btn" onClick={() => void send()} disabled={!input.trim()} title="Enviar">
                      <Icon name="send" size={18} />
                    </button>
                  )}
                </div>
                <div className="composer-note">Vertex pode errar. Confira fatos importantes.</div>
              </div>
            </section>
          )}

          {panel === 'settings' && (
            <section className="panel-screen settings-screen">
              <div className="panel-head"><Icon name="settings" size={26} /><div><h2>Personalização</h2><p>Ajuste a Vertex do seu jeito.</p></div></div>

              <label className="field"><span>Personalidade</span><textarea value={settings.personality} onChange={(event) => patchSettings({ personality: event.target.value })} rows={3} /></label>

              <div className="api-card">
                <button className="api-head" onClick={() => setApiOpen((value) => !value)}>
                  <span><Icon name="bolt" size={18} /> Adicionar API</span>
                  <small>{apiOpen ? 'fechar' : 'abrir'}</small>
                </button>
                {apiOpen && (
                  <div className="api-body">
                    <p className="api-hint">Cole as chaves aqui. Elas ficam no servidor, nunca dentro do app.</p>

                    <div className="api-status">
                      {([
                        ['openaiApiKey', 'Modelo'],
                        ['deepgramApiKey', 'Voz'],
                        ['braveApiKey', 'Brave'],
                        ['tavilyApiKey', 'Tavily'],
                      ] as const).map(([field, label]) => (
                        <span key={field} className={apiConfig?.keys[field] ? 'on' : ''}>
                          {label}: {apiConfig?.keys[field] ? 'pronta' : 'não configurada'}
                          {apiConfig?.keys[field] && (
                            <button onClick={() => void clearApi(field)} title="Remover chave">remover</button>
                          )}
                        </span>
                      ))}
                    </div>

                    <div className="api-fields">
                      {([
                        ['openaiApiKey', 'API do modelo (OpenAI-compatible)', 'sk-...'],
                        ['deepgramApiKey', 'API de voz (Deepgram)', '32+ caracteres'],
                        ['braveApiKey', 'API de busca Brave', 'opcional'],
                        ['tavilyApiKey', 'API de busca Tavily', 'opcional'],
                        ['llmBaseUrl', 'URL base do modelo', 'https://api.openai.com/v1'],
                        ['llmModel', 'Modelo principal', 'gpt-5.2'],
                        ['freeLlmModel', 'Modelo integrado', 'openai'],
                        ['sttModel', 'Modelo de transcrição', 'nova-3'],
                        ['ttsModel', 'Modelo de voz', 'aura-2-thalia-en'],
                      ] as [keyof ApiConfigPatch, string, string][]).map(([field, label, placeholder]) => (
                        <label className="field" key={field}>
                          <span>{label}</span>
                          <input
                            type="text"
                            value={apiDraft[field] ?? ''}
                            onChange={(event) => setApiDraft((current) => ({ ...current, [field]: event.target.value }))}
                            placeholder={placeholder}
                            autoComplete="off"
                          />
                        </label>
                      ))}
                    </div>

                    <div className="api-actions">
                      <button className="primary-btn" onClick={() => void saveApi()} disabled={apiSaving}>
                        <Icon name="check" size={16} /> {apiSaving ? 'Salvando...' : 'Salvar API'}
                      </button>
                      <button className="ghost-btn" onClick={() => setApiDraft({})}>Limpar campos</button>
                    </div>

                    <div className="api-tests">
                      <strong>Testar conexão</strong>
                      <div>
                        {([
                          ['openai', 'Modelo'],
                          ['deepgram', 'Voz'],
                          ['brave', 'Brave'],
                          ['tavily', 'Tavily'],
                        ] as const).map(([which, label]) => (
                          <button key={which} onClick={() => void testApi(which)}>{label}</button>
                        ))}
                      </div>
                    </div>

                    {apiConfig && <small className="api-file">Arquivo: {apiConfig.configFile}</small>}
                  </div>
                )}
              </div>

              <div className="setting-block"><span>Cor de destaque</span>
                <div className="swatches">
                  {['#8b5cff', '#20e3ff', '#ff5ba7', '#ffbd4a', '#43e6a0', '#ffffff'].map((color) => (
                    <button key={color} className={settings.accent === color ? 'selected' : ''} style={{ background: color }} onClick={() => patchSettings({ accent: color })} aria-label={`Cor ${color}`} />
                  ))}
                </div>
              </div>

              <div className="setting-block row"><div><span>Tema</span><small>{settings.theme === 'dark' ? 'Escuro' : 'Claro'}</small></div>
                <button className="switch" onClick={() => patchSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}><i className={settings.theme === 'dark' ? 'on' : ''} /></button>
              </div>
              <div className="setting-block row"><div><span>Acesso total</span><small>Comandos e ferramentas</small></div>
                <button className={`switch ${settings.fullAccess ? 'danger' : ''}`} onClick={() => patchSettings({ fullAccess: !settings.fullAccess })}><i className={settings.fullAccess ? 'on' : ''} /></button>
              </div>
              <div className="setting-block row"><div><span>Feedback por toque</span><small>Vibração nas ações</small></div>
                <button className="switch" onClick={() => patchSettings({ haptics: !settings.haptics })}><i className={settings.haptics ? 'on' : ''} /></button>
              </div>
              <div className="setting-block row"><div><span>Ler respostas em voz alta</span><small>Fala automática ao receber</small></div>
                <button className="switch" onClick={() => patchSettings({ autoSpeak: !settings.autoSpeak })}><i className={settings.autoSpeak ? 'on' : ''} /></button>
              </div>
              <label className="field"><span>Tamanho do texto — {settings.fontScale.toFixed(2)}x</span>
                <input type="range" min={0.85} max={1.3} step={0.05} value={settings.fontScale} onChange={(event) => patchSettings({ fontScale: Number(event.target.value) })} />
              </label>
              <label className="field"><span>Arredondamento — {settings.radius}px</span>
                <input type="range" min={8} max={32} value={settings.radius} onChange={(event) => patchSettings({ radius: Number(event.target.value) })} />
              </label>

              <div className="identity-card"><Logo /><div><strong>Vertex</strong>
                <p>Uma IA própria, criada por Nexo. Conversa, pesquisa e voz em um só lugar.</p>
                <small>{API_BASE ? `API: ${API_BASE}` : 'API local do dispositivo'}</small>
              </div></div>

              <div className="skill-list"><strong>Habilidades ativas</strong><div>
                <span>pesquisa na web</span><span>conversa</span><span>voz</span><span>modelo: {model}</span>
                <span>{settings.fullAccess ? 'execução total' : 'modo seguro'}</span>
              </div></div>
            </section>
          )}
        </main>

        <nav className="tabbar">
          {([
            ['chat', 'chat', 'Chat'],
            ['settings', 'settings', 'Ajustes'],
          ] as [Panel, IconName, string][]).map(([key, icon, label]) => (
            <button key={key} className={panel === key ? 'active' : ''} onClick={() => { setPanel(key); void haptic(); }}>
              <Icon name={icon} size={21} /><span>{label}</span>
            </button>
          ))}
        </nav>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
