// services/music.js - yt-dlp-exec + @discordjs/voice phát nhạc, tự out kênh sau 5 phút
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import ytdlp from 'yt-dlp-exec';
import ffmpegStatic from 'ffmpeg-static';
import {
  createAudioPlayer,
  createAudioResource,
  getVoiceConnection,
  joinVoiceChannel,
  AudioPlayerStatus,
  StreamType,
} from '@discordjs/voice';
import { config } from '../utils/config.js';

const guilds = new Map();
let discordClient = null;

function ensureDir() {
  try {
    fs.mkdirSync(config.musicTmpDir, { recursive: true });
  } catch (error) {
    console.warn('[Music] Không tạo được thư mục tạm:', error?.message ?? error);
  }
}

export function initMusic(client) {
  discordClient = client;
  ensureDir();
}

function getState(guildId) {
  let state = guilds.get(guildId);
  if (state) return state;

  const player = createAudioPlayer();
  state = {
    player,
    tracks: [],
    current: null,
    textChannelId: null,
    voiceChannelId: null,
    idleTimer: null,
    processes: [],
  };
  player.on(AudioPlayerStatus.Idle, () => onIdle(guildId));
  player.on('error', (error) => {
    console.error('[Music] Player lỗi:', error?.message ?? error);
  });
  guilds.set(guildId, state);
  return state;
}

function clearIdleTimer(state) {
  if (state.idleTimer) clearTimeout(state.idleTimer);
  state.idleTimer = null;
}

function killProcesses(state) {
  for (const child of state.processes) {
    try {
      child.kill('SIGTERM');
    } catch {
      // tiến trình đã kết thúc
    }
  }
  state.processes = [];
}

function onIdle(guildId) {
  const state = guilds.get(guildId);
  if (!state) return;
  killProcesses(state);
  state.current = null;

  if (state.tracks.length) {
    playNext(guildId);
    return;
  }

  clearIdleTimer(state);
  state.idleTimer = setTimeout(() => {
    const connection = getVoiceConnection(guildId);
    if (connection) connection.destroy();
    guilds.delete(guildId);
  }, config.musicIdleTimeout);
  state.idleTimer.unref();
}

/** Tìm video bằng yt-dlp (URL hoặc truy vấn ytsearch1). */
async function searchTrack(query) {
  const input = String(query ?? '').trim();
  if (!input) throw new Error('Bạn chưa nhập tên bài hoặc link.');
  const target = /^https?:\/\//i.test(input) ? input : `ytsearch1:${input}`;

  const result = await ytdlp(target, {
    dumpSingleJson: true,
    noWarnings: true,
    noCallHome: true,
    flatPlaylist: true,
    skipDownload: true,
  });

  const item = Array.isArray(result)
    ? result[0]
    : (result?.entries?.[0] ?? (result?.title ? result : null));
  if (!item) throw new Error('Không tìm thấy bài hát. Thử tên khác hoặc link YouTube.');

  return {
    title: item.title ?? 'Không rõ',
    url: item.webpage_url ?? item.url,
    duration: item.duration ?? null,
    thumbnail: item.thumbnail ?? null,
    requestedBy: input,
  };
}

/** Tạo AudioResource: yt-dlp pipe -> ffmpeg -> Opus (không ghi file lớn ra disk). */
function createResource(state, track) {
  const downloader = ytdlp.exec(track.url, {
    format: 'bestaudio/best',
    output: '-',
    noWarnings: true,
    noCallHome: true,
    quiet: true,
  });

  const ffmpeg = spawn(ffmpegStatic, [
    '-hide_banner', '-loglevel', 'error',
    '-i', 'pipe:0',
    '-f', 'opus', '-ar', '48000', '-ac', '2', '-b:a', '96k',
    'pipe:1',
  ]);

  state.processes = [downloader, ffmpeg];
  downloader.stdout?.pipe(ffmpeg.stdin);
  downloader.on('error', (error) => console.error('[Music] yt-dlp lỗi:', error?.message ?? error));
  ffmpeg.on('error', (error) => console.error('[Music] ffmpeg lỗi:', error?.message ?? error));

  return createAudioResource(ffmpeg.stdout, {
    inputType: StreamType.OggOpus,
    metadata: { title: track.title },
  });
}

function playNext(guildId) {
  const state = guilds.get(guildId);
  const connection = getVoiceConnection(guildId);
  const track = state?.tracks.shift();
  if (!state || !connection || !track) return;

  clearIdleTimer(state);
  killProcesses(state);
  state.current = track;
  try {
    const resource = createResource(state, track);
    state.player.play(resource);
  } catch (error) {
    console.error('[Music] Không phát được bài:', error?.message ?? error);
    onIdle(guildId);
  }
}

export async function play(interaction) {
  const voice = interaction.member?.voice?.channel;
  if (!voice) throw new Error('Bạn cần vào kênh thoại trước khi dùng /setmusic.');

  const query = interaction.options.getString('query', true);
  const track = await searchTrack(query);

  const guildId = interaction.guildId;
  const state = getState(guildId);
  if (state.tracks.length >= config.musicQueueLimit) {
    throw new Error(`Hàng đợi đã đầy (${config.musicQueueLimit} bài).`);
  }

  clearIdleTimer(state);
  state.textChannelId = interaction.channelId;
  state.voiceChannelId = voice.id;

  let connection = getVoiceConnection(guildId);
  if (!connection || connection.joinConfig.channelId !== voice.id) {
    connection = joinVoiceChannel({
      channelId: voice.id,
      guildId,
      adapterCreator: voice.guild.voiceAdapterCreator,
      selfDeaf: false,
      selfMute: false,
    });
  }
  connection.subscribe(state.player);

  if (state.current || state.player.status === AudioPlayerStatus.Playing) {
    state.tracks.push(track);
    return { queued: true, track };
  }

  state.tracks.push(track);
  playNext(guildId);
  return { queued: false, track };
}

function requireState(guildId) {
  const state = guilds.get(guildId);
  if (!state || !getVoiceConnection(guildId)) throw new Error('BND không ở trong kênh thoại nào.');
  return state;
}

export function pause(guildId) {
  const state = requireState(guildId);
  if (state.player.status !== AudioPlayerStatus.Playing) throw new Error('Không có bài nào đang phát.');
  state.player.pause();
  clearIdleTimer(state);
}

export function resume(guildId) {
  const state = requireState(guildId);
  if (state.player.status !== AudioPlayerStatus.Paused) throw new Error('Nhạc không ở trạng thái tạm dừng.');
  state.player.unpause();
  clearIdleTimer(state);
}

export function skip(guildId) {
  const state = requireState(guildId);
  if (!state.current && !state.tracks.length) throw new Error('Không có bài nào để bỏ qua.');
  state.player.stop();
  return state.current;
}

export function stop(guildId) {
  const state = requireState(guildId);
  state.tracks = [];
  state.player.stop();
  killProcesses(state);
  state.current = null;
}

export function leave(guildId) {
  const connection = getVoiceConnection(guildId);
  const state = guilds.get(guildId);
  if (!connection) throw new Error('BND không ở trong kênh thoại nào.');
  if (state) {
    state.tracks = [];
    clearIdleTimer(state);
    killProcesses(state);
    state.player.stop();
  }
  connection.destroy();
  guilds.delete(guildId);
}

export function getQueue(guildId) {
  const state = guilds.get(guildId);
  return { current: state?.current ?? null, tracks: state?.tracks ?? [] };
}

/** Gửi thông báo "hết nhạc rồi, rời kênh" nếu có thể. */
export function notifyIdle(guildId, message) {
  const state = guilds.get(guildId);
  if (state) state.lastMessage = message;
  return !!discordClient;
}

export function shutdown() {
  for (const [guildId, state] of guilds) {
    clearIdleTimer(state);
    killProcesses(state);
    state.player.stop();
    getVoiceConnection(guildId)?.destroy();
  }
  guilds.clear();
}
