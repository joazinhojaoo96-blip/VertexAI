# Vertex — iOS (.ipa)

Vertex é uma IA criada por Nexo. Voz, busca na web, geração de imagens, frames e ferramentas em modo de acesso total. Nenhuma chave é pedida dentro do app: tudo fica no servidor.

## Estrutura

- `src/` — interface React do app
- `server/` — API da Vertex (chat SSE, Deepgram, busca, imagens, frames, execução)
- `ios/` — projeto Capacitor iOS
- `.github/workflows/build-ipa.yml` — compila `Vertex.ipa` no GitHub Actions
- `scripts/generate-icons.mjs` — gera o ícone a partir de `../assets/vertex-icon.svg`

## Variáveis de ambiente

Copie `.env.example` para `.env`:

```powershell
Copy-Item .env.example .env
```

Preencha pelo menos:

```env
DEEPGRAM_API_KEY=sua_chave_funcional
OPENAI_API_KEY=seu_modelo_de_linguagem
```

Chaves opcionais: `BRAVE_SEARCH_API_KEY`, `TAVILY_API_KEY`. Sem elas a busca usa DuckDuckGo. Sem `OPENAI_API_KEY`, a geração de imagens usa o endpoint público de imagem e o chat responde com resultados de busca.

## Rodar local

```powershell
npm install
npm run dev
```

Web em `http://localhost:5173`, API em `http://localhost:8787`.

## Compilar no GitHub Actions

O workflow `Build Vertex IPA` gera `Vertex.ipa` como artefato.

Para um IPA assinado e instalável, configure os secrets:

| Secret | Conteúdo |
|---|---|
| `VERTEX_API_URL` | URL pública do servidor da Vertex |
| `SIGNING_CERTIFICATE_P12` | Certificado `.p12` em base64 |
| `SIGNING_CERTIFICATE_PASSWORD` | Senha do `.p12` |
| `PROVISIONING_PROFILE_BASE64` | Provisioning profile em base64 |
| `APPLE_TEAM_ID` | Team ID da conta Apple |

Sem esses secrets o workflow gera um IPA de simulador com o mesmo nome, usável para inspeção e TestFlight não assinado apenas em ambiente de desenvolvimento.

## Personalização

Ajustes > Personalização controla personalidade, cor, tema, tamanho do texto, arredondamento, vibração e `Acesso total`. O modo total libera `execute_command`, `read_file`, `write_file` e `list_directory` no servidor.
