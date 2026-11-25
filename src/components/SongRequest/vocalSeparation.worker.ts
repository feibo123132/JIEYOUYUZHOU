/// <reference lib="webworker" />

import { env } from 'onnxruntime-web/webgpu';
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { createSeparator, SeparationStage, type MDXSeparator, type SeparationProgress } from 'web-audio-separation';

export type VocalWorkerRequest = { channels: Float32Array[]; localModelUrl: string };
export type VocalWorkerReply =
  | { type: 'progress'; progress: SeparationProgress }
  | { type: 'done'; vocal: Blob }
  | { type: 'file-error' }
  | { type: 'model-error' };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const send = (reply: VocalWorkerReply) => scope.postMessage(reply);
const remoteModelUrl = 'https://huggingface.co/Blane187/all_public_uvr_models/resolve/fddec39677560e41e3194f24a9e4c4cd32ef0e83/Kim_Vocal_2.onnx';

env.wasm.wasmPaths = { wasm: new URL(ortWasmUrl, scope.location.href).href };

let separator: MDXSeparator | undefined;

async function loadSeparator(localModelUrl: string) {
  // Give a same-origin model priority when the site is served without Internet access.
  const local = await fetch(localModelUrl, { method: 'HEAD' }).catch(() => null);
  const modelUrls = [remoteModelUrl, remoteModelUrl.replace('huggingface.co', 'hf-mirror.com')];
  if (local?.ok && !local.headers.get('content-type')?.includes('text/html')) modelUrls.unshift(localModelUrl);

  let lastError: unknown;
  for (const modelUrl of modelUrls) {
    const engine = createSeparator('Kim_Vocal_2', {
      common: {
        modelUrl,
        logLevel: 'error',
        onProgress: (progress) => send({ type: 'progress', progress }),
      },
    });
    try {
      await engine.loadModel();
      return engine;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

scope.onmessage = async ({ data }: MessageEvent<VocalWorkerRequest>) => {
  try {
    separator ??= await loadSeparator(data.localModelUrl);
  } catch (error) {
    console.error('人声分离模型初始化失败', error);
    send({ type: 'model-error' });
    return;
  }

  try {
    const [left, right = left] = data.channels;
    send({ type: 'progress', progress: { stage: SeparationStage.Demixing, fraction: 0 } });
    const vocal = await separator.separatePrimaryStem([left, right]);
    send({ type: 'done', vocal });
  } catch (error) {
    console.error('人声分离失败', error);
    send({ type: 'file-error' });
  }
};
