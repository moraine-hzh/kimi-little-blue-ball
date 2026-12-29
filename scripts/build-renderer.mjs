import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const rivePkgDir = path.dirname(require.resolve('@rive-app/canvas/package.json'));

fs.mkdirSync(path.join(root, 'src/renderer/vendor'), { recursive: true });
fs.mkdirSync(path.join(root, 'src/renderer/assets'), { recursive: true });

await build({
  entryPoints: [path.join(root, 'scripts/rive-entry.js')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome120'],
  minify: true,
  legalComments: 'none',
  outfile: path.join(root, 'src/renderer/vendor/rive-runtime.js'),
});

for (const name of ['rive.wasm', 'rive_fallback.wasm']) {
  fs.copyFileSync(path.join(rivePkgDir, name), path.join(root, 'src/renderer/assets', name));
}

console.log('Renderer runtime built.');
