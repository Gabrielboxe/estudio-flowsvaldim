# Estúdio Flowsvaldim — Criador Portátil para YouTube

O **Estúdio Flowsvaldim** é um aplicativo desktop **100% portátil para Windows** criado para facilitar todo o fluxo de criação de vídeos para o YouTube em um único lugar, sem exigir instalação nem conhecimentos avançados de edição.

## O que o Estúdio Flowsvaldim faz

1. **Estúdio de Roteiros com IA (`1. Roteiros & IA`)**
   - Criação de roteiros estruturados em blocos pensados para retenção no YouTube (*Gancho 0–15s*, *Introdução*, *Desenvolvimento*, *B-Roll / Direção Visual*, *CTA* e *Encerramento*).
   - Colunas separadas para **"O que falar"** e **"O que mostrar na tela"**.
   - Melhoria de gancho inicial e sugestão de **5 títulos magnéticos + conceito de Thumbnail**.
   - **Flexibilidade total de IA**:
     - **Google Gemini** (chave gratuita via Google AI Studio)
     - **Groq Cloud** (Llama 3.3 ultra-rápido)
     - **OpenAI** (GPT-4o / GPT-4o-mini)
     - **Ollama Local** (`http://127.0.0.1:11434` — 100% offline rodando no próprio PC)
     - **Modo Estruturado Offline integrado** (funciona imediatamente sem internet e sem chave)

2. **Teleprompter com Gravador de Narração (`2. Teleprompter & Voz`)**
   - Rolagem suave com velocidade e tamanho de fonte ajustáveis + modo espelho horizontal.
   - Contagem regressiva (`3, 2, 1`), medidor visual de nível de microfone (VU Meter) em tempo real e conversão automática para WAV.
   - Envia a voz gravada direto para a faixa de **Narração** do editor e já posiciona as **Legendas** sincronizadas na timeline.

3. **Editor Visual Multi-Faixa Intuitivo (`3. Editor de Vídeo & Áudio`)**
   - **4 faixas visuais claras**: `Legendas`, `Vídeo / Cenas`, `Narração (Voz)` e `Música / SFX`.
   - **Ferramentas diretas**:
     - Cortar/dividir na agulha (botão **Cortar na Agulha** ou tecla `S`)
     - Ajustar início e duração arrastando as bordas dos blocos
     - Juntar clipes sem espaços vazios com 1 clique
     - Nivelamento inteligente de música de fundo (`20%` com fade-in e fade-out suaves)
     - Gerador integrado de **Cartelas de Cena**
     - Alternância entre **16:9 (YouTube Horizontal)** e **9:16 (YouTube Shorts)**
   - **Exportação Nativa MP4 (H.264 + AAC)** usando `ffmpeg.exe` já embutido no pacote portátil.

---

## Como usar no Windows (Modo Portátil — Sem Instalação)

Baixe a versão mais recente pronta para Windows 64-bits diretamente na aba **[Releases do Repositório](https://github.com/Gabrielboxe/estudio-flowsvaldim/releases/latest)** (ou na pasta `release/` ao compilar localmente):

- **`Estudio-Flowsvaldim-Portable-1.0.0.exe`**: Executável portátil único. Basta colocar em qualquer pasta (ou pendrive) e dar dois cliques.
- **`Estudio-Flowsvaldim-1.0.0-win.zip`**: Pasta portátil compactada. Basta extrair em qualquer lugar (ou pendrive) e abrir `Estudio Flowsvaldim.exe`.

Ao abrir, o aplicativo cria automaticamente a pasta **`Estudio-Flowsvaldim-Dados/`** ao lado do executável contendo:
- `roteiros.json` — Todos os roteiros salvos
- `projeto_ativo.json` — Projeto de edição atual
- `configuracoes.json` — Preferências e configuração de IA
- `midia/` — Vídeos, imagens e trilhas copiadas para transporte no pendrive
- `gravacoes/` — Narrações gravadas no Teleprompter
- `exportados/` — Vídeos `.mp4` finalizados prontos para enviar ao YouTube

---

## Como rodar ou compilar a partir do código-fonte

```bash
# Instalar dependências
npm install

# Rodar interface em modo desenvolvimento
npm run dev

# Abrir janela desktop Electron local
npm run electron:start

# Gerar pacotes portáteis para Windows (.exe e .zip) em release/
npm run pack:win
```

---

## Documentação Completa

- **[Guia do Usuário](docs/GUIA_DO_USUARIO.md)** — Passo a passo prático de uso (Roteiros com IA, Teleprompter e Editor Visual).
- **[Arquitetura Técnica](docs/ARQUITETURA.md)** — Detalhes dos módulos Electron/React, motor de portabilidade e pipeline de renderização FFmpeg.

