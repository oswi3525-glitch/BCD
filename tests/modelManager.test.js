// tests/modelManager.test.js - Không tải model khi đã tắt auto download
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.MODEL_AUTO_DOWNLOAD = 'false';
process.env.MODEL_PATH = '/tmp/opencode/khong-co-model.gguf';

const { ensureModel } = await import('../services/modelManager.js');

test('báo lỗi thân thiện khi thiếu GGUF và tắt auto download', async () => {
  await assert.rejects(() => ensureModel(), /Không tìm thấy model hợp lệ/);
});
