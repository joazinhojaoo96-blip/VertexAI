# Vertex — iOS (.ipa)

Vertex é uma IA criada por Nexo. Conversa, pesquisa na web e voz. Sem geração
de imagens: só chat. Nenhuma chave é pedida dentro do app: tudo fica no
servidor. O modelo é integrado e gratuito por padrão.

## Interface

Chat estilo ChatGPT, só texto: sidebar com histórico e busca de conversas,
conversa temporária, renomear, exportar e limpar, seletor de modelo, mensagens
com copiar/editar/regenerar/ouvir, pesquisa na web com fontes, parar geração,
sugestões iniciais e personalização completa.

## O que tem aqui

- `src/` — interface React do app (chat, voz, personalização)
- `server/` — API da Vertex: chat com SSE, modelo integrado gratuito, Deepgram,
  busca na web e catálogo de habilidades (`skills.ts`)
- `ios/` — projeto Capacitor iOS
- `.github/workflows/build-ipa.yml` — compila `Vertex.ipa` no GitHub Actions
- `scripts/generate-icons.mjs` — gera todos os ícones a partir de `../assets/vertex-icon.svg`
- `TRAINING.md` — comportamento e identidade da Vertex
- `SETUP.md` — passo a passo de chave, servidor, compilação e instalação

## Adicionar API

Em **Ajustes > Adicionar API** você cola ou troca qualquer chave sem
recompilar: modelo, voz Deepgram, Brave, Tavily, URL base, modelos e tamanho de
imagem. O servidor salva em `data/vertex-config.json`, fora do bundle, e tem
botão de teste para cada API.

## Configurar

```powershell
Copy-Item .env.example .env
```

Preencha:

```env
DEEPGRAM_API_KEY=sua_chave_funcional
OPENAI_API_KEY=seu_modelo_de_linguagem
```

Opcionais: `BRAVE_SEARCH_API_KEY`, `TAVILY_API_KEY`. Sem elas a busca usa
DuckDuckGo. Sem `OPENAI_API_KEY`, as imagens usam o gerador público como
fallback e o chat responde com resultados de busca.

## Rodar local

```powershell
npm install
npm run dev
```

Web em `http://localhost:5173`, API em `http://localhost:8787`.

## Compilar o IPA no GitHub Actions

Workflow `Build Vertex IPA` gera o artefato `Vertex.ipa`.

| Secret | Conteúdo |
|---|---|
| `VERTEX_API_URL` | URL pública do servidor da Vertex |
| `SIGNING_CERTIFICATE_P12` | Certificado `.p12` em base64 |
| `SIGNING_CERTIFICATE_PASSWORD` | Senha do `.p12` |
| `PROVISIONING_PROFILE_BASE64` | Provisioning profile em base64 |
| `APPLE_TEAM_ID` | Team ID da conta Apple |

Sem os secrets de assinatura o workflow gera `Vertex.ipa` para **dispositivo**
(arquitetura iOS real, sem assinatura) — use Sideloadly/AltStore para assinar
e instalar. Não é mais um IPA de simulador.

## Personalização

Ajustes > Personalização controla personalidade, cor, tema, tamanho do texto,
arredondamento, vibração e `Acesso total`. O modo total libera
`execute_command`, `read_file`, `write_file` e `list_directory` no servidor.

## Android

O projeto Android fica na pasta irmã `Vertex_Apk` e gera `Vertex.apk`.
