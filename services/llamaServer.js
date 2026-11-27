// services/llamaServer.js - llama.cpp prebuilt: tải/cài đủ thư viện, spawn, health, restart có giới hạn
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
const MAX_CONSECUTIVE_FAILURES = 3;

let child = null;
let starting = null;
let restartTimer = null;
let stopping = false;
let ready = false;
let currentModelPath = null;
let restartAttempts = 0;
let failures = 0;
let failureKey = '';
let unavailable = false;
let fatalReason = '';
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
  return fatalReason || lastError?.message || logTail.slice(-800) || 'llama-server chưa chạy.';
}

function binDir() {
  return path.resolve(path.dirname(config.llamaServerBin));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function buildSpawnArgs(modelPath) {
  return [
    '-m', modelPath,
    '-c', String(config.contextSize),
    '-t', String(config.threads),
    '--parallel', '1',
    '--jinja',
    '-ngl', '0',
    '--host', '127.0.0.1',
    '--port', String(config.llamaPort),
  ];
}

/** ld.so phải tìm thấy .so ngay bên cạnh binary: truyền LD_LIBRARY_PATH tuyệt đối. */
export function buildSpawnEnv() {
  const dir = binDir();
  const previous = process.env.LD_LIBRARY_PATH ?? '';
  return { ...process.env, LD_LIBRARY_PATH: previous ? `${dir}${path.delimiter}${previous}` : dir };
}

/** Chọn asset CPU x64 theo tên. Ưu tiên bản bin đầy đủ / static, không ghi cứng tên file. */
export function pickCpuAsset(assets) {
  const candidates = (assets ?? []).filter((asset) => {
    const name = String(asset.name ?? '').toLowerCase();
    if (!/\.(tar\.gz|zip)$/.test(name)) return false;
    if (!/llama/.test(name)) return false;
    if (!/(linux|ubuntu)/.test(name)) return false;
    if (!/(x64|x86_64)/.test(name)) return false;
    if (/(cuda|cudart|rocm|vulkan|sycl|openvino|zdnn|s390x|arm64|aarch_64|armv|win|mac|osx|android|ios)/.test(name)) return false;
    if (/(server[-_]?only|cli[-_]?only)/.test(name)) return false;
    return true;
  });

  const score = (asset) => {
    const name = String(asset.name).toLowerCase();
    let value = 0;
    if (/\.tar\.gz$/.test(name)) value += 2;
    if (/bin-(ubuntu|linux)-.*x64/.test(name)) value += 3;
    if (/static/.test(name)) value += 4;
    return value;
  };

  candidates.sort((left, right) => score(right) - score(left) || String(right.name).localeCompare(String(left.name)));
  return candidates[0] ?? null;
}

async function findAssets() {
  const response = await fetch(GITHUB_API, {
    headers: HEADERS,
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`GitHub API trả HTTP ${response.status}`);
  const releases = await response.json();
  if (!Array.isArray(releases)) throw new Error('GitHub API không trả danh sách release.');

  for (const release of releases) {
    const chosen = pickCpuAsset(release.assets);
    if (!chosen) continue;
    const sameRelease = (release.assets ?? []).filter((asset) => {
      if (asset.name === chosen.name) return true;
      const name = String(asset.name ?? '').toLowerCase();
      return /\.(tar\.gz|zip)$/.test(name) && /llama/.test(name)
        && /(linux|ubuntu)/.test(name) && /(x64|x86_64)/.test(name)
        && !/(cuda|cudart|rocm|vulkan|sycl|openvino|zdnn|s390x|arm64|aarch_64|win|mac|osx)/.test(name);
    });
    console.log(`[llama-server] Release ${release.tag_name} · asset: ${chosen.name}`);
    return { tag: release.tag_name, candidates: [chosen, ...sameRelease.filter((asset) => asset.name !== chosen.name)] };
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

/** Chép cả cây thư mục chứa binary: giữ symlink (.so.1) và quyền thực thi. */
function copyTree(source, destination, sourceRoot, destinationRoot) {
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      copyTree(from, to, sourceRoot, destinationRoot);
    } else if (entry.isSymbolicLink()) {
      let target = fs.readlinkSync(from);
      if (path.isAbsolute(target) && target.startsWith(sourceRoot)) {
        target = path.join(destinationRoot, path.relative(sourceRoot, target));
      }
      fs.rmSync(to, { force: true });
      fs.symlinkSync(target, to);
    } else if (entry.isFile()) {
      fs.copyFileSync(from, to);
      fs.chmodSync(to, fs.statSync(from).mode);
    }
  }
}

/** Trả về các dòng "not found" của ldd, log NGUYÊN dòng (không cắt). */
export function checkLibraries(binary) {
  const result = spawnSync('ldd', [binary], {
    cwd: binDir(),
    env: buildSpawnEnv(),
    encoding: 'utf8',
  });

  if (result.error?.code === 'ENOENT') {
    console.log('[llama-server] Không có ldd trong image, bỏ qua kiểm tra thư viện.');
    return { ok: true, missing: [], skipped: true };
  }

  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  const missing = output.split('\n')
    .map((line) => line.trim())
    .filter((line) => /not found/i.test(line));

  for (const line of missing) console.error(`[llama-server] THƯ VIỆN THIẾU: ${line}`);
  return { ok: missing.length === 0, missing, skipped: false };
}

export function classifyMissing(lines) {
  const fromArchive = [];
  const fromSystem = [];
  for (const line of lines) {
    const name = String(line.match(/^(\S+)/)?.[1] ?? '').toLowerCase();
    if (/^(libllama|libggml|libmtmd)/.test(name)) fromArchive.push(line);
    else fromSystem.push(line);
  }
  return { fromArchive, fromSystem };
}

function libraryError(missing) {
  const { fromArchive, fromSystem } = classifyMissing(missing);
  if (fromArchive.length) {
    return new Error(
      `Archive llama.cpp thiếu thư viện đi kèm: ${fromArchive.join('; ')}. ` +
      'Xoá ./bin để tải lại bản bin đầy đủ.',
    );
  }
  return new Error(
    `Thiếu thư viện hệ thống: ${fromSystem.join('; ')}. ` +
    'Image Docker/Pterodactyl cần các package này (vd libgomp1, libstdc++6, libcurl4); ' +
    'không có sudo nên phải cài qua Egg/startup script.',
  );
}

function readMarker(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, '.installed'), 'utf8'));
  } catch {
    return null;
  }
}

function writeMarker(dir, tag, assetName) {
  fs.writeFileSync(path.join(dir, '.installed'), JSON.stringify({ tag, asset: assetName }));
}

async function installAsset(asset, tag, dir) {
  const archive = path.join(dir, `.asset-${tag}-${asset.name}`);
  const extractDir = path.join(dir, '.extract');

  try {
    await downloadFile(asset.browser_download_url, archive);
    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.mkdirSync(extractDir, { recursive: true });

    const isZip = archive.endsWith('.zip');
    const result = isZip
      ? spawnSync('unzip', ['-o', '-q', archive, '-d', extractDir], { encoding: 'utf8' })
      : spawnSync('tar', ['-xzf', archive, '-C', extractDir], { encoding: 'utf8' });

    if (result.error?.code === 'ENOENT') {
      throw new Error(`Cần lệnh ${isZip ? 'unzip' : 'tar'} có sẵn trong image để giải nén llama-server.`);
    }
    if (result.status !== 0) throw new Error(`Giải nén thất bại: ${String(result.stderr ?? '').slice(0, 300)}`);

    const binary = findServerBinary(extractDir);
    if (!binary) throw new Error('Không tìm thấy llama-server trong archive.');

    const sourceDir = path.dirname(binary);
    copyTree(sourceDir, dir, extractDir, dir);
    fs.chmodSync(config.llamaServerBin, 0o755);

    const files = fs.readdirSync(dir).filter((name) => name !== '.extract' && !name.startsWith('.asset-'));
    console.log(`[llama-server] Đã giải nén ${files.length} file vào ${dir}: ${files.slice(0, 30).join(', ')}`);

    const check = checkLibraries(config.llamaServerBin);
    if (!check.ok) throw libraryError(check.missing);
    writeMarker(dir, tag, asset.name);
    console.log(`[llama-server] Cài xong ${asset.name}`);
    return config.llamaServerBin;
  } finally {
    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.rmSync(archive, { force: true });
  }
}

async function ensureBinary() {
  const bin = config.llamaServerBin;
  const dir = binDir();
  const marker = readMarker(dir);

  try {
    const stat = fs.statSync(bin);
    if (stat.isFile() && (stat.mode & 0o111) && checkLibraries(bin).ok) return bin;
  } catch {
    // kiểm tra bên dưới sẽ tải lại
  }

  if (!config.llamaAutoDownload) {
    throw new Error(`Không có llama-server hợp lệ tại ${bin}. Bật LLAMA_AUTO_DOWNLOAD=true hoặc tự cài.`);
  }

  console.log(
    `[llama-server] Bản cài cũ thiếu/hỏng hoặc chưa có (marker: ${marker?.asset ?? 'không có'}), đang cài lại từ đầu...`,
  );
  const { tag, candidates } = await findAssets();
  let lastErrorOnInstall = null;

  for (const asset of candidates.slice(0, 2)) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    try {
      return await installAsset(asset, tag, dir);
    } catch (error) {
      lastErrorOnInstall = error;
      console.warn(`[llama-server] Asset ${asset.name} không dùng được: ${error?.message ?? error}`);
    }
  }

  throw new Error(`Cài llama-server thất bại: ${lastErrorOnInstall?.message ?? 'không rõ'}`);
}

function handleOutput(chunk) {
  const text = chunk.toString();
  logTail = `${logTail}${text}`.slice(-8000);
  for (const line of text.split('\n')) {
    const clean = line.trim();
    // Chỉ log sự kiện quan trọng, không spam dòng slot/timing của llama.cpp
    if (clean && /(error|failed|not found|warn|listen|loaded|ready|health|security|initializing)/i.test(clean)) {
      console.log(`[llama-server] ${clean.slice(0, 1000)}`);
    }
  }
}

function scheduleRestart() {
  if (stopping || unavailable || restartTimer) return;
  restartAttempts += 1;
  const delay = Math.min(10000, 2000 * restartAttempts);
  console.warn(`[llama-server] Process thoát, thử khởi động lại lần ${restartAttempts} sau ${delay / 1000}s...`);
  restartTimer = setTimeout(() => {
    restartTimer = null;
    if (!stopping && !unavailable && currentModelPath) {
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
    if (processExited && !config.llamaHttpUrl) throw new Error(`llama-server thoát sớm. ${getLastError()}`);
    try {
      const response = await fetch(`${baseUrl()}/health`, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return true;
    } catch {
      // server chưa sẵn sàng
    }
    await sleep(500);
  }
  throw new Error(`Không nhận được /health sau ${Math.round(timeoutMs / 1000)}s. ${getLastError()}`);
}

async function doStart(modelPath) {
  currentModelPath = modelPath;
  stopping = false;
  ready = false;
  processExited = false;

  if (config.llamaHttpUrl) {
    await waitForHealth(Math.min(config.llamaStartupTimeout, 10000));
    ready = true;
    console.log(`[llama-server] health OK qua HTTP có sẵn ${baseUrl()}`);
    return true;
  }

  const binary = await ensureBinary();
  const dir = binDir();
  child = spawn(binary, buildSpawnArgs(modelPath), {
    cwd: dir,
    env: buildSpawnEnv(),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  console.log(`[llama-server] spawn pid=${child.pid} cwd=${dir} LD_LIBRARY_PATH=${buildSpawnEnv().LD_LIBRARY_PATH}`);

  child.stdout?.on('data', handleOutput);
  child.stderr?.on('data', handleOutput);
  child.on('error', (error) => {
    lastError = error;
    processExited = true;
    scheduleRestart();
  });
  child.on('exit', (code, signal) => {
    processExited = true;
    if (!stopping) {
      lastError = new Error(`llama-server thoát (code=${code}, signal=${signal}). ${getLastError()}`);
      child = null;
      scheduleRestart();
    }
  });

  await waitForHealth(config.llamaStartupTimeout);
  ready = true;
  failures = 0;
  failureKey = '';
  restartAttempts = 0;
  console.log(`[llama-server] health OK tại ${baseUrl()} (pid=${child?.pid ?? '?'})`);
  return true;
}

/** Đếm thất bại giống nhau: quá 3 lần thì dừng hẳn, không restart vô hạn. */
export async function ensureRunning(modelPath) {
  if (unavailable) throw new Error(fatalReason);
  if (ready) return true;
  if (starting) return starting;

  starting = doStart(modelPath)
    .catch((error) => {
      lastError = error;
      const key = String(error?.message ?? error).replace(/\d+/g, '#').slice(0, 200);
      if (key === failureKey) failures += 1;
      else {
        failureKey = key;
        failures = 1;
      }
      if (failures >= MAX_CONSECUTIVE_FAILURES) {
        unavailable = true;
        fatalReason = `AI không khả dụng sau ${MAX_CONSECUTIVE_FAILURES} lần thất bại cùng lỗi: ${error?.message ?? error}`;
        console.error(`[llama-server] ${fatalReason}`);
      }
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
  ready = false;
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  if (!child) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  killNow();
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 3000))]);
  if (child && child.exitCode === null) child.kill('SIGKILL');
  child = null;
}

process.on('exit', killNow);
process.on('SIGINT', killNow);
process.on('SIGTERM', killNow);
