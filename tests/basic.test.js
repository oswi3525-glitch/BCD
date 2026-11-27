// tests/basic.test.js - Kiểm tra các hàm thuần, không cần mạng hay model
import test from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../utils/config.js';
import { checkCooldown, splitMessage, stripHtml, embed, firstImageUrl } from '../utils/index.js';
import { createRateLimiter } from '../utils/rateLimit.js';
import { record, snapshot } from '../services/metrics.js';

test('system prompt đúng yêu cầu', () => {
  assert.match(config.systemPrompt, /BND/);
  assert.match(config.systemPrompt, /<30 từ/);
  assert.match(config.systemPrompt, /Không biết thì nói không biết/);
});

test('model mặc định và độ dài text 150-1024', () => {
  assert.match(config.modelPath, /qwen2\.5-0\.5b-instruct-q4_k_m\.gguf$/);
  assert.equal(config.modelName, 'qwen2.5-0.5b-instruct');
  assert.equal(config.contextSize, 2048);
  assert.ok(config.maxTokens >= 150 && config.maxTokens <= 1024);
});

test('cooldown chặn rồi hết hạn', () => {
  const store = new Map();
  assert.equal(checkCooldown(store, 'u1', 10), 0);
  assert.ok(checkCooldown(store, 'u1', 10) >= 1);
  store.set('u1', Date.now() - 1);
  assert.equal(checkCooldown(store, 'u1', 10), 0);
});

test('rate limit chặn sau N lần', () => {
  const limiter = createRateLimiter();
  for (let index = 0; index < 3; index++) assert.equal(limiter.hit('u1', 3, 60000), 0);
  assert.ok(limiter.hit('u1', 3, 60000) >= 1);
  assert.equal(limiter.hit('u2', 3, 60000), 0);
});

test('metrics đếm và tính thời gian', () => {
  record('chat', 20);
  record('chat', 40);
  const data = snapshot();
  const chat = data.operations.find((item) => item.name === 'chat');
  assert.equal(chat.count, 2);
  assert.equal(chat.avgMs, 30);
  assert.equal(chat.maxMs, 40);
  assert.ok(data.rssMB > 0);
});

test('chia tin nhắn dài', () => {
  const parts = splitMessage('a'.repeat(4500), 1900);
  assert.equal(parts.length, 3);
  assert.ok(parts.every((part) => part.length <= 1900));
});

test('stripHtml và firstImageUrl', () => {
  assert.equal(stripHtml('<p>Xin <b>chào</b> &amp; BND</p>'), 'Xin chào & BND');
  assert.equal(firstImageUrl('<img src="https://a.b/c.png">'), 'https://a.b/c.png');
  assert.equal(firstImageUrl('<img src="javascript:alert(1)">'), null);
});

test('embed chỉ nhận ảnh http(s)', () => {
  assert.equal(embed({ title: 'T', image: 'ftp://bad' }).image, undefined);
  assert.equal(embed({ title: 'T', image: 'https://good/x.png' }).image.url, 'https://good/x.png');
});
