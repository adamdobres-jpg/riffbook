// Writes down the words in a sung track, on the phone itself. The sound never leaves it: only the recognizer is fetched, the first time.
import { env, pipeline } from './vendor/whisper-1/transformers.js';
import { RATE, hold, phrases, pieces, shorten, tidy } from './transcribe.js';

env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = { wasm: new URL('./vendor/whisper-1/ort-wasm-simd-threaded.wasm', import.meta.url).href };
env.backends.onnx.wasm.numThreads = 1;
// On real singing it got about 19 words in 20 right, where the next size down got 18. It only knows English.
const MODEL = 'onnx-community/whisper-base.en_timestamped', REVISION = 'fa239a41836c3305f6beec180e5940f3823ff5b8';
const files = new Map();
onmessage = async ({ data: { samples } }) => {
  try {
    const parts = pieces(samples);
    if (!parts.length) return postMessage({ words: [] });
    const listen = await pipeline('automatic-speech-recognition', MODEL, { revision: REVISION, device: 'wasm', dtype: 'q8', progress_callback: p => {
      if (p.status !== 'progress' || !(p.total > 1e5)) return;
      files.set(p.file, [p.loaded, p.total]);
      postMessage({ fetched: [...files.values()].reduce((n, [got]) => n + got, 0) });
    } });
    const words = [];
    for (const [i, { from, to }] of parts.entries()) {
      postMessage({ part: i, of: parts.length });
      const sound = samples.slice(Math.floor(from * RATE), Math.floor(to * RATE)), short = shorten(sound);
      // Nobody sings more than this many words, so going past it means it is stuck.
      const { chunks } = await listen(short.samples, { return_timestamps: 'word', max_new_tokens: Math.ceil(20 + short.samples.length / RATE * 7) });
      words.push(...tidy(chunks, { from, to, back: short.back }));
    }
    postMessage({ words: hold(words, phrases(samples)) });
  } catch (error) { postMessage({ error: String(error?.message || error) }); }
};
