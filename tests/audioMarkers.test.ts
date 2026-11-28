import assert from 'node:assert/strict';
import test from 'node:test';
import {
  audioMarkerColor, audioMarkerEnd, getAudioMarkerTopic, getFalsettoQuality, getHighlightQuality, getMarkerFalsettoScore, isAudioMarkerSpan, loadLegacyAudioMarkers, parseAudioMarkers, setRecordingOpeningMarker, snapAudioMarkerTime,
} from '../src/components/SongRequest/audioMarkers.ts';

test('片段假音指数的六档边界和标记颜色', () => {
  const grades = [
    [0, 39, '拉完了', '#ef4444'], [40, 59, '糟糕', '#fca5a5'], [60, 69, '尚可', '#6ee7b7'],
    [70, 79, '人上人', '#7dd3fc'], [80, 89, '顶级', '#c4b5fd'], [90, 100, '夯爆了', '#fdba74'],
  ] as const;
  for (const [min, max, label, color] of grades) {
    for (const score of [min, max]) {
      const quality = getFalsettoQuality(score);
      assert.equal(quality?.label, label);
      assert.equal(quality?.color, color);
      const [marker] = parseAudioMarkers(JSON.stringify([{ time: 1, end: 2, color: '#fcd34d', falsettoScore100: score }]), 4);
      assert.equal(getMarkerFalsettoScore(marker), score);
      assert.equal(audioMarkerColor(marker), color);
    }
  }
  for (const invalid of [-1, 101, 39.5, '40', null]) assert.equal(getFalsettoQuality(invalid), undefined);
});

test('旧版假音评分按比例读取，百分制零分和清除评分优先于旧值', () => {
  const [point, cleared, invalid, legacy, zero] = parseAudioMarkers(JSON.stringify([
    { time: 0, falsettoScore100: 10 }, { time: 1, end: 2, falsettoScore: 7, falsettoScore100: null, color: '#fcd34d' },
    { time: 3, end: 4, falsettoScore100: 10.5 }, { time: 4, end: 5, falsettoScore: 7 },
    { time: 5, end: 6, falsettoScore: 7, falsettoScore100: 0 },
  ]), 7);
  assert.equal(getMarkerFalsettoScore(point), undefined);
  assert.equal(getMarkerFalsettoScore(cleared), null);
  assert.equal(audioMarkerColor(cleared), '#fcd34d');
  assert.equal(getMarkerFalsettoScore(invalid), undefined);
  assert.equal(getMarkerFalsettoScore(legacy), 70);
  assert.equal(getMarkerFalsettoScore(zero), 0);
  assert.equal(zero.falsettoScore, undefined);
  assert.equal(getMarkerFalsettoScore(parseAudioMarkers(JSON.stringify([zero]), 7)[0]), 0);
});

test('reads legacy timestamp markers and round-trips a marker note and color', () => {
  const markers = parseAudioMarkers('[21, 7, 7]', 30);
  assert.deepEqual(markers.map(marker => [marker.time, marker.note]), [[7, ''], [21, '']]);

  const edited = [{ ...markers[0], topic: '副歌入口', note: '这句进得太急了\n下次多留半拍', color: '#fda4af' }, markers[1]];
  assert.deepEqual(parseAudioMarkers(JSON.stringify(edited), 30), edited);
});

test('好戏在后头选用黄色，重载后只保留一个默认定位点，并可取消', () => {
  const markers = parseAudioMarkers('[0, 7, {"time":9,"end":10}]', 30);
  const enabled = setRecordingOpeningMarker(markers, 0, true);
  assert.equal(enabled[0].openHere, true);
  assert.equal(audioMarkerColor(enabled[0]), '#fcd34d');
  assert.deepEqual(setRecordingOpeningMarker(enabled, 9, true), enabled);

  const moved = setRecordingOpeningMarker(enabled, 7, true);
  const reloaded = parseAudioMarkers(JSON.stringify(moved), 30);
  assert.deepEqual(reloaded, moved);
  assert.deepEqual(reloaded.filter(marker => marker.openHere).map(marker => marker.time), [7]);
  assert.equal(reloaded[0].openHere, false);
  const disabled = setRecordingOpeningMarker(reloaded, 7, false);
  assert.equal(parseAudioMarkers(JSON.stringify(disabled), 30).some(marker => marker.openHere), false);
});

test('空白主题跟随假音品质，手填或清空的主题在重载后保留', () => {
  const [marker] = parseAudioMarkers('[{"time":1,"end":2,"topic":"","falsettoScore":7}]', 4);
  assert.equal(getAudioMarkerTopic(marker), '人上人');
  assert.equal(getAudioMarkerTopic({ ...marker, falsettoScore100: 90 }), '夯爆了');
  assert.equal(getAudioMarkerTopic({ ...marker, falsettoScore100: null }), '');
  const saved = [{ ...marker, topic: null, falsettoScore100: 93 }, { ...marker, time: 2, end: 3, topic: '副歌' }];
  assert.deepEqual(parseAudioMarkers(JSON.stringify(saved), 4).map(getAudioMarkerTopic), ['', '副歌']);
});

test('佳片指数四档分数、颜色与自动主题，支持独立保存和清除', () => {
  const marker = { time: 1, end: 2, note: '', color: '#fcd34d' };
  const grades = [
    [80, 84, '优秀', '#6ee7b7'], [85, 89, '良好', '#7dd3fc'], [90, 95, '稀有', '#c4b5fd'], [96, 100, '传奇', '#fdba74'],
  ] as const;
  for (const [min, max, label, color] of grades) {
    for (const score of [min, max]) {
      const [parsed] = parseAudioMarkers(JSON.stringify([{ ...marker, highlightScore: score }]), 4);
      assert.equal(parsed.highlightScore, score);
      assert.equal(audioMarkerColor(parsed), color);
      assert.equal(getAudioMarkerTopic(parsed), label);
    }
  }
  for (const invalid of [79, 101, 84.5, '90']) assert.equal(getHighlightQuality(invalid), undefined);
  const [both, cleared, point] = parseAudioMarkers(JSON.stringify([
    { ...marker, highlightScore: 96, falsettoScore100: 85 },
    { ...marker, time: 2, end: 3, highlightScore: null },
    { ...marker, time: 3, end: undefined, highlightScore: 90 },
  ]), 4);
  assert.equal(getAudioMarkerTopic(both), '顶级');
  assert.equal(both.highlightScore, 96);
  assert.equal(cleared.highlightScore, null);
  assert.equal(point.highlightScore, undefined);
});

test('snaps to the nearest marker within eight screen pixels and preserves its exact source time', () => {
  const targets = [
    { time: 16.9927, displayTime: 12.9927 },
    { time: 17.1, displayTime: 13.1 },
  ];
  assert.equal(snapAudioMarkerTime(16.95, 12.95, targets, 0.01), 16.9927);
  assert.equal(snapAudioMarkerTime(17.08, 13.08, targets, 0.01), 17.1);
  assert.equal(snapAudioMarkerTime(16.8, 12.8, targets, 0.01), 16.8);
  // Zooming in narrows the source-time tolerance while keeping the same pixel radius.
  assert.equal(snapAudioMarkerTime(16.95, 12.95, targets, 0.001), 16.95);
  assert.equal(snapAudioMarkerTime(1, 1, [{ time: 0, displayTime: 0 }], 0.2), 0);
});

test('skips invalid times and preserves notes when a saved color is unavailable', () => {
  assert.deepEqual(parseAudioMarkers('broken storage', 30), []);
  const markers = parseAudioMarkers(JSON.stringify([
    31, -1, null, { time: 12, note: '保留这句', color: 'unknown' },
  ]), 30);
  assert.equal(markers.length, 1);
  assert.equal(markers[0].time, 12);
  assert.equal(markers[0].note, '保留这句');
  assert.equal(markers[0].color, parseAudioMarkers('[12]', 30)[0].color);
});

test('loads the old browser markers for the same account and recording', () => {
  const markers = [{ time: 23.456, note: '✅ 原调', color: '#fcd34d' }];
  const storage = {
    getItem: (key: string) => key === 'jieyou-recording-markers-v1:owner%40example.com:rec-1'
      ? JSON.stringify(markers)
      : null,
  };
  assert.deepEqual(loadLegacyAudioMarkers(storage, ' Owner@Example.com ', 'rec-1', 30), markers);
  assert.deepEqual(loadLegacyAudioMarkers(storage, 'other@example.com', 'rec-1', 30), []);
  assert.deepEqual(loadLegacyAudioMarkers(storage, 'owner@example.com', 'rec-2', 30), []);
});

test('keeps the end of a segment comment and round-trips it', () => {
  const span = { time: 12, end: 18.5, topic: '副歌', note: '这段气不够', color: '#6ee7b7' };
  const markers = parseAudioMarkers(JSON.stringify([span]), 30);
  assert.deepEqual(markers, [span]);
  // 点标记不带 end，和旧数据完全一样。
  assert.deepEqual(parseAudioMarkers(JSON.stringify([{ time: 3, note: '', color: '#7dd3fc' }]), 30),
    [{ time: 3, note: '', color: '#7dd3fc' }]);
});

test('degrades a broken segment to a point marker instead of dropping the comment', () => {
  const base = { note: '这句太赶', color: '#fcd34d' };
  // 终点在起点之前 / 太短 / 超出时长：都退化成点标记，评论内容保留。
  for (const end of [9, 12.01, 31]) {
    const [marker] = parseAudioMarkers(JSON.stringify([{ time: 12, end, ...base }]), 30);
    assert.equal(marker.time, 12);
    assert.equal(marker.end, undefined);
    assert.equal(marker.note, '这句太赶');
  }
  const [span] = parseAudioMarkers(JSON.stringify([{ time: 12, end: 20, ...base }]), 30);
  assert.equal(span.end, 20);
  assert.equal(audioMarkerEnd(span), 20);
  assert.equal(isAudioMarkerSpan(span), true);
  assert.equal(isAudioMarkerSpan({ time: 12 }), false);
  assert.equal(audioMarkerEnd({ time: 12 }), 12);
});
