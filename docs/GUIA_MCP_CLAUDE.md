# Guia de Instalação e Uso — Módulo MCP (Claude) do Estúdio Flowsvaldim

O **Estúdio Flowsvaldim** conta com um módulo oficial **MCP (Model Context Protocol)** que conecta o **Claude Desktop** e o **Claude Code** diretamente à pasta portátil `Estudio-Flowsvaldim-Dados/`.

Com o MCP ativo, você pode conversar normalmente com o Claude para:
- Criar roteiros estruturados em blocos (Gancho, Conteúdo, B-Roll, CTA e Encerramento) já salvos dentro do aplicativo.
- Ler roteiros existentes, melhorar ganchos dos primeiros 15 segundos e sugerir 5 títulos + ideia de Thumbnail.
- Gerar e sincronizar legendas diretamente na timeline do Editor Visual.
- Inspecionar a timeline, fechar espaços vazios entre vídeos e nivelar a música de fundo para `20%`.

> **Sincronização ao vivo:** Se o **Estúdio Flowsvaldim** estiver aberto enquanto você usa o Claude, basta clicar de volta na janela do aplicativo que os novos roteiros e legendas aparecem automaticamente!

---

## Pré-requisitos

1. **Node.js 20 ou superior** instalado no computador ([baixar em nodejs.org](https://nodejs.org/)).
2. **Claude Desktop** instalado no Windows/macOS ([claude.ai/download](https://claude.ai/download)) **ou** **Claude Code** no terminal.
3. O código do repositório `estudio-flowsvaldim` clonado ou baixado em uma pasta do seu PC.

---

## Instalação no Claude Desktop (Windows)

### Opção A — Instalação Automática em 1 Clique (Recomendado)

1. Abra a pasta do projeto `estudio-flowsvaldim`.
2. Dê dois cliques em **`instalar-mcp-claude.bat`**.
3. O script instalará as dependências do servidor MCP e perguntará opcionalmente o caminho da sua pasta `Estudio-Flowsvaldim-Dados` (se você usa o `.exe` em um pendrive, ex: `E:\Estudio-Flowsvaldim-Dados`, informe o caminho; caso contrário pressione **Enter** para detecção automática).
4. **Reinicie completamente o Claude Desktop**: clique com o botão direito no ícone do Claude próximo ao relógio do Windows (bandeja do sistema) → **Quit / Sair**, e abra o Claude novamente.

*(Você também pode executar a instalação automática via terminal com `npm run mcp:setup && npm run mcp:install-claude` — ou passando `-- --data-dir "C:\Caminho\Estudio-Flowsvaldim-Dados"`).*

---

### Opção B — Instalação Manual no Claude Desktop

1. Instale as dependências do módulo MCP na pasta do projeto:
   ```bash
   cd mcp-server
   npm install
   ```
2. Abra o arquivo de configuração do Claude Desktop:
   - **Windows**: pressione `Win + R`, digite `%APPDATA%\Claude\claude_desktop_config.json` e pressione **Enter** (crie o arquivo se ainda não existir).
   - **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
   - **Linux**: `~/.config/Claude/claude_desktop_config.json`
3. Adicione o bloco `"estudio-flowsvaldim"` dentro de `"mcpServers"` (substituindo pelos caminhos reais da sua máquina — use barras duplas `\\` no Windows):

```json
{
  "mcpServers": {
    "estudio-flowsvaldim": {
      "command": "node",
      "args": [
        "C:\\Users\\SEU_USUARIO\\estudio-flowsvaldim\\mcp-server\\index.mjs"
      ],
      "env": {
        "FLOWSVALDIM_DATA_DIR": "C:\\Users\\SEU_USUARIO\\Documents\\Estudio-Flowsvaldim-Dados"
      }
    }
  }
}
```

4. Salve o arquivo, feche completamente o Claude Desktop (inclusive na bandeja do sistema) e abra novamente.

---

## Instalação no Claude Code (CLI)

O repositório já inclui o arquivo **`.mcp.json`** na raiz! Ao abrir o Claude Code dentro da pasta `estudio-flowsvaldim`:

1. Rode `npm run mcp:setup` uma única vez para instalar as dependências em `mcp-server/`.
2. Inicie o `claude` dentro da pasta e aprove o servidor MCP `estudio-flowsvaldim` quando solicitado.

Ou registre globalmente pelo comando oficial do Claude Code:

```bash
claude mcp add estudio-flowsvaldim -e FLOWSVALDIM_DATA_DIR="C:\Caminho\Estudio-Flowsvaldim-Dados" -- node "C:\Caminho\estudio-flowsvaldim\mcp-server\index.mjs"
```

---

## Como apontar para a pasta do Aplicativo Portátil (.exe / Pendrive)

- Se você usa o **`Estudio-Flowsvaldim-Portable-1.1.0.exe`** em uma pasta ou pendrive (ex.: `E:\YouTube\Estudio-Flowsvaldim-Portable-1.1.0.exe`), o app salva tudo em `E:\YouTube\Estudio-Flowsvaldim-Dados`.
- Se você usou o **`Estudio-Flowsvaldim-Instalador-1.1.0.exe`**, os dados ficam em `C:\Users\<SeuUsuario>\Documents\Estudio-Flowsvaldim-Dados` (ou ao lado do executável se a pasta permitir escrita).
- Basta informar esse caminho na variável `FLOWSVALDIM_DATA_DIR` (no `claude_desktop_config.json` ou ao rodar `instalar-mcp-claude.bat`).

---

## Ferramentas, Recursos e Prompts Disponíveis no Claude

### Ferramentas (Tools)

| Ferramenta | O que o Claude consegue fazer |
| :--- | :--- |
| `obter_perfil_canal` | Lê nome do canal, nicho, tom padrão e pasta ativa (nunca expõe chaves de API). |
| `listar_roteiros` | Lista roteiros salvos com filtros por busca, status ou formato (`longo`/`shorts`). |
| `ler_roteiro` | Lê todos os blocos (`speech` e `visualNotes`), títulos sugeridos e thumbnail de um roteiro. |
| `criar_roteiro` | Cria e salva um novo roteiro estruturado direto na biblioteca do aplicativo. |
| `atualizar_roteiro` | Edita blocos, status, título, ideia de capa ou lista de títulos sugeridos de um roteiro. |
| `excluir_roteiro` | Remove um roteiro da biblioteca pelo ID. |
| `gerar_legendas_no_editor` | Converte um roteiro em legendas sincronizadas na timeline do Editor Visual. |
| `inspecionar_projeto_video` | Lê proporção (`16:9`/`9:16`), duração total, clipes de vídeo/voz/música e legendas. |
| `editar_timeline_projeto` | Adiciona/edita/remove legendas, junta vídeos sem espaços, nivela música (`20%`) ou muda proporção. |
| `listar_midias_locais` | Lista arquivos presentes nas pastas `midia/`, `gravacoes/` e `exportados/`. |

### Recursos (Resources)
- `flowsvaldim://canal/perfil` — Identidade do canal e caminho portátil.
- `flowsvaldim://roteiros` — Resumo atualizado de todos os roteiros.
- `flowsvaldim://projeto/ativo` — Estado completo da timeline de edição.

### Prompts Prontos (Menu `+` do Claude Desktop / Slash Commands)
- **`criar_roteiro_youtube`**: Cria um roteiro de alta retenção no estilo do seu canal e já salva no aplicativo.
- **`otimizar_gancho_e_ctr`**: Reescreve os primeiros 15 segundos de um roteiro salvo + sugere 5 títulos e capa.
- **`preparar_edicao_e_legendas`**: Gera legendas sincronizadas na timeline, nivela a música para `20%` e fecha espaços nos vídeos.

---

## Exemplos do que pedir ao Claude

> *"Claude, veja o perfil do meu canal no Estúdio Flowsvaldim e crie um roteiro de YouTube Shorts de 45 segundos sobre 3 atalhos escondidos do Windows 11, já salvando na minha biblioteca."*

> *"Liste meus roteiros no Estúdio Flowsvaldim, abra o último e melhore o gancho inicial para prender mais atenção nos primeiros 10 segundos."*

> *"Pegue o roteiro que acabamos de criar, gere as legendas sincronizadas no editor visual para 16:9 e nivele a música de fundo para 20%."*

---

## Segurança e Solução de Problemas

- **100% Local e Seguro**: A comunicação roda localmente via `stdio` (sem abrir portas na rede). A ferramenta `obter_perfil_canal` **nunca expõe** chaves de API (`geminiApiKey`, `openaiApiKey`, `groqApiKey`) armazenadas em `configuracoes.json`.
- **Claude Desktop não mostra as ferramentas**:
  1. Confirme se `node -v` funciona no Prompt de Comando do Windows.
  2. Verifique se todas as barras do Windows no `claude_desktop_config.json` estão duplicadas (`\\`).
  3. Feche o Claude Desktop completamente pelo ícone da bandeja do relógio e abra novamente.
- **Claude criou o roteiro, mas não apareceu no aplicativo**:
  - Verifique se a pasta em `FLOWSVALDIM_DATA_DIR` é exatamente a mesma exibida em **Configurações → Pasta ativa de dados** dentro do Estúdio Flowsvaldim.
- **Testar o servidor MCP manualmente**:
  ```bash
  npm run mcp:test
  ```
