// tests/api.test.js - Kiểm tra mã hiệu, quà và API key (file test nằm ở /tmp)
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.USER_DATA_FILE = '/tmp/opencode/bnd-test-users.json';
process.env.API_KEY = 'test-secret-key';

const users = await import('../services/userStore.js');
const events = await import('../services/eventService.js');
const { validateApiKey } = await import('../services/webhook.js');

before(() => {
  fs.rmSync(process.env.USER_DATA_FILE, { force: true });
  users.init();
});

test('tạo mã hiệu, băm mật khẩu, đăng nhập', async () => {
  const created = await users.createUser('discord-1');
  assert.match(created.code, /^BND-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.equal(users.verifyPassword(created.code, created.password), true);
  assert.equal(users.verifyPassword(created.code, 'wrong'), false);
  assert.equal(users.findByDiscord('discord-1').code, created.code);

  const raw = fs.readFileSync(process.env.USER_DATA_FILE, 'utf8');
  assert.ok(!raw.includes(created.password));
  assert.ok(!raw.includes('passwordHash":null'));

  const view = users.publicView(users.findByCode(created.code));
  assert.equal(view.passwordHash, undefined);
  assert.equal(view.salt, undefined);
});

test('sự kiện: redeem đúng và quà có pity sau 5 lần', async () => {
  const event = events.startEvent('Giáng sinh', 'admin-1', 'channel-1');
  assert.equal(events.isValidRedeem(event.redeemCode), true);
  assert.equal(events.isValidRedeem('SAI'), false);

  const user = users.findByDiscord('discord-1');
  assert.equal(events.alreadyChecked(user, event), false);
  for (let index = 0; index < 5; index++) await events.drawForUser(user, event);

  const updated = users.findByCode(user.code);
  assert.equal(updated.spins, 5);
  assert.equal(events.alreadyChecked(updated, event), true);
  assert.ok(updated.gifts.some((gift) => gift.key !== 'none'), 'pity 5 lần phải ra quà');
  events.endEvent();
  assert.equal(events.getEvent(), null);
});

test('API key so sánh constant-time', () => {
  assert.equal(validateApiKey('test-secret-key'), true);
  assert.equal(validateApiKey('sai'), false);
  assert.equal(validateApiKey(), false);
});
