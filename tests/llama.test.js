// tests/llama.test.js - Mock HTTP của llama-server: không mạng, không spawn, không cần model
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';

let lastPayload = null;
let requestCount = 0;

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200);
    res.end('ok');
    return;
  }
  if (req.url === '/v1/chat/completions') {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      requestCount++;
      lastPayload = JSON.parse(raw);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        choices: [{ message: { content: 'Xin chào từ test <think>ẩn</think>' } }],
      }));
    });
    return;
  }
  res.writeHead(404);
  res.end();
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
process.env.LLAMA_HTTP_URL = `http://127.0.0.1:${server.address().port}`;
process.env.AI_CACHE_TTL = '0';
process.env.AI_MAX_TOKENS = '9999';

const ai = await import('../services/ai.js');
const llamaServer = await import('../services/llamaServer.js');
const { config } = await import('../utils/config.js');

after(async () => {
  await ai.unloadModel();
  await new Promise((resolve) => server.close(resolve));
});

test('chọn asset CPU x64 theo tên, loại GPU/arm', () => {
  const assets = [
    { name: 'llama-b999-bin-ubuntu-x64.tar.gz' },
    { name: 'llama-b999-bin-ubuntu-cuda-12.8-x64.tar.gz' },
    { name: 'llama-b999-bin-linux-arm64-snapdragon.tar.gz' },
    { name: 'llama-b999-bin-ubuntu-x64.zip' },
  ];
  assert.equal(llamaServer.pickCpuAsset(assets).name, 'llama-b999-bin-ubuntu-x64.tar.gz');
  assert.equal(llamaServer.pickCpuAsset([assets[1], assets[2]]), null);
});

test('spawn dùng cwd/LD_LIBRARY_PATH và tham số --jinja/--parallel 1', () => {
  const args = llamaServer.buildSpawnArgs('/models/model.gguf');
  assert.deepEqual(args.slice(0, 2), ['-m', '/models/model.gguf']);
  assert.ok(args.includes('--jinja'));
  assert.ok(args.includes('--parallel') && args[args.indexOf('--parallel') + 1] === '1');
  assert.ok(buildSpawnEnvCheck().includes(path.resolve('bin')));
});

function buildSpawnEnvCheck() {
  const env = llamaServer.buildSpawnEnv();
  return env.LD_LIBRARY_PATH;
}

test('phân loại thư viện thiếu: archive hay hệ thống', () => {
  const result = llamaServer.classifyMissing([
    'libllama.so.1 => not found',
    'libgomp.so.1 => not found',
  ]);
  assert.deepEqual(result.fromArchive, ['libllama.so.1 => not found']);
  assert.deepEqual(result.fromSystem, ['libgomp.so.1 => not found']);
});

test('loadModel/ask dùng HTTP, cache và lịch sử hội thoại', async () => {
  assert.equal(await ai.loadModel(), true);
  assert.equal(ai.isReady(), true);

  const answer = await ai.ask('hello', 'u1', { cacheTTL: 0 });
  assert.equal(answer, 'Xin chào từ test');
  assert.equal(requestCount, 1);
  assert.equal(lastPayload.model, config.modelName);
  assert.equal(lastPayload.messages[0].role, 'system');
  assert.equal(lastPayload.messages[0].content, config.systemPrompt);
  assert.equal(lastPayload.max_tokens, 1024);
  assert.equal(lastPayload.stream, false);

  await ai.ask('again', 'u1', { cacheTTL: 0 });
  assert.equal(lastPayload.messages.length, 4);
  assert.equal(lastPayload.messages[3].role, 'user');

  assert.equal(ai.resetSession('u1'), true);
  await ai.ask('fresh', 'u1', { cacheTTL: 0 });
  assert.equal(lastPayload.messages.length, 2);

  assert.equal(ai.isBusy(), false);
});
