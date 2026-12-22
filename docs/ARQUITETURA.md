# Arquitetura Técnica — Estúdio Flowsvaldim

Este documento descreve a organização interna, o modelo de dados portáteis e o pipeline de renderização de vídeo/áudio do **Estúdio Flowsvaldim**.

---

## 1. Visão Geral da Stack

- **Shell Desktop Portátil**: Electron (`electron/main.cjs` + `electron/preload.cjs`) com `contextIsolation: true`.
- **Interface Visual**: React 19 + TypeScript + Vite 8 + Design System em Vanilla CSS (`src/index.css`).
- **Processamento Nativo de Mídia**: `ffmpeg.exe` e `ffprobe.exe` empacotados em `resources/bin/` (`electron/ffmpegExporter.cjs`).
- **Pré-visualização em Tempo Real**: HTML5 `<canvas>` 2D sincronizado a 60fps com pool gerenciado de elementos `HTMLVideoElement` e `HTMLAudioElement`, aplicando envelopes de ganho (`volume`, `fadeIn`, `fadeOut`) e renderização vetorial de legendas (`src/services/captionRenderer.ts`).

---

## 2. Estrutura de Diretórios

```text
estudio-flowsvaldim/
├── electron/
│   ├── main.cjs             # Processo principal Electron, protocolo studio-media://, IPC e proxy IA
│   ├── preload.cjs          # Ponte segura window.studioDesktop (contextBridge)
│   └── ffmpegExporter.cjs   # Sondagem ffprobe, conversão WAV e renderização multi-faixa MP4
├── scripts/
│   └── setup-ffmpeg.mjs     # Download automatizado do ffmpeg.exe/ffprobe.exe para build Windows
├── src/
│   ├── components/
│   │   ├── ScriptStudio.tsx       # Biblioteca de roteiros, editor em blocos e Copiloto IA
│   │   ├── TeleprompterStudio.tsx # Teleprompter rolável + gravador de voz com VU Meter WebAudio
│   │   ├── VisualEditor.tsx       # Monitor Canvas, inspetor de propriedades e timeline multi-faixa
│   │   └── SettingsView.tsx       # Configuração de provedores de IA, perfil do canal e backups
│   ├── services/
│   │   ├── aiScriptService.ts     # Integração Gemini, Groq, OpenAI, Ollama local e motor offline
│   │   ├── captionRenderer.ts     # Renderizador compartilhado de legendas (Monitor + PNG FFmpeg)
│   │   ├── demoMediaGenerator.ts  # Sintetizador WAV Lo-Fi em memória e cartelas visuais
│   │   └── portableBridge.ts      # Abstração unificada de persistência portátil
│   ├── types/
│   │   └── studio.ts              # Contratos TypeScript de roteiros, projetos, clipes e legendas
│   ├── App.tsx                    # Orquestração entre abas e sincronização roteiro -> legendas
│   └── index.css                  # Design tokens e layout do estúdio
└── docs/
    ├── GUIA_DO_USUARIO.md
    └── ARQUITETURA.md
```

---

## 3. Motor de Portabilidade (`Estudio-Flowsvaldim-Dados/`)

Para funcionar a partir de qualquer pasta ou pendrive sem deixar rastros no registro ou em `%APPDATA%` do computador hospedeiro:

1. O processo principal resolve o diretório base verificando `process.env.PORTABLE_EXECUTABLE_DIR` (definido pelo wrapper NSIS Portable) ou `path.dirname(app.getPath('exe'))` (no modo `.zip` descompactado).
2. Antes do evento `app.whenReady()`, o cache interno do Chromium é redirecionado para `Estudio-Flowsvaldim-Dados/.cache-sistema` via `app.setPath('userData', ...)`.
3. A escrita de JSON (`roteiros.json`, `projeto_ativo.json`, `configuracoes.json`) utiliza gravação atômica (`.json.tmp` seguido de `fs.renameSync`) para evitar corrupção caso o pendrive ou processo seja fechado abruptamente.
4. O protocolo customizado `studio-media://local/file?path=...` implementa suporte a requisições HTTP `Range` (`206 Partial Content`), permitindo scrubbing instantâneo em arquivos de vídeo locais grandes.

---

## 4. Pipeline de Exportação MP4 com FFmpeg

Ao exportar um projeto no Editor Visual:

1. **Legendas Pixel-Perfect via PNG Transparente**: O frontend gera quadros PNG transparentes na resolução final (`1920x1080` ou `1080x1920`) para cada legenda usando o mesmo `drawCaptionOnCanvas` do monitor ao vivo. Isso elimina problemas de fontes ausentes ou escape de caminhos no Windows (`drawtext`) e preserva acentuação em português, caixas arredondadas e sombras com fidelidade idêntica ao preview.
2. **Grafo `filter_complex_script`**:
   - Um canvas base na resolução e duração do projeto recebe cada clipe de vídeo/imagem escalonado (`scale` + `pad`), cortado (`trim` + `setpts`) e posicionado temporalmente com `overlay=enable='between(t,start,end)'`.
   - As camadas de legenda PNG são sobrepostas nos respectivos intervalos de tempo.
   - Todas as fontes de áudio ativas (áudio original dos vídeos não silenciados, tomadas de narração e músicas de fundo) passam por `atrim`, `atempo` (se houver ajuste de velocidade), `volume`, `afade` (entrada/saída), `aresample=44100` estéreo e `adelay`, sendo combinadas via `amix` em AAC 192 kbps + vídeo H.264 (`libx264`, `-movflags +faststart`).
   - O grafo completo é gravado em arquivo temporário e passado via `-filter_complex_script`, evitando o limite de 32.767 caracteres da linha de comando do Windows em projetos longos.
