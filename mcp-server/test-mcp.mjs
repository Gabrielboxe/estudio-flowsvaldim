import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverEntry = path.join(__dirname, 'index.mjs');

async function runTests() {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowsvaldim-mcp-test-'));

  // Seed settings with a fake secret to verify redaction
  fs.writeFileSync(
    path.join(tmpDataDir, 'configuracoes.json'),
    JSON.stringify({
      channelName: 'Canal Teste Flowsvaldim',
      channelNiche: 'Tecnologia e YouTube',
      geminiApiKey: 'SUPER_SECRET_KEY_SHOULD_NEVER_LEAK',
    }),
    'utf8'
  );

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverEntry, '--data-dir', tmpDataDir],
  });

  const client = new Client({
    name: 'flowsvaldim-test-client',
    version: '1.0.0',
  });

  try {
    await client.connect(transport);

    // 1. Verify capabilities discovery
    const { tools } = await client.listTools();
    const { resources } = await client.listResources();
    const { prompts } = await client.listPrompts();

    assert.equal(tools.length, 10, `Expected 10 tools, got ${tools.length}`);
    assert.equal(resources.length, 3, `Expected 3 resources, got ${resources.length}`);
    assert.equal(prompts.length, 3, `Expected 3 prompts, got ${prompts.length}`);
    console.log(`✓ Descoberta MCP OK: ${tools.length} tools, ${resources.length} resources, ${prompts.length} prompts`);

    // 2. Verify channel profile & secret redaction
    const profRes = await client.callTool({ name: 'obter_perfil_canal', arguments: {} });
    const profText = profRes.content[0].text;
    assert.ok(profText.includes('Canal Teste Flowsvaldim'), 'Channel name should match');
    assert.ok(!profText.includes('SUPER_SECRET_KEY_SHOULD_NEVER_LEAK'), 'API key must NEVER leak');
    console.log('✓ obter_perfil_canal OK (chaves de API protegidas)');

    // 3. Create a YouTube script via MCP
    const createRes = await client.callTool({
      name: 'criar_roteiro',
      arguments: {
        title: '3 Atalhos Incríveis no Windows 11',
        topic: 'Produtividade Windows 11',
        format: 'shorts',
        thumbnailIdea: 'Teclado brilhando com seta vermelha',
        suggestedTitles: ['3 Atalhos do Windows 11 #shorts', 'Você Sabia Desses Atalhos?'],
        blocks: [
          {
            type: 'hook',
            heading: 'Gancho 0-5s',
            speech: 'Se você usa Windows todo dia e não conhece esses 3 atalhos, está perdendo tempo!',
            visualNotes: 'Close no teclado + texto grande',
          },
          {
            type: 'content',
            heading: 'Atalho Win + V',
            speech: 'O primeiro é Windows mais V. Ele abre todo o histórico de textos que você copiou.',
            visualNotes: 'Gravação de tela mostrando histórico',
          },
        ],
      },
    });
    const created = JSON.parse(createRes.content[0].text);
    assert.equal(created.ok, true);
    assert.ok(created.id);
    console.log(`✓ criar_roteiro OK (ID: ${created.id})`);

    // 4. List and Read script
    const listRes = await client.callTool({ name: 'listar_roteiros', arguments: { formato: 'shorts' } });
    const listed = JSON.parse(listRes.content[0].text);
    assert.equal(listed.total, 1);

    const readRes = await client.callTool({ name: 'ler_roteiro', arguments: { idOuTitulo: created.id } });
    const readData = JSON.parse(readRes.content[0].text);
    assert.equal(readData.blocks.length, 2);
    console.log('✓ listar_roteiros e ler_roteiro OK');

    // 5. Update script status
    const updRes = await client.callTool({
      name: 'atualizar_roteiro',
      arguments: { id: created.id, status: 'editando' },
    });
    const updData = JSON.parse(updRes.content[0].text);
    assert.equal(updData.status, 'editando');
    console.log('✓ atualizar_roteiro OK');

    // 6. Generate synchronized captions in video editor
    const capRes = await client.callTool({
      name: 'gerar_legendas_no_editor',
      arguments: { scriptId: created.id, duracaoAlvoSegundos: 12 },
    });
    const capData = JSON.parse(capRes.content[0].text);
    assert.equal(capData.ok, true);
    assert.equal(capData.aspectRatio, '9:16');
    console.log(`✓ gerar_legendas_no_editor OK (${capData.mensagem})`);

    // 7. Edit timeline & inspect active project
    await client.callTool({
      name: 'editar_timeline_projeto',
      arguments: { acao: 'adicionar_legenda', texto: 'Inscreva-se!', inicioSeg: 12.2, duracaoSeg: 2.5 },
    });
    const projRes = await client.callTool({ name: 'inspecionar_projeto_video', arguments: {} });
    const projData = JSON.parse(projRes.content[0].text);
    assert.equal(projData.aspectRatio, '9:16');
    assert.ok(projData.faixas.captions.length >= 2);
    console.log('✓ editar_timeline_projeto e inspecionar_projeto_video OK');

    // 8. Read MCP Resources & Prompts
    const rScripts = await client.readResource({ uri: 'flowsvaldim://roteiros' });
    assert.ok(rScripts.contents[0].text.includes('3 Atalhos Incríveis no Windows 11'));

    const promptRes = await client.getPrompt({
      name: 'criar_roteiro_youtube',
      arguments: { tema: 'Iluminação caseira para YouTube', formato: 'longo' },
    });
    assert.ok(promptRes.messages[0].content.text.includes('obter_perfil_canal'));
    console.log('✓ Resources e Prompts MCP OK');

    console.log('\n🎉 TODOS OS TESTES DO MÓDULO MCP ESTÚDIO FLOWSVALDIM PASSARAM!');
  } finally {
    await client.close();
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('❌ Falha nos testes MCP:', err);
  process.exit(1);
});
