import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, FolderPlus, Music4, SlidersHorizontal, Trash2 } from 'lucide-react';
import type { Song } from './songCatalog';
import type { SongRecordingsHandle } from './SongRecordingPanel';
import { deleteRecordingBlob, getRecordingBlob, putRecordingBlob } from './songRecordings';
import desk from './mixer/desk.html?raw';

// Only URLs are bundled here. Fetch a song's stems on opening, samples on instrument change.
const assets = import.meta.glob('./mixer/packs.local/*/*', { eager: true, import: 'default', query: '?url' }) as Record<string, string>;
type Track = { id: string; name: string; recording?: string };
type Props = { song: Song; alias: string; sources: ReturnType<SongRecordingsHandle['mixerSources']>; onClose: () => void };
type Mode = 'live' | 'fixed' | 'custom';
type MixerWindow = Window & { startMixer: (configuration: object) => void };
const colors = ['#ef8a72', '#e8b877', '#6bc4ba', '#b4a1e5', '#80b7ed', '#eba0c0', '#9ad6aa'];
const button = 'inline-flex h-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-white/15 bg-white/[.035] px-3 text-sm font-bold transition hover:bg-white/10 disabled:opacity-50';
const active = ' !border-orange-300/40 !bg-orange-300/10 !text-orange-200';
const fromRecording = (source: Props['sources'][number]): Track => ({ id: 'rec:' + source.id, recording: source.id, name: source.name });

function savedTracks(key: string): Track[] | null {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Array.isArray(data) && data.every(t => typeof t?.id === 'string' && typeof t.name === 'string' &&
      (t.recording ? t.id === 'rec:' + t.recording : t.id.startsWith(key + ':file:')))) return data;
  } catch { /* Storage may be unavailable in private browsing. */ }
  return null;
}

export default function SongMixerDialog({ song, alias, sources, onClose }: Props) {
  const folder = './mixer/packs.local/' + song.id + '/';
  const prepared = !!assets[folder + 'live.json'];
  const key = 'jieyou-mixer-v1:' + JSON.stringify([alias.trim().toLowerCase(), song.id]);
  const [mode, setMode] = useState<Mode>(prepared ? 'live' : 'custom');
  const [tracks, setTracks] = useState(() => savedTracks(key));
  const [manage, setManage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const custom = mode === 'custom';
  const available = sources.filter(source => !tracks?.some(t => t.recording === source.id));
  const missing = custom && tracks?.filter(t => t.recording && !sources.some(s => s.id === t.recording));
  const fileCache = useRef(new Map<string, File>());

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { el.close(); document.body.style.overflow = overflow; };
  }, []);

  // Remember the first chosen take even if a newer recording is uploaded later.
  useEffect(() => {
    if (!custom || tracks !== null || !sources.length) return;
    const initial = [fromRecording(sources[0])];
    setTracks(initial);
    try { localStorage.setItem(key, JSON.stringify(initial)); }
    catch { setMessage('本机存储不可用，当前混音仅在本次打开期间保留。'); }
  }, [custom, key, sources, tracks]);

  function changeMode(next: Mode) {
    setManage(false); setFailed(false); setMode(next);
  }

  function update(next: Track[]) {
    setTracks(next); setFailed(false);
    if (!next.length) setManage(false);
    try {
      localStorage.setItem(key, JSON.stringify(next.filter(t => !fileCache.current.has(t.id))));
      return true;
    }
    catch { setMessage('无法保存音轨列表，请检查本机存储空间。'); return false; }
  }

  async function addFiles(files: File[]) {
    if (!files.length || busy) return;
    setBusy(true); setMessage('');
    const added: Track[] = [];
    const errors: string[] = [];
    const decoder = new OfflineAudioContext(2, 1, 48000);
    try {
      for (const file of files) {
        try { await decoder.decodeAudioData(await file.arrayBuffer()); }
        catch { errors.push(file.name + ' 无法解码'); continue; }
        const id = key + ':file:' + crypto.getRandomValues(new Uint32Array(4)).join('-');
        const stored = await putRecordingBlob(id, file).catch(() => false);
        if (!stored) {
          fileCache.current.set(id, file);
          errors.push(file.name + ' 仅本次可用，请检查本机存储空间');
        }
        added.push({ id, name: file.name.replace(/\.[^.]+$/, '') || file.name });
      }
      if (added.length) update([...(tracks ?? []), ...added]);
      if (errors.length) setMessage(errors.join('，'));
    } finally { setBusy(false); }
  }

  function remove(track: Track) {
    if (!window.confirm('从这首歌的混音台移除「' + track.name + '」？原录音和电脑上的文件会保留。')) return;
    if (update((tracks ?? []).filter(t => t.id !== track.id)) && !track.recording) {
      fileCache.current.delete(track.id);
      void deleteRecordingBlob(track.id);
    }
  }

  async function start(frame: HTMLIFrameElement) {
    setFailed(false);
    const win = frame.contentWindow as MixerWindow;
    const current = tracks ?? [];
    const read = async (id: string): Promise<ArrayBuffer> => {
      if (!frame.isConnected) throw new Error('混音台已关闭');
      if (!custom) {
        const url = assets[folder + id];
        if (!url) throw new Error('缺少音频资源');
        const response = await fetch(url);
        if (!response.ok) throw new Error('音频资源读取失败');
        return response.arrayBuffer();
      }
      const track = current.find(t => t.id === id)!;
      const blob = track.recording
        ? await sources.find(s => s.id === track.recording)?.load()
        : fileCache.current.get(id) ?? await getRecordingBlob(id);
      if (!blob) throw new Error('未找到音轨');
      return blob.arrayBuffer();
    };
    try {
      const config = custom ? {
        names: current.map(t => t.name),
        colors: current.map((_, i) => colors[i % colors.length]),
        symbols: current.map(t => t.recording ? 'vocals' : 'keys'),
        files: current.map(t => t.id),
      } : JSON.parse(new TextDecoder().decode(await read(mode + '.json')));
      if (!frame.isConnected) return;
      win.startMixer({
        ...config, title: song.title, custom, read, ids: config.files, storageKey: key + ':' + mode,
        onSwitch: () => changeMode(mode === 'live' ? 'fixed' : 'live'),
        onError: () => { if (frame.isConnected) setFailed(true); }, onClose,
      });
    } catch { if (frame.isConnected) setFailed(true); }
  }

  return (
    <dialog ref={dialog} style={{ margin: 0 }} aria-label={song.title + '混音台'} onCancel={e => { e.preventDefault(); onClose(); }}
      className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none overflow-hidden border-0 bg-[#101112] p-0 text-stone-100 backdrop:bg-black">
      <div className="flex h-full flex-col">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-white/10 bg-[#191a1b] px-3 py-2.5 sm:px-6">
          <button type="button" className={button} onClick={onClose}><ArrowLeft size={16} />返回谱子</button>
          {prepared && <div className="flex gap-1">
            <button type="button" className={button + (!custom ? active : '')} aria-pressed={!custom} onClick={() => changeMode('live')}>专属编曲</button>
            <button type="button" className={button + (custom ? active : '')} aria-pressed={custom} onClick={() => changeMode('custom')}>我的混音</button>
          </div>}
          {custom && <>
            <span className="ml-auto hidden text-xs text-white/45 lg:block">混音保存在本机</span>
            {!!sources.length && <label className={button + ' relative'}>
              <Music4 size={16} />本曲录音<ChevronDown size={14} />
              <select aria-label="添加本曲录音" className="absolute inset-0 w-full cursor-pointer bg-zinc-900 text-white opacity-0" value="" disabled={busy}
                onChange={e => { const source = available.find(s => s.id === e.target.value); if (source) update([...(tracks ?? []), fromRecording(source)]); }}>
                <option value="" disabled>{available.length ? '选择要加入的录音' : '本曲录音已全部加入'}</option>
                {sources.map(source => <option key={source.id} value={source.id} disabled={!available.includes(source)}>{source.name}</option>)}
              </select>
            </label>}
            <input ref={input} type="file" accept="audio/*,.flac,.m4a,.wav,.mp3,.ogg" multiple hidden onChange={e => {
              void addFiles(Array.from(e.target.files ?? [])); e.target.value = '';
            }} />
            <button type="button" disabled={busy} className={button + active} onClick={() => input.current?.click()}>
              <FolderPlus size={16} />{busy ? '正在导入…' : '导入音轨'}
            </button>
            {!!tracks?.length && <button type="button" disabled={busy} className={button} aria-pressed={manage} onClick={() => setManage(!manage)}>
              {manage ? '完成' : '管理'}
            </button>}
          </>}
          {failed && <button type="button" className={button} onClick={() => { setFailed(false); setRevision(v => v + 1); }}>载入失败，重试</button>}
        </div>
        {message && custom && <p role="status" className="px-5 py-2 text-sm text-orange-200">{message}</p>}
        {manage && custom && <div className="max-h-[32dvh] overflow-auto border-b border-white/10 bg-zinc-900 px-4 py-2">
          {tracks?.map((t,i) => <div className="mx-auto flex max-w-2xl items-center gap-3 py-1" key={t.id}>
            <span className="text-xs text-white/50">{i+1}</span>
            <input aria-label={'音轨名称 ' + (i+1)} defaultValue={t.name} maxLength={120} disabled={busy}
              className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 text-sm"
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
              onBlur={e => {
                const name = e.target.value.trim() || t.name; e.target.value = name;
                if (name !== t.name) update(tracks.map(row => row === t ? { ...row, name } : row));
              }} />
            <button type="button" className={button} disabled={busy} onClick={() => remove(t)}><Trash2 size={14} />移除</button>
          </div>)}
        </div>}
        {missing && missing.length > 0 ? <p role="status" className="m-auto max-w-lg px-6 text-center text-sm leading-7 text-orange-100">
          暂未找到「{missing[0].name}」。录音同步后将自动载入。如果已删除，可在「管理」中移除这条音轨。
        </p> : custom && !tracks?.length ? <div className="m-auto max-w-lg px-6 text-center">
          <SlidersHorizontal className="mx-auto mb-5 text-orange-300" size={36} />
          <h2 className="text-2xl font-bold">{song.title} · 混音台</h2>
          <p className="mt-3 text-sm leading-6 text-white/60">选择本曲录音，或一起导入人声、伴奏等音轨。所有音轨从同一起点播放，可单独调节、静音和独奏。</p>
          <button type="button" disabled={busy} className={button + active + ' mt-5'} onClick={() => input.current?.click()}>选择音频文件</button>
        </div> : <iframe key={JSON.stringify([mode, revision, custom && tracks])} title={song.title + '多轨混音台'}
          className="min-h-0 w-full flex-1 border-0" srcDoc={desk} onLoad={e => void start(e.currentTarget)} />}
      </div>
    </dialog>
  );
}

