// Free image description in the browser. Model and runtime come from this
// site (/ai/, prepared at build time), so nothing leaves the device.
import { describe, unit } from './ai-describe.js';

let ready = null;
async function load() {
  const res = await fetch('/ai/labels.json');
  if (!res.ok) throw new Error('KI ist auf dieser Seite noch nicht bereit.');
  const labels = await res.json();
  const tf = await import('/ai/transformers.min.js');
  tf.env.allowRemoteModels = false;
  tf.env.allowLocalModels = true;
  tf.env.localModelPath = '/ai/models/';
  tf.env.backends.onnx.wasm.wasmPaths = '/ai/';
  tf.env.backends.onnx.wasm.numThreads = 1;
  tf.env.backends.onnx.wasm.proxy = false;
  const processor = await tf.AutoProcessor.from_pretrained(labels.model);
  const vision = await tf.CLIPVisionModelWithProjection.from_pretrained(labels.model, {
    dtype: 'q8', device: 'wasm',
    progress_callback: p => { if (p.status === 'progress' && p.file?.endsWith('.onnx')) postMessage({ type: 'progress', value: Math.round(p.progress) }); },
  });
  return { tf, labels, processor, vision };
}

self.onmessage = async ({ data }) => {
  const { id, file } = data;
  try {
    ready ||= load();
    const { tf, labels, processor, vision } = await ready;
    const image = await tf.RawImage.fromBlob(file);
    const { image_embeds } = await vision(await processor(image));
    postMessage({ id, ...describe(unit(Array.from(image_embeds.data)), labels) });
  } catch (e) {
    ready = null;
    postMessage({ id, error: e.message || String(e) });
  }
};
