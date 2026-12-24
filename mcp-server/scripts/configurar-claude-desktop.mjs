import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveDataDir } from '../storage.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MCP_INDEX_PATH = path.resolve(__dirname, '..', 'index.mjs');

function getClaudeDesktopConfigPath() {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'Claude', 'claude_desktop_config.json');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  }
  return path.join(os.homedir(), '.config', 'Claude', 'claude_desktop_config.json');
}

function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const dataDir = resolveDataDir(args);
  const configPath = getClaudeDesktopConfigPath();

  let currentConfig = {};
  if (fs.existsSync(configPath)) {
    try {
      const raw = fs.readFileSync(configPath, 'utf8');
      currentConfig = raw.trim() ? JSON.parse(raw) : {};
    } catch (err) {
      console.error(`[ERRO] Não foi possível ler ${configPath}: ${err.message}`);
      process.exit(1);
    }
  }

  if (!currentConfig.mcpServers || typeof currentConfig.mcpServers !== 'object') {
    currentConfig.mcpServers = {};
  }

  currentConfig.mcpServers['estudio-flowsvaldim'] = {
    command: 'node',
    args: [MCP_INDEX_PATH],
    env: {
      FLOWSVALDIM_DATA_DIR: dataDir,
    },
  };

  if (dryRun) {
    console.log('[DRY-RUN] Caminho do Claude Desktop:', configPath);
    console.log(JSON.stringify(currentConfig, null, 2));
    return;
  }

  fs.mkdirSync(path.dirname(configPath), { recursive: true });

  if (fs.existsSync(configPath)) {
    const backupPath = `${configPath}.backup-${Date.now()}.json`;
    fs.copyFileSync(configPath, backupPath);
    console.log(`[Backup] Cópia de segurança salva em: ${backupPath}`);
  }

  fs.writeFileSync(configPath, JSON.stringify(currentConfig, null, 2), 'utf8');

  console.log('\n================================================================');
  console.log('  Estúdio Flowsvaldim MCP configurado no Claude Desktop!');
  console.log('================================================================');
  console.log(`Arquivo atualizado : ${configPath}`);
  console.log(`Servidor MCP       : ${MCP_INDEX_PATH}`);
  console.log(`Pasta de dados     : ${dataDir}`);
  console.log('\nPróximo passo:');
  console.log('  1. Feche completamente o Claude Desktop (inclusive na bandeja do sistema).');
  console.log('  2. Abra o Claude Desktop novamente.');
  console.log('  3. Clique no ícone de ferramentas/conectores e confirme "estudio-flowsvaldim".\n');
}

main();
