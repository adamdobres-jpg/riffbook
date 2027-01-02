// Makes web/vendor/whisper-1/ from the published packages, keeping only the Whisper speech recognizer out of everything transformers.js can run.
// In an empty folder: npm init -y && npm i --ignore-scripts @huggingface/transformers@4.4.0 onnxruntime-web@1.31.1 esbuild && node node_modules/esbuild/install.js
// Then, from that folder: node <this file> <output folder>
import { createRequire } from 'node:module';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const here = process.cwd(), out = resolve(process.argv[2]), ort = join(here, 'node_modules/onnxruntime-web/dist');
const esbuild = createRequire(join(here, 'x.js'))('esbuild');
const whisperOnly = { name: 'whisper-only', setup(build) {
  // What it would use outside a browser.
  build.onResolve({ filter: /^(node:.*|sharp|onnxruntime-node)$/ }, ({ path }) => ({ path, namespace: 'none' }));
  build.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'module.exports = {};' }));
  build.onLoad({ filter: /backends\/onnx-node\.js$/ }, () => ({ contents: 'export default {};' }));
  build.onLoad({ filter: /transformers\/src\/models\/(models|tokenizers|processors|feature_extractors|image_processors|registry)\.js$/ }, async ({ path }) => {
    const text = await readFile(path, 'utf8'), kept = path.endsWith('registry.js')
      ? text.replace(/^const CUSTOM_MAPPING = \[[\s\S]*?^\];/m, 'const CUSTOM_MAPPING = [];').replace(/^ +\['([\w.-]+)', '\w+'\],\n/gm, (line, name) => name === 'whisper' ? line : '')
      : text.split('\n').filter(line => !line.startsWith('export *') || line.includes('/whisper/')).join('\n');
    return { contents: kept || 'export {};', loader: 'js' };
  });
} };
await mkdir(out, { recursive: true });
await esbuild.build({ stdin: { contents: "export { env } from './node_modules/@huggingface/transformers/src/env.js'; export { pipeline } from './node_modules/@huggingface/transformers/src/pipelines.js';", resolveDir: here },
  bundle: true, format: 'esm', minify: true, legalComments: 'inline', platform: 'browser', plugins: [whisperOnly], outfile: join(out, 'transformers.js'),
  alias: { 'onnxruntime-web/webgpu': join(ort, 'ort.wasm.bundle.min.mjs'), 'onnxruntime-web': join(ort, 'ort.wasm.bundle.min.mjs') } });
await copyFile(join(ort, 'ort-wasm-simd-threaded.wasm'), join(out, 'ort-wasm-simd-threaded.wasm'));
