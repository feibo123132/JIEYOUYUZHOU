import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, Cloud, Edit3, Save } from 'lucide-react';
import {
  groupPracticeRecordsByCalendar,
  getMatchQuality,
  isValidSongRecord,
  localDateKey,
  PRACTICE_INDEX_ORDER,
  sortSongRecords,
  type PracticeRecord,
  type SongRecord,
  type UpdateSongRecords,
} from './songRecords';
import { mapSongRecordSyncError, saveSongRecord, type Credentials } from './songRequestCloud';

interface DailyPracticePanelProps {
  records: SongRecord[];
  credentials: Credentials;
  syncStatus?: string;
  onRecordsChange: UpdateSongRecords;
}

interface PracticeDraft {
  id: string;
  title: string;
  date: string;
  time: string;
  scores: Record<(typeof PRACTICE_INDEX_ORDER)[number][0], string>;
  feelings: string;
  reflection: string;
}

const monthLabel = (key: string) => {
  const [year, month] = key.split('-');
  return `${year}年${Number(month)}月`;
};

const dayLabel = (key: string) => {
  const date = new Date(`${key}T12:00:00`);
  return `${Number(key.slice(5, 7))}月${Number(key.slice(8, 10))}日 · 周${'日一二三四五六'[date.getDay()]}`;
};

const localTime = (date: Date) => date.toTimeString().slice(0, 5);

const editField = 'mt-1 block w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-orange-200/70 [color-scheme:dark]';

export default function DailyPracticePanel({ records, credentials, syncStatus, onRecordsChange }: DailyPracticePanelProps) {
  const today = localDateKey(new Date());
  const groupedRecords = useMemo(() => groupPracticeRecordsByCalendar(records), [records]);
  const [draft, setDraft] = useState<PracticeDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const editing = draft !== null;

  useEffect(() => {
    if (!editing) return;
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, [editing]);

  const editRecord = (record: PracticeRecord) => {
    const occurredAt = new Date(record.occurredAt);
    setMessage('');
    setDraft({
      id: record.id, title: record.songTitle, date: localDateKey(occurredAt), time: localTime(occurredAt),
      scores: Object.fromEntries(PRACTICE_INDEX_ORDER.map(([field]) => [field, String(record[field] ?? '')])) as PracticeDraft['scores'],
      feelings: record.feelings, reflection: record.problems,
    });
  };

  const saveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || busy) return;
    const record = records.find(item => item.id === draft.id);
    if (!record || record.kind !== 'practice') {
      setMessage('找不到这条练习记录，请刷新后重试。');
      return;
    }
    const changedAt = new Date(`${draft.date}T${draft.time}:00`);
    if (!Number.isFinite(changedAt.getTime())) {
      setMessage('请选择有效的练习日期和时间。');
      return;
    }
    const original = new Date(record.occurredAt);
    const next: PracticeRecord = {
      ...record,
      occurredAt: draft.date === localDateKey(original) && draft.time === localTime(original)
        ? record.occurredAt : changedAt.toISOString(),
      feelings: draft.feelings.trim(),
      problems: draft.reflection.trim(),
      updatedAt: new Date().toISOString(),
    };
    for (const [field] of PRACTICE_INDEX_ORDER) {
      const value = draft.scores[field];
      next[field] = value === '' ? undefined : Number(value);
    }
    if (!isValidSongRecord(next)) {
      setMessage('指数可留空。填写时请输入 70–100 的整数，普通练习记录至少需保留一项内容。');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const saved = await saveSongRecord(credentials, next);
      onRecordsChange(current => sortSongRecords([...current.filter(item => item.id !== saved.id), saved]));
      setDraft(null);
    } catch (error) {
      setMessage(mapSongRecordSyncError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="daily-practice-panel">
      <div className="archive-section-heading">
        <div>
          <span className="eyebrow">DAILY PRACTICE</span>
          <h2>日常练习</h2>
        </div>
        <span className="practice-sync-status"><Cloud size={13} />{syncStatus || '已同步'}</span>
      </div>

      <aside className="practice-history practice-history-scroll" tabIndex={0} aria-label="练习日历">
        <div className="practice-card-title">
          <span className="practice-card-icon"><Cloud size={18} /></span>
          <div><h3>练习日历</h3><p>按月、周、日折叠。</p></div>
        </div>
        {!groupedRecords.length && <div className="practice-empty">添加的练习会显示在这里。</div>}
        {groupedRecords.map((month) => {
          const monthRecords = month.weeks.flatMap((week) => week.days.flatMap((day) => day.records));
          return (
            <details className="practice-month" key={month.key} open={month.key === today.slice(0, 7)}>
              <summary><span>{monthLabel(month.key)}</span><small>{month.weeks.flatMap((week) => week.days).length} 天 · {monthRecords.length} 首</small><ChevronDown size={15} /></summary>
              <div className="practice-month-content">
                {month.weeks.map((week) => {
                  const weekDays = week.days;
                  const weekRecords = weekDays.flatMap((day) => day.records);
                  const containsToday = weekDays.some((day) => day.key === today);
                  const visibleWeekRange = `${weekDays.at(-1)?.key.slice(5).replace('-', '/')}–${weekDays[0]?.key.slice(5).replace('-', '/')}`;
                  const visibleWeekLabel = containsToday ? '本周' : visibleWeekRange;
                  return (
                    <details className="practice-week" key={week.key} open={containsToday}>
                      <summary><span>{visibleWeekLabel}</span><small>{weekRecords.length} 首</small><ChevronDown size={14} /></summary>
                      <div className="practice-week-content">
                        {weekDays.map((day) => (
                          <details className="practice-day" key={day.key} open={day.key === today}>
                            <summary>
                              <span>{dayLabel(day.key)}</span>
                              <small>{day.count} 首{day.averageScore === null ? '' : ` · 最高 ${day.averageScore}`}</small>
                              <ChevronDown size={14} />
                            </summary>
                            <div className="practice-day-records">
                              {day.records.map((record) => {
                                const scores = PRACTICE_INDEX_ORDER.flatMap(([field, label]) => {
                                  const score = record[field];
                                  return score === undefined ? [] : [{ label, score }];
                                });
                                const scoreSummary = scores.length ? scores.map(({ label, score }) => `${label} ${score}`).join('，') : '未评分';
                                return (
                                  <button type="button" key={record.id} onClick={() => editRecord(record)} aria-label={`编辑《${record.songTitle}》的练习记录，${scoreSummary}`}>
                                    <span className="practice-day-song"><strong>{record.songTitle}</strong><small>{record.songArtist}</small></span>
                                    <span className="practice-day-scores">
                                      {scores.length ? scores.map(({ label, score }) => (
                                        <span key={label} className="practice-day-score">
                                          {label}<b className={`practice-quality ${getMatchQuality(score)?.tone ?? 'white'}`}>{score}</b>
                                        </span>
                                      )) : <span className="practice-day-unrated">未评分</span>}
                                    </span>
                                    <Edit3 size={14} className="practice-day-edit" aria-hidden="true" />
                                  </button>
                                );
                              })}
                            </div>
                          </details>
                        ))}
                      </div>
                    </details>
                  );
                })}
              </div>
            </details>
          );
        })}
      </aside>

      {draft && (
        <dialog ref={dialogRef} aria-labelledby="practice-edit-title"
          onCancel={event => { event.preventDefault(); if (!busy) setDraft(null); }}
          className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-3xl border border-orange-200/20 bg-[#120b08] p-6 text-white shadow-2xl backdrop:bg-black/70">
          <h3 id="practice-edit-title" className="text-lg font-black">编辑《{draft.title}》的练习记录</h3>
          <form className="mt-4 space-y-4" onSubmit={saveEdit}>
            <fieldset disabled={busy} className="space-y-3 text-xs font-bold text-white/65">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label>练习日期<input required type="date" className={editField} value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} /></label>
                <label>练习时间<input required type="time" className={editField} value={draft.time} onChange={event => setDraft({ ...draft, time: event.target.value })} /></label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {PRACTICE_INDEX_ORDER.map(([field, label]) => (
                  <label key={field} className="min-w-0">
                    {label}
                    <input type="number" min={70} max={100} step={1} inputMode="numeric" placeholder="未评分"
                      className={editField} value={draft.scores[field]}
                      onChange={event => setDraft({ ...draft, scores: { ...draft.scores, [field]: event.target.value } })} />
                  </label>
                ))}
              </div>
              <label className="block">练习感受<textarea rows={2} maxLength={2000} className={editField} value={draft.feelings} onChange={event => setDraft({ ...draft, feelings: event.target.value })} /></label>
              <label className="block">弹唱感想<textarea rows={2} maxLength={2000} className={editField} value={draft.reflection} onChange={event => setDraft({ ...draft, reflection: event.target.value })} /></label>
            </fieldset>
            {message && <p role="alert" className="text-xs text-orange-200">{message}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setDraft(null)} className="rounded-full border border-white/15 px-4 py-2 text-sm text-white/70 disabled:opacity-50">取消</button>
              <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-full bg-orange-300 px-4 py-2 text-sm font-black text-black disabled:opacity-50"><Save size={16} />{busy ? '保存中' : '保存'}</button>
            </div>
          </form>
        </dialog>
      )}
    </section>
  );
}
