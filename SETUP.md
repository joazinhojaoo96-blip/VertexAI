# Vertex — guia de montagem

Dois projetos, dois artefatos:

| Pasta | Saida | Onde compila |
|---|---|---|
| `Vertex_Apk` | `Vertex.apk` | neste PC, com Android SDK + JDK 21 |
| `Vertex_Ipa` | `Vertex.ipa` | GitHub Actions (macOS), neste repositorio |

## 1. Chave da Deepgram (obrigatoria para voz)

No `Vertex_Apk` e no `Vertex_Ipa`, copie o exemplo:

```powershell
Copy-Item .env.example .env
```

Abra o `.env` e troque:

```env
DEEPGRAM_API_KEY=COLOQUE_SUA_CHAVE_DEEPGRAM_FUNCIONAL
```

pela sua chave funcional. O `.env` nunca vai para o app; so o servidor le.
A chave Deepgram ja foi configurada nos dois projetos nesta montagem.

Voce tambem pode adicionar ou trocar qualquer API dentro do app:
**Ajustes > Adicionar API**. As chaves sao salvas pelo servidor em
`data/vertex-config.json` (fora do bundle), nao aparecem no chat e podem ser
testadas com um toque. Nao e preciso recompilar.

O chat nao depende de chave OpenAI: a Vertex usa um modelo integrado por
padrao. Se quiser o modelo principal, preencha `OPENAI_API_KEY`.

## 2. Servidor da Vertex

```powershell
cd Vertex_Apk
npm install
npm run dev
```

Web em `http://localhost:5173`, API em `http://localhost:8787`.

Teste rapido:

```powershell
Invoke-RestMethod http://localhost:8787/api/health
```

## 3. URL publica (para o celular acessar)

O celular nao enxerga `localhost` do PC. Publique o servidor (Render, Fly,
Railway, VPS) e anote a URL. Depois:

```powershell
# no projeto que vai compilar
$env:VITE_VERTEX_API_URL = "https://sua-url-publica"
npm run build
```

No GitHub, cadastre o secret `VERTEX_API_URL` com essa URL — o workflow injeta
no build do IPA.

## 4. Compilar o APK neste PC

Requisitos:

- Android SDK em `C:\Android` (platform-tools, platforms, build-tools)
- JDK 21 em `C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot`

Depois, um comando:

```powershell
cd Vertex_Apk
.\build-android.bat
```

Saida: `Vertex_Apk\Vertex.apk` — release assinada, pronta pra instalar.

Assinatura: keystore em `Vertex_Apk\android\vertex-release.jks`
(alias `vertex`, senha `vertex2026`). Guarde esse arquivo: atualizacao do app
exige a mesma assinatura.

## 5. Compilar o IPA no GitHub Actions

O repositorio `joazinhojaoo96-blip/VertexAI` contem o projeto `Vertex_Ipa`.

- Push na `main` dispara `Build Vertex IPA`.
- O artefato sai como `Vertex.ipa`.
- Sem secrets de assinatura, o workflow gera um IPA de dispositivo sem
  assinatura (iOS real, não simulador). Assine com Sideloadly/AltStore antes de
  instalar.
- Para IPA instalavel em iPhone real, cadastre:

| Secret | Conteudo |
|---|---|
| `VERTEX_API_URL` | URL publica do servidor |
| `SIGNING_CERTIFICATE_P12` | certificado `.p12` em base64 |
| `SIGNING_CERTIFICATE_PASSWORD` | senha do `.p12` |
| `PROVISIONING_PROFILE_BASE64` | provisioning profile em base64 |
| `APPLE_TEAM_ID` | Team ID da conta Apple |

## 6. Instalar no iPhone

O IPA assinado instala via Apple Configurator, Xcode > Devices, ou servico de
distribuicao. Para uso pessoal sem conta paga, use AltStore/Sideloadly com o
mesmo IPA.

## 7. Personalizacao

Ajustes > Personalizacao:

- Personalidade (texto livre injetado no prompt)
- Cor de destaque
- Tema claro/escuro
- Tamanho do texto
- Arredondamento das bolhas
- Vibracao
- Acesso total (comandos, arquivos, diretorios)
