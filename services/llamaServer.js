// services/llamaServer.js - llama.cpp prebuilt: tự tải binary, spawn nền, health, auto-restart, kill
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from '../utils/config.js';

const GITHUB_API = 'https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=10';
const HEADERS = {
  'User-Agent': 'BND/2.0 (+llama-server)',
  Accept: 'application/vnd.github+json',
};

let child = null;
let starting = null;
let restartTimer = null;
let stopping = false;
let ready = false;
let externalReady = false;
let currentModelPath = null;
let restartAttempts = 0;
let lastError = null;
let logTail = '';
let processExited = false;

export function baseUrl() {
  return config.llamaHttpUrl || `http://127.0.0.1:${config.llamaPort}`;
}

export function isRunning() {
  return ready;
}

export function getLastError() {
  return lastError?.message ?? lastError ?? logTail.slice(-500);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Chọn asset Linux x64 CPU theo tên, không ghi cứng tên file. */
export function pickCpuAsset(assets) {
  const candidates = (assets ?? []).filter((asset) => {
    const name = String(asset.name ?? '').toLowerCase();
    if (!/\.(tar\.gz|zip)$/.test(name)) return false;
    if (!/llama/.test(name)) return false;
    if (!/(linux|ubuntu)/.test(name)) return false;
    if (!/(x64|x86_64)/.test(name)) return false;
    // Loại GPU/arm/mainframe: chỉ giữ bản CPU x64 thường
    if (/(cuda|cudart|rocm|vulkan|sycl|openvino|zdnn|s390x|arm64|aarch_64|armv|win|mac|osx|android|ios)/.test(name)) return false;
    return true;
  });

  candidates.sort((left, right) => {
    const score = (asset) => (/\.tar\.gz$/i.test(asset.name) ? 2 : 1);
    return score(right) - score(left) || String(right.name).localeCompare(String(left.name));
  });
  return candidates[0] ?? null;
}

async function findAsset() {
  const response = await fetch(GITHUB_API, {
    headers: HEADERS,
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`GitHub API trả HTTP ${response.status}`);
  const releases = await response.json();
  if (!Array.isArray(releases)) throw new Error('GitHub API không trả danh sách release.');

  for (const release of releases) {
    const asset = pickCpuAsset(release.assets);
    if (asset) return { asset, tag: release.tag_name };
  }
  throw new Error('Không tìm thấy asset llama.cpp CPU x64 trong 10 release gần nhất.');
}

async function downloadFile(url, target) {
  const response = await fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} khi tải ${url}`);

  const total = Number(response.headers.get('content-length')) || 0;
  let downloaded = 0;
  let lastPercent = -1;
  const counter = new Transform({
    transform(chunk, _encoding, callback) {
      downloaded += chunk.byteLength;
      if (total) {
        const percent = Math.floor((downloaded / total) * 10) * 10;
        if (percent !== lastPercent) {
          lastPercent = percent;
          console.log(`[llama-server] tải ${percent}% · ${Math.round(downloaded / 1048576)}/${Math.round(total / 1048576)} MB`);
        }
      }
      callback(null, chunk);
    },
  });

  await pipeline(Readable.fromWeb(response.body), counter, fs.createWriteStream(target));
}

function findServerBinary(directory) {
  let found = null;
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (/^llama-server(\.exe)?$/.test(entry.name) && (!found || full.length < found.length)) found = full;
    }
  };
  visit(directory);
  return found;
}

async function downloadBinary() {
  const { asset, tag } = await findAsset();
  const binDir = path.dirname(config.llamaServerBin);
  fs.mkdirSync(binDir, { recursive: true });

  const archive = path.join(binDir, `.llama-${tag}.${asset.name.endsWith('.zip') ? 'zip' : 'tar.gz'}`);
  const extractDir = path.join(binDir, `.extract-${tag}`);
  console.log(`[llama-server] Đang tải bản ${tag}: ${asset.name}`);

  try {
    if (!fs.existsSync(archive)) await downloadFile(asset.browser_download_url, archive);
    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.mkdirSync(extractDir, { recursive: true });

    const isZip = archive.endsWith('.zip');
    const result = isZip
      ? spawnSync('unzip', ['-o', '-q', archive, '-d', extractDir], { encoding: 'utf8' })
      : spawnSync('tar', ['-xzf', archive, '-C', extractDir], { encoding: 'utf8' });

    if (result.error?.code === 'ENOENT') {
      throw new Error(`Cần lệnh ${isZip ? 'unzip' : 'tar'} có sẵn trong image để giải nén llama-server.`);
    }
    if (result.status !== 0) {
      throw new Error(`Giải nén thất bại: ${String(result.stderr ?? '').slice(0, 200)}`);
    }

    const binary = findServerBinary(extractDir);
    if (!binary) throw new Error('Không tìm thấy llama-server trong archive.');

    // Copy cả thư mục chứa binary: llama-server nạp các lib .so ngay bên cạnh
    const binaryDir = path.dirname(binary);
    for (const entry of fs.readdirSync(binaryDir, { withFileTypes: true })) {
      // Bỏ qua thư mục, copy cả file thường lẫn symlink (.so.1 -> .so.1.x.x)
      if (entry.isFile() || entry.isSymbolicLink()) {
        fs.copyFileSync(path.join(binaryDir, entry.name), path.join(binDir, entry.name));
      }
    }
    fs.chmodSync(config.llamaServerBin, 0o755);
    console.log(`[llama-server] Đã cài ${config.llamaServerBin}`);
  } finally {
    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.rmSync(archive, { force: true });
  }
}

async function ensureBinary() {
  try {
    const stat = fs.statSync(config.llamaServerBin);
    // Binary cần các file .so đi cùng trong archive
    const dir = path.dirname(config.llamaServerBin);
    const required = ['libllama-server-impl.so', 'libllama-common.so.1', 'libllama.so.1', 'libggml.so.1'];
    const complete = required.every((name) => fs.existsSync(path.join(dir, name)));
    if (stat.isFile() && (stat.mode & 0o111) && complete) return config.llamaServerBin;
  } catch {
    // chưa có -> tải
  }
  if (!config.llamaAutoDownload) {
    throw new Error(`Không có llama-server tại ${config.llamaServerBin}. Bật LLAMA_AUTO_DOWNLOAD=true hoặc tự đặt file.`);
  }
  await downloadBinary();
  return config.llamaServerBin;
}

function handleOutput(chunk) {
  const text = chunk.toString();
  logTail = `${logTail}${text}`.slice(-4000);
  for (const line of text.split('\n')) {
    if (/(error|failed|warn|listen|loaded|ready)/i.test(line)) {
      console.log(`[llama-server] ${line.trim().slice(0, 300)}`);
    }
  }
}

function scheduleRestart() {
  if (stopping || restartTimer) return;
  restartAttempts += 1;
  const delay = Math.min(30000, 2000 * restartAttempts);
  console.warn(`[llama-server] Process đã thoát, khởi động lại sau ${delay / 1000}s...`);
  restartTimer = setTimeout(() => {
    restartTimer = null;
    if (!stopping && currentModelPath) {
      ensureRunning(currentModelPath).catch((error) => {
        console.error('[llama-server] Restart thất bại:', error?.message ?? error);
      });
    }
  }, delay);
  restartTimer.unref();
}

async function waitForHealth(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (processExited && !config.llamaHttpUrl) {
      throw new Error(`llama-server thoát sớm. ${getLastError()}`);
    }
    try {
      const response = await fetch(`${baseUrl()}/health`, {
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) return true;
    } catch {
      // server chưa sẵn sàng
    }
    await sleep(500);
  }
  throw new Error(`llama-server không phản hồi /health sau ${Math.round(timeoutMs / 1000)}s. ${getLastError()}`);
}

async function doStart(modelPath) {
  currentModelPath = modelPath;
  stopping = false;
  ready = false;
  processExited = false;

  if (config.llamaHttpUrl) {
    await waitForHealth(Math.min(config.llamaStartupTimeout, 10000));
    externalReady = true;
    ready = true;
    console.log(`[llama-server] Dùng HTTP có sẵn ${baseUrl()}`);
    return true;
  }

  const binary = await ensureBinary();
  const args = [
    '-m', modelPath,
    '-c', String(config.contextSize),
    '-t', String(config.threads),
    '--parallel', '1',
    '--jinja',
    '-ngl', '0',
    '--host', '127.0.0.1',
    '--port', String(config.llamaPort),
  ];

  child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child.stdout?.on('data', handleOutput);
  child.stderr?.on('data', handleOutput);
  child.on('error', (error) => {
    lastError = error;
    ready = false;
    processExited = true;
    scheduleRestart();
  });
  child.on('exit', (code, signal) => {
    processExited = true;
    if (!stopping) {
      lastError = new Error(`llama-server thoát (code=${code}, signal=${signal})`);
      ready = false;
      child = null;
      scheduleRestart();
    }
  });

  await waitForHealth(config.llamaStartupTimeout);
  ready = true;
  restartAttempts = 0;
  console.log(`[llama-server] Sẵn sàng tại ${baseUrl()} (pid=${child?.pid ?? '?'})`);
  return true;
}

/** Đảm bảo server đang chạy; chỉ spawn một lần dù gọi đồng thời. */
export async function ensureRunning(modelPath) {
  if (ready) return true;
  if (starting) return starting;
  starting = doStart(modelPath)
    .catch((error) => {
      lastError = error;
      throw error;
    })
    .finally(() => { starting = null; });
  return starting;
}

function killNow() {
  if (child && child.exitCode === null && !child.killed) child.kill('SIGTERM');
}

export async function stop() {
  stopping = true;
  externalReady = false;
  ready = false;
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  if (!child) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  killNow();
  const timeout = new Promise((resolve) => setTimeout(resolve, 3000));
  await Promise.race([exited, timeout]);
  if (child && child.exitCode === null) child.kill('SIGKILL');
  child = null;
}

process.on('exit', killNow);
process.on('SIGINT', killNow);
process.on('SIGTERM', killNow);
