import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ImpactStyle } from '@capacitor/haptics';
import { API_BASE, generateFrames, speak, streamChat, transcribe } from './core/api';
import { defaultSettings, type Message, type SearchSource, type VertexSettings } from './core/types';

type Tab = 'chat' | 'frames' | 'voice' | 'settings';

const STORAGE_MESSAGES = 'vertex.messages.v1';
const STORAGE_SETTINGS = 'vertex.settings.v1';

const uid = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? ({ ...fallback, ...JSON.parse(raw) } as T) : fallback;
  } catch {
    return fallback;
  }
}

function renderText(text: string): ReactNode[] {
  const pieces = text.split(/(https?:\/\/[^\s)]+)/g);
  return pieces.map((piece, index) => {
    if (/^https?:\/\//.test(piece)) {
      return (
        <a key={index} href={piece} target="_blank" rel="noreferrer">
          {piece}
        </a>
      );
    }
    return <span key={index}>{piece}</span>;
  });
}

function Icon({ name, size = 22 }: { name: 'chat' | 'frames' | 'voice' | 'settings' | 'send' | 'mic' | 'stop' | 'spark' | 'search' | 'shield' | 'bolt'; size?: number }) {
  const paths: Record<string, ReactNode> = {
    chat: <path d="M4 5.5h16v11H9l-5 4v-15Z" />,
    frames: <><rect x="3" y="5" width="8" height="6" rx="1.5" /><rect x="13" y="5" width="8" height="6" rx="1.5" /><rect x="3" y="13" width="8" height="6" rx="1.5" /><rect x="13" y="13" width="8" height="6" rx="1.5" /></>,
    voice: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2" /></>,
    send: <path d="M4 12 20 4l-5 16-4-6-7-2Z" />,
    mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
    stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
    spark: <path d="M12 2 14.7 9.3 22 12l-7.3 2.7L12 22l-2.7-7.3L2 12l7.3-2.7L12 2Z" />,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></>,
    shield: <path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z" />,
    bolt: <path d="M13 2 5 13h6l-1 9 9-12h-6l1-8Z" />,
  };
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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

export default function App() {
  const [tab, setTab] = useState<Tab>('chat');
  const [settings, setSettings] = useState<VertexSettings>(() => loadJSON(STORAGE_SETTINGS, defaultSettings));
  const [messages, setMessages] = useState<Message[]>(() => {
    const stored = loadJSON<{ items: Message[] }>(STORAGE_MESSAGES, { items: [] });
    return stored.items;
  });
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [toast, setToast] = useState('');
  const [recording, setRecording] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [framePrompt, setFramePrompt] = useState('Uma cidade flutuante ao amanhecer, estilo cinematográfico');
  const [frameCount, setFrameCount] = useState(4);
  const [frames, setFrames] = useState<string[]>([]);
  const [framesBusy, setFramesBusy] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    localStorage.setItem(STORAGE_MESSAGES, JSON.stringify({ items: messages.slice(-80) }));
  }, [messages]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, status]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const notify = useCallback((text: string) => setToast(text), []);

  const haptic = useCallback(async () => {
    if (!settings.haptics) return;
    try {
      const { Haptics } = await import('@capacitor/haptics');
      await Haptics.impact({ style: ImpactStyle.Light });
    } catch {
      // web: sem振动
    }
  }, [settings.haptics]);

  const styleVars = useMemo(
    () =>
      ({
        '--accent': settings.accent,
        '--font-scale': String(settings.fontScale),
        '--bubble-radius': `${settings.radius}px`,
      }) as CSSProperties,
    [settings],
  );

  const patchSettings = useCallback((patch: Partial<VertexSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  const send = useCallback(
    async (rawText?: string) => {
      const text = (rawText ?? input).trim();
      if (!text || busy) return;
      setInput('');
      setBusy(true);
      setStatus('Vertex está pensando');
      await haptic();

      const userMessage: Message = { id: uid(), role: 'user', content: text, createdAt: Date.now() };
      const assistantId = uid();
      const history = [...messages, userMessage].map((item) => ({ role: item.role, content: item.content }));
      setMessages([
        ...messages,
        userMessage,
        { id: assistantId, role: 'assistant', content: '', createdAt: Date.now(), pending: true },
      ]);

      let answer = '';
      let images: string[] = [];
      let sources: SearchSource[] = [];

      try {
        await streamChat(history, settings, {
          onStatus: (value) => setStatus(value),
          onDelta: (value) => {
            answer += value;
            setMessages((current) =>
              current.map((item) => (item.id === assistantId ? { ...item, content: answer } : item)),
            );
          },
          onImages: (value) => {
            images = [...images, ...value];
            setMessages((current) =>
              current.map((item) =>
                item.id === assistantId
                  ? { ...item, attachments: [...(item.attachments ?? []), ...value.map((url) => ({ type: 'image' as const, url }))] }
                  : item,
              ),
            );
          },
          onSources: (value) => {
            sources = value;
          },
          onDone: (value) => {
            if (value.length && !images.length) {
              images = value;
              setMessages((current) =>
                current.map((item) =>
                  item.id === assistantId
                    ? { ...item, attachments: value.map((url) => ({ type: 'image' as const, url })) }
                    : item,
                ),
              );
            }
          },
          onError: (value) => {
            answer += `\n\n[Erro: ${value}]`;
          },
        });
      } catch (error) {
        answer += `\n\n[Erro: ${error instanceof Error ? error.message : String(error)}]`;
      }

      setMessages((current) =>
        current.map((item) =>
          item.id === assistantId ? { ...item, content: answer || 'Sem resposta.', sources, pending: false } : item,
        ),
      );
      setBusy(false);
      setStatus('');
    },
    [busy, haptic, input, messages, settings],
  );

  const toggleRecording = useCallback(async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(
        (type) => MediaRecorder.isTypeSupported(type),
      );
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/mp4' });
        setStatus('Vertex está ouvindo');
        try {
          const text = await transcribe(blob);
          setInput(text);
          notify(text ? 'Fala transcrita.' : 'Nada ouvido.');
        } catch (error) {
          notify(error instanceof Error ? error.message : 'Falha na transcricao');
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

  const speakMessage = useCallback(
    async (text: string) => {
      try {
        setSpeaking(true);
        setStatus('Vertex está falando');
        const blob = await speak(text);
        if (audioRef.current) {
          audioRef.current.src = URL.createObjectURL(blob);
          await audioRef.current.play();
        }
      } catch (error) {
        notify(error instanceof Error ? error.message : 'Falha na fala');
      } finally {
        setSpeaking(false);
        setStatus('');
      }
    },
    [notify],
  );

  const createFrames = useCallback(async () => {
    if (!framePrompt.trim() || framesBusy) return;
    setFramesBusy(true);
    setStatus('Criando frames');
    try {
      const result = await generateFrames(framePrompt, frameCount);
      setFrames(result);
      notify(`${result.length} frames prontos.`);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha nos frames');
    } finally {
      setFramesBusy(false);
      setStatus('');
    }
  }, [frameCount, framePrompt, framesBusy, notify]);

  const shareImage = useCallback(
    async (url: string) => {
      try {
        const { Share } = await import('@capacitor/share');
        await Share.share({ title: 'Imagem criada por Vertex', text: url });
      } catch {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `vertex-${Date.now()}.png`;
        anchor.click();
      }
    },
    [],
  );

  const clearChat = useCallback(() => {
    setMessages([]);
    notify('Conversa limpa.');
  }, [notify]);

  const searching = /pesquis/i.test(status);

  return (
    <div className={`app theme-${settings.theme}`} style={styleVars}>
      <audio ref={audioRef} onEnded={() => setSpeaking(false)} />

      <header className="topbar">
        <Logo small />
        <div className="brand">
          <strong>Vertex</strong>
          <span>criada por Nexo</span>
        </div>
        <div className="top-actions">
          <span className={`mode-chip ${settings.fullAccess ? 'on' : ''}`}>
            {settings.fullAccess ? <Icon name="bolt" size={14} /> : <Icon name="shield" size={14} />}
            {settings.fullAccess ? 'acesso total' : 'seguro'}
          </span>
          {tab === 'chat' && <button className="icon-btn" onClick={clearChat} title="Limpar conversa">⌫</button>}
        </div>
      </header>

      {(status || searching) && (
        <div className={`status-banner ${searching ? 'searching' : ''}`}>
          <span className="dots"><i /><i /><i /></span>
          <span>{searching ? `Vertex está pesquisando — ${status}` : status}</span>
        </div>
      )}

      <main className="content">
        {tab === 'chat' && (
          <section className="chat-screen">
            <div className="messages" ref={scrollRef}>
              {messages.length === 0 && (
                <div className="empty-state">
                  <Logo />
                  <h1>Olá. Eu sou a Vertex.</h1>
                  <p>Peça uma resposta, uma imagem, uma pesquisa ou uma sequência de frames.</p>
                  <div className="suggestions">
                    {['Pesquise as novidades de hoje', 'Crie uma imagem de um farol cósmico', 'Explique o que é um kernel', 'Monte 4 frames de um drônio no deserto'].map((item) => (
                      <button key={item} onClick={() => send(item)}>{item}</button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((message) => (
                <article key={message.id} className={`bubble ${message.role} ${message.pending ? 'pending' : ''}`}>
                  {message.role === 'assistant' && <Logo small />}
                  <div className="bubble-body">
                    <div className="bubble-text">{renderText(message.content)}</div>
                    {message.sources && message.sources.length > 0 && (
                      <div className="sources">
                        <div className="sources-title"><Icon name="search" size={13} /> fontes encontradas</div>
                        {message.sources.slice(0, 4).map((source, index) => (
                          <a key={index} href={source.url} target="_blank" rel="noreferrer">
                            <span>{index + 1}. {source.title}</span>
                            <small>{new URL(source.url).hostname}</small>
                          </a>
                        ))}
                      </div>
                    )}
                    {message.attachments && message.attachments.length > 0 && (
                      <div className="image-grid">
                        {message.attachments.map((attachment, index) => (
                          <button key={index} onClick={() => shareImage(attachment.url)}>
                            <img src={attachment.url} alt={`Imagem ${index + 1} criada pela Vertex`} />
                          </button>
                        ))}
                      </div>
                    )}
                    {message.role === 'assistant' && !message.pending && message.content && (
                      <button className="speak-btn" onClick={() => speakMessage(message.content)} disabled={speaking}>
                        <Icon name="voice" size={15} /> ouvir
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>

            <div className="composer">
              <button className={`mic-btn ${recording ? 'recording' : ''}`} onClick={toggleRecording} title="Falar">
                <Icon name={recording ? 'stop' : 'mic'} size={20} />
              </button>
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void send();
                  }
                }}
                placeholder="Fale com a Vertex..."
                rows={1}
              />
              <button className="send-btn" onClick={() => send()} disabled={busy || !input.trim()} title="Enviar">
                <Icon name="send" size={19} />
              </button>
            </div>
          </section>
        )}

        {tab === 'frames' && (
          <section className="panel-screen">
            <div className="panel-head">
              <Icon name="frames" size={26} />
              <div>
                <h2>Frames</h2>
                <p>Crie quadros sequenciais como um storyboard.</p>
              </div>
            </div>
            <label className="field">
              <span>Cena</span>
              <textarea value={framePrompt} onChange={(event) => setFramePrompt(event.target.value)} rows={4} />
            </label>
            <div className="range-row">
              <span>Quantidade</span>
              <input type="range" min={2} max={12} value={frameCount} onChange={(event) => setFrameCount(Number(event.target.value))} />
              <strong>{frameCount}</strong>
            </div>
            <button className="primary-btn" onClick={createFrames} disabled={framesBusy}>
              <Icon name="spark" size={17} /> {framesBusy ? 'Criando frames...' : 'Criar sequência'}
            </button>
            {frames.length > 0 && (
              <div className="frame-strip">
                {frames.map((frame, index) => (
                  <button key={index} onClick={() => shareImage(frame)}>
                    <img src={frame} alt={`Frame ${index + 1}`} />
                    <span>frame {String(index + 1).padStart(2, '0')}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === 'voice' && (
          <section className="panel-screen voice-screen">
            <div className="orb">
              <Logo />
              <div className={`orb-ring ${recording ? 'active' : ''}`} />
            </div>
            <h2>{recording ? 'Ouvindo você...' : 'Fale com a Vertex'}</h2>
            <p>{recording ? 'Toque para parar e transcrever.' : 'Toque no botão e diga o que precisa.'}</p>
            <button className={`record-btn ${recording ? 'recording' : ''}`} onClick={toggleRecording}>
              <Icon name={recording ? 'stop' : 'mic'} size={30} />
            </button>
            <div className="voice-note">Transcrição e fala pela sua API de voz configurada no servidor.</div>
          </section>
        )}

        {tab === 'settings' && (
          <section className="panel-screen settings-screen">
            <div className="panel-head">
              <Icon name="settings" size={26} />
              <div>
                <h2>Personalização</h2>
                <p>Ajuste a Vertex do seu jeito.</p>
              </div>
            </div>

            <label className="field">
              <span>Personalidade</span>
              <textarea
                value={settings.personality}
                onChange={(event) => patchSettings({ personality: event.target.value })}
                rows={3}
              />
            </label>

            <div className="setting-block">
              <span>Cor de destaque</span>
              <div className="swatches">
                {['#8b5cff', '#20e3ff', '#ff5ba7', '#ffbd4a', '#43e6a0', '#ffffff'].map((color) => (
                  <button
                    key={color}
                    className={settings.accent === color ? 'selected' : ''}
                    style={{ background: color }}
                    onClick={() => patchSettings({ accent: color })}
                    aria-label={`Cor ${color}`}
                  />
                ))}
              </div>
            </div>

            <div className="setting-block row">
              <div><span>Tema</span><small>{settings.theme === 'dark' ? 'Escuro' : 'Claro'}</small></div>
              <button className="switch" onClick={() => patchSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}>
                <i className={settings.theme === 'dark' ? 'on' : ''} />
              </button>
            </div>

            <div className="setting-block row">
              <div><span>Acesso total</span><small>Comandos, arquivos e diretórios</small></div>
              <button className={`switch ${settings.fullAccess ? 'danger' : ''}`} onClick={() => patchSettings({ fullAccess: !settings.fullAccess })}>
                <i className={settings.fullAccess ? 'on' : ''} />
              </button>
            </div>

            <div className="setting-block row">
              <div><span>Feedback por toque</span><small>Vibração nas ações</small></div>
              <button className="switch" onClick={() => patchSettings({ haptics: !settings.haptics })}>
                <i className={settings.haptics ? 'on' : ''} />
              </button>
            </div>

            <label className="field">
              <span>Tamanho do texto — {settings.fontScale.toFixed(2)}x</span>
              <input type="range" min={0.85} max={1.3} step={0.05} value={settings.fontScale} onChange={(event) => patchSettings({ fontScale: Number(event.target.value) })} />
            </label>

            <label className="field">
              <span>Arredondamento — {settings.radius}px</span>
              <input type="range" min={8} max={32} value={settings.radius} onChange={(event) => patchSettings({ radius: Number(event.target.value) })} />
            </label>

            <div className="identity-card">
              <Logo />
              <div>
                <strong>Vertex</strong>
                <p>Uma IA própria, criada por Nexo. Voz, busca, imagens e ferramentas em um só lugar.</p>
                <small>{API_BASE ? `API: ${API_BASE}` : 'API local do dispositivo'}</small>
              </div>
            </div>

            <div className="skill-list">
              <strong>Habilidades ativas</strong>
              <div>
                <span>busca na web</span><span>imagens</span><span>frames</span><span>voz</span>
                <span>{settings.fullAccess ? 'execução total' : 'modo seguro'}</span>
              </div>
            </div>
          </section>
        )}
      </main>

      <nav className="tabbar">
        {([
          ['chat', 'chat', 'Chat'],
          ['frames', 'frames', 'Frames'],
          ['voice', 'voice', 'Voz'],
          ['settings', 'settings', 'Ajustes'],
        ] as [Tab, 'chat' | 'frames' | 'voice' | 'settings', string][]).map(([key, icon, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} onClick={() => { setTab(key); void haptic(); }}>
            <Icon name={icon} size={21} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
