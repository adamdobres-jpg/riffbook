// Hears the chords in a track with a trained recognizer, on the phone itself. Only the recognizer is fetched, the first time.
import * as ort from './vendor/chords-1/ort.js';
import { followBass } from './chords.js';
import { GROUP, WINDOW, chordsFrom, readPlan, tonesOf } from './ears.js';

ort.env.wasm.wasmPaths = { wasm: new URL('./vendor/whisper-1/ort-wasm-simd-threaded.wasm', import.meta.url).href };
ort.env.wasm.numThreads = 1;
const MODEL = 'https://huggingface.co/musetric/chordmini-onnx/resolve/8ab85fc0f61439900cd07ac21257a43eac57075c/chordnet.onnx', LEVEL = 0.06;
async function fetched(url) {
  const kept = await caches.open('songreel-recognizers').catch(() => null), had = await kept?.match(url);
  if (had) return new Uint8Array(await had.arrayBuffer());
  postMessage({ fetching: true });
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`Chords: ${answer.status}`);
  await kept?.put(url, answer.clone()).catch(() => {});
  return new Uint8Array(await answer.arrayBuffer());
}
// samples are at 22050. bass: { samples, sampleRate, later } or null.
onmessage = async ({ data: { samples, bass } }) => {
  try {
    const [model, plan] = await Promise.all([fetched(MODEL), fetch('vendor/chords-1/cqt-plan.bin').then(r => r.arrayBuffer()).then(readPlan)]);
    // It gets a quiet recording wrong more often, so they are all brought to the same level.
    let power = 0;
    for (const v of samples) power += v * v;
    const loud = Math.sqrt(power / samples.length);
    if (!(loud > 1e-5)) return postMessage({ chords: [], sure: 0 });
    const tones = tonesOf(samples.map(v => v * LEVEL / loud), plan), count = tones.length / 144, said = new Float32Array(count * 170);
    const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] }), size = GROUP * WINDOW;
    for (let from = 0; from < count; from += size) {
      const input = new Float32Array(size * 144);
      input.set(tones.subarray(from * 144, (from + size) * 144));
      const { logits } = await session.run({ features: new ort.Tensor('float32', input, [GROUP, WINDOW, 144]) });
      said.set(logits.data.subarray(0, Math.min(size, count - from) * 170), from * 170);
    }
    postMessage(chordsFrom(said, count, { bass: bass && followBass(bass.samples, bass.sampleRate).map(b => ({ ...b, time: b.time + bass.later })) }));
  } catch (error) { postMessage({ error: String(error?.message || error) }); }
};
