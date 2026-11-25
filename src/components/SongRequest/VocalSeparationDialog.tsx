import { useEffect, useRef, useState } from 'react';
import { Download, Headphones, Mic2, Plus, Upload, X } from 'lucide-react';
import { formatFileSize } from './audioClipping';
import type { VocalWorkerReply, VocalWorkerRequest } from './vocalSeparation.worker';

export type VocalRecordingSource = { name: string; load: () => Promise<Blob> };
type Entry = { id: number; name: string; file?: Blob; recording?: VocalRecordingSource; vocalUrl?: string; error?: string };
type ActiveFile = { id: number; label: string; percent?: number };
type Preview = { id: number; url: string; stem: 'original' | 'vocal' };
type Result = Exclude<VocalWorkerReply, { type: 'progress' }>;

function separateFile(
  worker: Worker,
  request: VocalWorkerRequest,
  signal: AbortSignal,
  onProgress: (progress: Extract<VocalWorkerReply, { type: 'progress' }>['progress']) => void,
): Promise<Result> {
  const abort = new Promise<never>((_, reject) => {
    signal.onabort = () => reject(signal.reason);
  });
  const result = new Promise<Result>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<VocalWorkerReply>) => {
      if (data.type === 'progress') onProgress(data.progress);
      else resolve(data);
    };
    worker.onerror = reject;
    worker.onmessageerror = reject;
    worker.postMessage(request, request.channels.map(channel => channel.buffer));
  });
  return Promise.race([result, abort]).finally(() => {
    signal.onabort = null;
    worker.onmessage = worker.onerror = worker.onmessageerror = null;
  });
}

export default function VocalSeparationDialog({ recording, onClose }: { recording?: VocalRecordingSource; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const batchRef = useRef<AbortController | null>(null);
  const resultUrls = useRef(new Set<string>());
  const originalUrl = useRef<string>();
  const [entries, setEntries] = useState<Entry[]>(() => recording ? [{ id: 0, name: recording.name, recording }] : []);
  const [active, setActive] = useState<ActiveFile | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [notice, setNotice] = useState('');
  const [batchError, setBatchError] = useState('');
  const [dragging, setDragging] = useState(false);
  const busy = active !== null;
  const ready = entries.filter(entry => entry.vocalUrl).length;

  useEffect(() => {
    const dialog = dialogRef.current;
    const urls = resultUrls.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      batchRef.current?.abort();
      urls.forEach(url => URL.revokeObjectURL(url));
      if (originalUrl.current) URL.revokeObjectURL(originalUrl.current);
    };
  }, []);

  function addFiles(files: FileList | null) {
    if (!files || batchRef.current) return;
    const mp3s = Array.from(files).filter(file => /\.mp3$/i.test(file.name) && file.size > 0);
    const additions = mp3s.map(file => ({ id: ++nextId.current, name: file.name, file }));
    setEntries(current => [...current, ...additions]);
    setNotice(mp3s.length < files.length ? '已跳过空文件或非 MP3 文件。' : '');
    if (additions.length) setBatchError('');
  }

  function clearPreview() {
    if (originalUrl.current) URL.revokeObjectURL(originalUrl.current);
    originalUrl.current = undefined;
    setPreview(null);
  }

  function play(entry: Entry, stem: Preview['stem']) {
    clearPreview();
    if (stem === 'original' && entry.file) originalUrl.current = URL.createObjectURL(entry.file);
    const url = stem === 'original' ? originalUrl.current : entry.vocalUrl;
    if (url) setPreview({ id: entry.id, url, stem });
  }

  function remove(entry: Entry) {
    if (preview?.id === entry.id) clearPreview();
    if (entry.vocalUrl) {
      URL.revokeObjectURL(entry.vocalUrl);
      resultUrls.current.delete(entry.vocalUrl);
    }
    setEntries(current => current.filter(item => item.id !== entry.id));
  }

  function updateEntry(id: number, result: Pick<Entry, 'file' | 'vocalUrl' | 'error'>) {
    setEntries(current => current.map(item => item.id === id ? { ...item, ...result } : item));
  }

  async function startBatch() {
    const pending = entries.filter(entry => !entry.vocalUrl);
    if (batchRef.current || !pending.length) return;

    const controller = new AbortController();
    const { signal } = controller;
    batchRef.current = controller;
    let worker: Worker | undefined;
    setBatchError('');
    setNotice('');
    setActive({ id: pending[0].id, label: '正在读取音频' });

    try {
      const decoder = new OfflineAudioContext(2, 1, 44_100);
      const localModelUrl = new URL(`${import.meta.env.BASE_URL}models/Kim_Vocal_2.onnx`, document.baseURI).href;
      let modelPending = true;
      for (const entry of pending) {
        signal.throwIfAborted();
        updateEntry(entry.id, { error: undefined });
        setActive({ id: entry.id, label: entry.recording && !entry.file ? '正在准备裁剪后录音' : '正在读取音频' });
        let file = entry.file;
        if (!file && entry.recording) {
          try {
            file = await entry.recording.load();
          } catch (error) {
            signal.throwIfAborted();
            updateEntry(entry.id, { error: error instanceof Error ? error.message : '无法读取这段录音' });
            continue;
          }
          signal.throwIfAborted();
          updateEntry(entry.id, { file });
        }
        let buffer: AudioBuffer;
        try {
          buffer = await decoder.decodeAudioData(await file.arrayBuffer());
        } catch {
          signal.throwIfAborted();
          updateEntry(entry.id, { error: entry.recording ? '无法解码裁剪后录音' : '无法读取这段 MP3' });
          continue;
        }
        signal.throwIfAborted();

        worker ??= new Worker(new URL('./vocalSeparation.worker.ts', import.meta.url), { type: 'module' });
        const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) },
          (_, channel) => new Float32Array(buffer.getChannelData(channel)));
        if (modelPending) setActive({ id: entry.id, label: '正在准备人声模型' });
        const result = await separateFile(worker, { channels, localModelUrl }, signal, ({ stage, fraction }) => {
          if (stage === 'demixing') {
            setActive({ id: entry.id, label: '正在分离人声', percent: Math.round(fraction * 100) });
          } else if (stage === 'writing-output') {
            setActive({ id: entry.id, label: '正在生成 WAV' });
          }
        });
        signal.throwIfAborted();
        if (result.type === 'model-error') {
          setBatchError('人声模型加载失败。检查网络后，可以继续处理队列。');
          break;
        }
        modelPending = false;
        if (result.type === 'file-error') {
          updateEntry(entry.id, { error: '分离失败，可稍后重试' });
          continue;
        }
        const vocalUrl = URL.createObjectURL(result.vocal);
        resultUrls.current.add(vocalUrl);
        updateEntry(entry.id, { vocalUrl });
      }
    } catch {
      if (!signal.aborted) setBatchError('分离引擎启动失败，可以在桌面版 Chrome 或 Edge 中重试。');
    } finally {
      worker?.terminate();
      batchRef.current = null;
      setActive(null);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="vocal-separation-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-2xl overflow-hidden rounded-3xl border border-teal-200/20 bg-[#101614] p-0 text-left text-white shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm"
    >
      <div className="flex max-h-[calc(100dvh-1.5rem)] flex-col">
        <header className="flex shrink-0 items-start gap-4 border-b border-teal-100/10 bg-[radial-gradient(ellipse_at_0%_0%,rgba(45,212,191,.13),transparent_66%)] px-5 py-5 sm:px-7">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-teal-200/20 bg-teal-300/10 text-teal-200"><Mic2 className="h-5 w-5" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <h2 id="vocal-separation-title" className="font-serif text-2xl font-black sm:text-3xl">人声分离</h2>
            <p className="mt-1 text-sm leading-6 text-white/60">{recording ? '按这段录音当前保留的片段分离人声。' : '从吉他弹唱 MP3 提取人声，试听后下载 WAV。'}</p>
          </div>
          <button type="button" disabled={busy} onClick={onClose} aria-label="关闭人声分离"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/10 text-white/65 hover:bg-white/10 disabled:opacity-30"><X className="h-4 w-4" /></button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-7">
          <input ref={inputRef} type="file" accept=".mp3,audio/mpeg" multiple className="hidden" onChange={(event) => {
            addFiles(event.currentTarget.files);
            event.currentTarget.value = '';
          }} />
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files); }}
            className={`flex w-full items-center justify-center gap-3 rounded-2xl border border-dashed px-4 font-bold text-teal-100 transition hover:border-teal-200/60 hover:bg-teal-300/10 disabled:opacity-40 ${entries.length ? 'min-h-12 text-sm' : 'min-h-28 text-base'} ${dragging ? 'border-teal-200/70 bg-teal-300/15' : 'border-teal-200/25 bg-teal-300/[.04]'}`}
          >
            {entries.length ? <Plus className="h-4 w-4" aria-hidden="true" /> : <Upload className="h-5 w-5" aria-hidden="true" />}
            {entries.length ? '添加 MP3' : '选择或拖入 MP3，可多选'}
          </button>
          {notice && <p role="status" className="text-sm text-amber-200">{notice}</p>}
          {batchError && <p role="alert" className="rounded-xl border border-amber-200/20 bg-amber-300/10 px-3 py-2 text-sm text-amber-100">{batchError}</p>}

          {entries.length > 0 && (
            <ul aria-label="人声分离队列" className="space-y-2">
              {entries.map(entry => {
                const current = active?.id === entry.id ? active : null;
                const playing = preview?.id === entry.id ? preview : null;
                return (
                  <li key={entry.id} className="rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 sm:px-4">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <div className="min-w-0 flex-1 basis-36">
                        <p title={entry.name} className="truncate text-sm font-bold">{entry.name}</p>
                        <p className={`mt-1 text-xs ${entry.error ? 'text-rose-200' : 'text-white/55'}`}>
                          {entry.recording ? '裁剪后录音' : formatFileSize(entry.file.size)} · {current?.label ?? (entry.vocalUrl ? '人声已就绪' : entry.error ?? '等待分离')}
                          {current?.percent !== undefined && ` ${current.percent}%`}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button type="button" disabled={!entry.file} onClick={() => playing ? clearPreview() : play(entry, entry.vocalUrl ? 'vocal' : 'original')}
                          aria-label={`试听 ${entry.name}`} aria-expanded={Boolean(playing)}
                          className="grid h-8 w-8 place-items-center rounded-full border border-white/10 text-white/70 hover:bg-white/10 disabled:opacity-30"><Headphones className="h-4 w-4" /></button>
                        {entry.vocalUrl && (
                          <a href={entry.vocalUrl} download={`${entry.recording ? entry.name : entry.name.replace(/\.mp3$/i, '')} - 人声.wav`}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-teal-200/20 bg-teal-200/10 px-3 text-xs font-bold text-teal-100 hover:bg-teal-200/20"><Download className="h-3.5 w-3.5" aria-hidden="true" />下载 WAV</a>
                        )}
                        <button type="button" disabled={busy} onClick={() => remove(entry)} aria-label={`移除 ${entry.name}`}
                          className="grid h-8 w-8 place-items-center rounded-full text-white/45 hover:bg-white/10 hover:text-white disabled:opacity-25"><X className="h-4 w-4" /></button>
                      </div>
                    </div>
                    {current?.percent !== undefined && <progress aria-label={`${entry.name} 分离进度`} value={current.percent} max={100}
                      className="mt-2 block h-1 w-full accent-teal-300" />}
                    {playing && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                        <div className="flex gap-1 rounded-full bg-black/30 p-1">
                          <button type="button" aria-pressed={playing.stem === 'original'} onClick={() => { if (playing.stem !== 'original') play(entry, 'original'); }}
                            className="rounded-full px-3 py-1.5 text-xs text-white/70 aria-pressed:bg-white/15 aria-pressed:text-white">{entry.recording ? '裁剪后录音' : '原录音'}</button>
                          {entry.vocalUrl && <button type="button" aria-pressed={playing.stem === 'vocal'} onClick={() => { if (playing.stem !== 'vocal') play(entry, 'vocal'); }}
                            className="rounded-full px-3 py-1.5 text-xs text-teal-100 aria-pressed:bg-teal-200/20">人声</button>}
                        </div>
                        <audio key={playing.url} src={playing.url} autoPlay controls className="h-9 min-w-0 flex-1 basis-52" />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-teal-100/10 px-5 py-4 sm:px-7">
          <div className="text-xs leading-5 text-white/55">
            <p role="status">{entries.length > 0 ? `已完成 ${ready} / ${entries.length} 段` : '在浏览器内处理，音频无需上传。'}</p>
            <p>{ready > 0 ? '关闭前请下载需要保留的人声。' : '模型约 67 MB，首次使用需要下载。'}</p>
          </div>
          {busy ? (
            <button type="button" onClick={() => batchRef.current?.abort()} className="min-h-10 rounded-full border border-white/20 px-4 text-sm font-bold hover:bg-white/10">停止分离</button>
          ) : (
            <button type="button" disabled={entries.length === ready} onClick={() => void startBatch()}
              className="min-h-10 rounded-full bg-teal-200 px-5 text-sm font-black text-teal-950 transition hover:bg-teal-100 disabled:opacity-35">
              {entries.some(entry => entry.error) || batchError ? '继续分离' : '开始分离'}
            </button>
          )}
        </footer>
      </div>
    </dialog>
  );
}
