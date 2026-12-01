import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { joinedPosition, probePlayback, slicePlayback, sourcePlaybackPosition } from '../src/components/SongRequest/recordingPlayback.ts';
import { claimRecordingMediaSession, clearRecordingMediaSession, setRecordingMediaPlaybackState } from '../src/components/SongRequest/recordingMediaSession.ts';

const parts = [{ start: 5, end: 20 }, { start: 30, end: 45 }];

test('播放头落在保留段内就继续放', () => {
  assert.deepEqual(probePlayback(parts, 5), { kind: 'ok' });
  assert.deepEqual(probePlayback(parts, 12.4), { kind: 'ok' });
  assert.deepEqual(probePlayback(parts, 31), { kind: 'ok' });
});

test('播放头进了被删掉的段落，跳到下一段开头', () => {
  assert.deepEqual(probePlayback(parts, 20), { kind: 'seek', at: 30 });
  assert.deepEqual(probePlayback(parts, 26.5), { kind: 'seek', at: 30 });
  // 开头被裁掉（clipStart > 0）也一样：先跳到第一段的起点。
  assert.deepEqual(probePlayback(parts, 0), { kind: 'seek', at: 5 });
});

test('越过最后一段就算播完', () => {
  assert.deepEqual(probePlayback(parts, 45), { kind: 'end' });
  assert.deepEqual(probePlayback(parts, 60), { kind: 'end' });
  assert.deepEqual(probePlayback([], 1), { kind: 'end' });
});

test('两个时间轴能互相换算（元素时间是原文件时间，榜上是拼接后的时间）', () => {
  // 原文件第 10 秒 = 保留段的第 5 秒。
  assert.equal(joinedPosition(parts, 10), 5);
  // 拼接后的第 20 秒 = 第二段的第 35 秒。
  assert.deepEqual(slicePlayback(parts, 20), [{ start: 35, end: 45 }]);
});

test('试听媒体时间在删段接缝处跳到下一保留段，结束时定位到末尾', () => {
  assert.deepEqual(sourcePlaybackPosition(parts, 15), { time: 30, part: parts[1] });
  assert.deepEqual(sourcePlaybackPosition(parts, 20), { time: 35, part: parts[1] });
  assert.deepEqual(sourcePlaybackPosition(parts, 31), { time: 45, part: parts[1] });
});

test('录音播放默认走媒体元素（息屏 / 后台才不会被掐断）', () => {
  const panel = readFileSync(new URL('../src/components/SongRequest/SongRecordingPanel.tsx', import.meta.url), 'utf8');

  assert.match(panel, /claimRecordingMediaSession\(mediaOwner/);
  // iOS 只认「手势里 play 过一次」的媒体元素。
  assert.match(panel, /const SILENT_WAV = 'data:audio\/wav;base64,/);
  assert.match(panel, /audio\.dataset\.unlocked = '1'/);
  assert.match(panel, /audio\.setAttribute\('playsinline', 'true'\)/);
  // 只有存过增益的录音才退回 Web Audio（<audio> 抬不动电平）。
  assert.match(panel, /if \(!hasRecordingGain\(recording\.gain\)\) \{\s*try \{\s*if \(await playWithMediaElement\(/);
  // 裁剪段靠 rAF 追帧跳过，后台 rAF 停了还有 timeupdate 兜。
  assert.match(panel, /segmentRafRef\.current = requestAnimationFrame\(pump\)/);
  assert.match(panel, /audio\.ontimeupdate = \(\) => \{ settleIntoKeptPart\(\); \}/);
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
