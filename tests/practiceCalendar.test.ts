import assert from 'node:assert/strict';
import test from 'node:test';
import { watchPracticeStay } from '../src/components/SongRequest/practiceStay.ts';
import {
  findPracticeOnDay, groupPracticeRecordsByCalendar, isValidSongRecord, parseSongRecords, primaryPracticeIndex,
  type PracticeRecord,
} from '../src/components/SongRequest/songRecords.ts';

class MockPage extends EventTarget {
  visibilityState = 'visible';
  setVisibility(state: string) {
    this.visibilityState = state;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

test('同一首歌前台满两分钟才自动记录，锁屏时间不会计入', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const page = new MockPage();
  const add = t.mock.fn();
  const cleanup = watchPracticeStay(page as unknown as Document, add);
  t.after(cleanup);

  t.mock.timers.tick(75_000);
  page.setVisibility('hidden');
  t.mock.timers.tick(240_000);
  assert.equal(add.mock.callCount(), 0);

  page.setVisibility('visible');
  t.mock.timers.tick(44_999);
  assert.equal(add.mock.callCount(), 0);
  t.mock.timers.tick(1);
  assert.equal(add.mock.callCount(), 1);

  page.setVisibility('hidden');
  page.setVisibility('visible');
  t.mock.timers.tick(120_000);
  assert.equal(add.mock.callCount(), 1);
});

test('关闭练习模式或离开歌曲时取消计时，下一首重新计时', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const page = new MockPage() as unknown as Document;
  const previous = t.mock.fn();
  const next = t.mock.fn();
  const leave = watchPracticeStay(page, previous);
  t.mock.timers.tick(119_000);
  leave();
  const cleanup = watchPracticeStay(page, next);
  t.after(cleanup);
  t.mock.timers.tick(119_999);
  assert.equal(previous.mock.callCount(), 0);
  assert.equal(next.mock.callCount(), 0);
  t.mock.timers.tick(1);
  assert.equal(next.mock.callCount(), 1);
});

test('空白的日历记录可以同步，分数留空，同天有详细记录时日历只列详细记录', () => {
  const now = new Date(2026, 11, 2, 20);
  const automatic: PracticeRecord = {
    id: 'auto-entry', kind: 'practice', songId: 'qing-tian', songTitle: '晴天', songArtist: '周杰伦',
    calendarSource: 'automatic', occurredAt: now.toISOString(), updatedAt: now.toISOString(),
    feelings: '', problems: '', improvements: '', needsMorePractice: false, needsImprovement: false,
  };
  assert.ok(isValidSongRecord(automatic));
  assert.equal(isValidSongRecord({ ...automatic, calendarSource: undefined }), false);
  const parsed = parseSongRecords([automatic]);
  assert.equal(findPracticeOnDay(parsed, 'qing-tian', now)?.calendarSource, 'automatic');
  assert.equal(findPracticeOnDay(parsed, 'qing-tian', new Date(2026, 11, 3, 0)), undefined);
  assert.equal(primaryPracticeIndex(automatic), null);
  assert.equal(groupPracticeRecordsByCalendar(parsed)[0]?.weeks[0]?.days[0]?.records[0]?.matchScore, undefined);
  const detailed = { ...automatic, id: 'detailed-entry', calendarSource: undefined, matchScore: 90 };
  const [day] = groupPracticeRecordsByCalendar([automatic, detailed])[0].weeks[0].days;
  assert.deepEqual(day.records.map(record => record.id), ['detailed-entry']);
});
