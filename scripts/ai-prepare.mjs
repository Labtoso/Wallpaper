// Prepares the free in-browser image description for the admin (runs in CI
// after the build): downloads a small CLIP model once, precomputes the text
// embeddings of the vocabulary and copies model + runtime into dist/ai/.
// The browser then only needs the vision half of the model, served from the
// site itself: no external service, no key, no costs.
import { cp, mkdir, readdir, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCES, MINECRAFT, GENERIC, CONDITIONS, TEMPLATES } from './ai-labels.mjs';
import { describe, unit } from '../src/admin/ai-describe.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist', 'ai');
const cacheDir = path.join(root, '.cache', 'ai');
const MODELS = (process.env.AI_MODELS || 'Xenova/clip-vit-base-patch16,Xenova/clip-vit-base-patch32').split(',');
const FILES = ['config.json', 'preprocessor_config.json', 'onnx/vision_model_quantized.onnx'];

const tf = await import('@huggingface/transformers');
const { env, AutoTokenizer, CLIPTextModelWithProjection, AutoProcessor, CLIPVisionModelWithProjection, RawImage } = tf;
env.cacheDir = cacheDir;
env.allowLocalModels = false;

const round = v => v.map(x => Math.round(x * 1e3) / 1e3);

const textModels = new Map();
async function embedTexts(model, texts) {
  if (!textModels.has(model)) textModels.set(model, Promise.all([AutoTokenizer.from_pretrained(model), CLIPTextModelWithProjection.from_pretrained(model, { dtype: 'q8' })]));
  const [tokenizer, textModel] = await textModels.get(model);
  const out = [];
  for (let i = 0; i < texts.length; i += 64) {
    const { text_embeds } = await textModel(tokenizer(texts.slice(i, i + 64), { padding: 'max_length', truncation: true }));
    out.push(...text_embeds.tolist().map(unit));
  }
  return out;
}
// Averages the embeddings of several phrasings per entry.
async function embedGroups(model, groups) {
  const flat = groups.flat();
  const all = await embedTexts(model, flat);
  let k = 0;
  return groups.map(g => unit(g.map(() => all[k++]).reduce((acc, v) => acc.map((x, j) => x + v[j]))));
}
const ensemble = (list, templates) => list.map(([en]) => templates.map(t => t.replace('{}', en)));

async function prepare(model) {
  const sources = await embedGroups(model, SOURCES.map(([, , prompts]) => prompts));
  const minecraft = await embedGroups(model, ensemble(MINECRAFT, TEMPLATES.minecraft));
  const generic = await embedGroups(model, ensemble(GENERIC, TEMPLATES.generic));
  const conditions = await embedGroups(model, CONDITIONS.map(([en]) => [en]));
  const processor = await AutoProcessor.from_pretrained(model);
  const vision = await CLIPVisionModelWithProjection.from_pretrained(model, { dtype: 'q8' });
  const labels = {
    model, scale: 100,
    sources: SOURCES.map(([key, prefix], i) => [key, prefix, round(sources[i])]),
    sets: { minecraft: MINECRAFT.map(([, t], i) => [t, round(minecraft[i])]), generic: GENERIC.map(([, t], i) => [t, round(generic[i])]) },
    conditions: CONDITIONS.map(([, t], i) => [t, round(conditions[i])]),
  };
  // self-test on gallery images with known content, so CI shows what the model says
  const results = [];
  for (const file of await sampleImages()) {
    const image = await RawImage.read(file);
    const { image_embeds } = await vision(await processor(image));
    const r = describe(unit(image_embeds.tolist()[0]), labels);
    results.push(`${path.basename(file)} → ${r.title} (${Math.round(r.confidence * 100)} %, ${r.debug})`);
  }
  return { labels, results };
}

async function sampleImages() {
  const assets = path.join(root, 'assets');
  const out = [];
  for (const d of [assets, ...(await readdir(assets, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => path.join(assets, e.name))]) {
    const names = (await readdir(d)).filter(n => /\.(jpe?g|png|webp)$/i.test(n) && !/thumb|_1140x|9x16/.test(n));
    out.push(...names.slice(0, process.env.AI_COMPARE ? 12 : 3).map(n => path.join(d, n)));
  }
  return out;
}

if (process.env.AI_COMPARE) {
  for (const model of MODELS) {
    try { const { results } = await prepare(model); console.log(`::notice::${model}: ${results.join(' | ')}`); }
    catch (e) { console.log(`::warning::${model}: ${e.message}`); }
  }
  process.exit(0);
}

let done = null;
for (const model of MODELS) {
  try { done = { model, ...(await prepare(model)) }; break; }
  catch (e) { console.warn(`::warning::KI-Modell ${model} nicht nutzbar: ${e.message}`); }
}
if (!done) { console.warn('::warning::Keine KI-Bildbeschreibung verfügbar, Admin nutzt Dateinamen.'); process.exit(0); }

const modelDir = path.join(out, 'models', done.model);
for (const f of FILES) {
  await mkdir(path.dirname(path.join(modelDir, f)), { recursive: true });
  await cp(path.join(cacheDir, done.model, f), path.join(modelDir, f));
}
const tdist = path.join(root, 'node_modules', '@huggingface', 'transformers', 'dist');
const odist = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');
await cp(path.join(tdist, 'transformers.min.js'), path.join(out, 'transformers.min.js'));
for (const f of ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) await cp(path.join(odist, f), path.join(out, f));
await writeFile(path.join(out, 'labels.json'), JSON.stringify(done.labels));
const size = (await stat(path.join(modelDir, 'onnx/vision_model_quantized.onnx'))).size;
console.log(`::notice::KI-Bildbeschreibung bereit: ${done.model} (${(size / 1e6).toFixed(1)} MB) · ${done.results.join(' | ')}`);
