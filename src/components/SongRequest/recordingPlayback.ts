import { createSamplePeakReader } from './audioClipping.ts';
import { dbToGain, DEFAULT_RECORDING_GAIN, resolveGainSegments, type RecordingGain } from './audioGain.ts';
import type { AudioCut } from './songRecordings.ts';

export interface RecordingWaveform {
  id: string;
  duration: number;
  peaks: Float32Array | null;
  unavailable?: boolean;
}

/** Keep the media element outside dialogs and panels that can be hidden during playback. */
export const createRecordingAudio = () => {
  const audio = document.createElement('audio');
  audio.preload = 'auto';
  audio.setAttribute('playsinline', 'true');
  document.body.append(audio);
  return audio;
};

export const releaseRecordingAudio = (audio: HTMLAudioElement) => {
  audio.removeAttribute('src');
  audio.load();
  audio.remove();
};

export const playbackDuration = (parts: AudioCut[]) => parts.reduce((duration, part) => duration + (part.end - part.start), 0);

export const joinedPosition = (parts: AudioCut[], sourceTime: number): number => (
  parts.reduce((position, part) => position + Math.max(0, Math.min(sourceTime, part.end) - part.start), 0)
);

/** Map a time in a rendered clip back to the source coordinates used by the editor. */
export const sourcePlaybackPosition = (parts: AudioCut[], position: number): { time: number; part?: AudioCut } => {
  let remaining = Math.max(0, position);
  for (const part of parts) {
    const length = part.end - part.start;
    if (remaining < length) return { time: part.start + remaining, part };
    remaining -= length;
  }
  const part = parts.at(-1);
  return { time: part?.end ?? 0, part };
};

export const buildPlaybackPeaks = (buffer: AudioBuffer, parts: AudioCut[], gain: RecordingGain = DEFAULT_RECORDING_GAIN) => {
  const readPeak = createSamplePeakReader(buffer);
  const peaks = new Float32Array(1600);
  const duration = playbackDuration(parts);
  if (!duration) return peaks;
  const secondsPerBucket = duration / peaks.length;
  let offset = 0;
  for (const part of parts) {
    for (const span of resolveGainSegments(part, gain.ranges)) {
      const displayStart = offset + (span.start - part.start);
      const displayEnd = offset + (span.end - part.start);
      const multiplier = dbToGain(gain.overallDb + span.db);
      const first = Math.floor(displayStart / secondsPerBucket);
      const last = Math.min(peaks.length, Math.ceil(displayEnd / secondsPerBucket));
      for (let index = first; index < last; index += 1) {
        const from = Math.max(0, index * secondsPerBucket - displayStart);
        const to = Math.min(span.end - span.start, (index + 1) * secondsPerBucket - displayStart);
        const amplitude = readPeak(span.start + from, Math.min(span.end, span.start + to)) * multiplier;
        peaks[index] = Math.max(peaks[index], amplitude);
      }
    }
    offset += part.end - part.start;
  }
  return peaks;
};
