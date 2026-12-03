import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createRecordingAudio, joinedPosition, releaseRecordingAudio, sourcePlaybackPosition } from '../src/components/SongRequest/recordingPlayback.ts';
import { encodeAudioClipToWav } from '../src/components/SongRequest/audioClipping.ts';
import { resolveKeptSegments } from '../src/components/SongRequest/songRecordings.ts';
import { claimRecordingMediaSession, clearRecordingMediaSession, setRecordingMediaPlaybackState } from '../src/components/SongRequest/recordingMediaSession.ts';

const parts = [{ start: 5, end: 20 }, { start: 30, end: 45 }];

test('播放元素挂在页面上，释放时停止加载并移除', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const attached = new Set<object>();
  const audio = {
    preload: '', src: 'blob:fixture',
    setAttribute: t.mock.fn(),
    removeAttribute: t.mock.fn((name: string) => { if (name === 'src') audio.src = ''; }),
    load: t.mock.fn(() => assert.equal(audio.src, '')),
    remove: () => attached.delete(audio),
  };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: (tag: string) => { assert.equal(tag, 'audio'); return audio; },
    body: { append: (element: object) => attached.add(element) },
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  const player = createRecordingAudio();
  assert.equal(player, audio);
  assert.ok(attached.has(player));
  assert.equal(player.preload, 'auto');
  releaseRecordingAudio(player);
  assert.equal(audio.load.mock.callCount(), 1);
  assert.equal(attached.size, 0);
});

test('后台可顺序播放已经应用裁剪和增益的 WAV', async () => {
  const samples = new Float32Array([
    ...Array(4).fill(1), ...Array(4).fill(0.125), ...Array(4).fill(1), ...Array(4).fill(0.375), ...Array(4).fill(1),
  ]);
  const buffer = { sampleRate: 4, numberOfChannels: 1, length: samples.length, getChannelData: () => samples } as AudioBuffer;
  const kept = resolveKeptSegments(1, 4, [{ start: 2, end: 3 }]);
  const doubleVolumeDb = 20 * Math.log10(2);
  const blob = encodeAudioClipToWav(buffer, kept, { overallDb: doubleVolumeDb, ranges: [{ start: 3, end: 4, db: -doubleVolumeDb }] });
  assert.equal(blob.type, 'audio/wav');
  const wav = new DataView(await blob.arrayBuffer());
  assert.equal(wav.getUint32(40, true), 16);
  assert.deepEqual(Array.from({ length: 8 }, (_, index) => wav.getInt16(44 + index * 2, true)),
    [8191, 8191, 8191, 8191, 12287, 12287, 12287, 12287]);
});

test('两个时间轴能互相换算（元素时间是原文件时间，榜上是拼接后的时间）', () => {
  // 原文件第 10 秒 = 保留段的第 5 秒。
  assert.equal(joinedPosition(parts, 10), 5);
  assert.equal(sourcePlaybackPosition(parts, 20).time, 35);
});

test('试听媒体时间在删段接缝处跳到下一保留段，结束时定位到末尾', () => {
  assert.deepEqual(sourcePlaybackPosition(parts, 15), { time: 30, part: parts[1] });
  assert.deepEqual(sourcePlaybackPosition(parts, 20), { time: 35, part: parts[1] });
  assert.deepEqual(sourcePlaybackPosition(parts, 31), { time: 45, part: parts[1] });
});

test('只允许当前录音播放器更新锁屏状态，上一播放器卸载也不会清除新会话', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const handlers = new Map<string, (() => void) | null>();
  const session = { playbackState: 'none', metadata: null, setActionHandler: (action: string, handler: (() => void) | null) => {
    handlers.set(action, handler);
  } };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaSession: session } });
  const player = {};
  const preview = {};
  t.after(() => {
    clearRecordingMediaSession(preview);
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else Reflect.deleteProperty(globalThis, 'navigator');
  });
  const oldPause = t.mock.fn();
  const newPause = t.mock.fn();
  claimRecordingMediaSession(player, { title: '录音' }, { play: () => {}, pause: oldPause, stop: () => {} });
  claimRecordingMediaSession(preview, { title: '试听' }, { play: () => {}, pause: newPause, stop: () => {} });
  clearRecordingMediaSession(player);
  setRecordingMediaPlaybackState(player, false);
  assert.equal(session.playbackState, 'playing');
  handlers.get('pause')?.();
  assert.equal(newPause.mock.callCount(), 1);
  assert.equal(oldPause.mock.callCount(), 0);
  setRecordingMediaPlaybackState(preview, false);
  assert.equal(session.playbackState, 'paused');
  clearRecordingMediaSession(preview);
  assert.equal(session.playbackState, 'none');
  assert.equal(handlers.get('pause'), null);
});

test('录音在播时切到练习 / 路演不会卸载播放器，还能就地停掉', () => {
  const panel = readFileSync(new URL('../src/components/SongRequest/SongDetailPanel.tsx', import.meta.url), 'utf8');

  // 谱子面板常驻挂载、只隐藏。
  assert.match(panel, /<section data-song-score-panel aria-hidden=\{activeJournal !== 'score'\}/);
  assert.doesNotMatch(panel, /\{activeJournal === 'score' && \(\s*<section data-song-score-panel/);
  // 其他维度顶部给一个「正在播放录音 · 停止」。
  assert.match(panel, /activeJournal !== 'score' && isRecordingPlaying/);
  assert.match(panel, /recordingsRef\.current\?\.stopPlayback\(\)/);
  assert.match(panel, /正在播放录音/);
});
