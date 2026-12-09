import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY_FILE = resolve(ROOT_DIR, 'packages', 'dsh-client', 'src', 'index.ts');
const OUT_FILE = resolve(ROOT_DIR, 'lib', 'client.js');

const requireFromWebui = createRequire(resolve(ROOT_DIR, 'apps', 'webui', 'package.json'));
const esbuildCandidates = [
  () => requireFromWebui('esbuild'),
  () => createRequire(resolve(ROOT_DIR, 'package.json'))('esbuild'),
];

let esbuildMod = null;
for (const load of esbuildCandidates) {
  try {
    esbuildMod = load();
    if (esbuildMod && typeof esbuildMod.build === 'function') break;
  } catch {
    // Try next candidate
  }
}

if (!esbuildMod) {
  throw new Error('Could not locate esbuild (expected in apps/webui/node_modules/esbuild or workspace node_modules).');
}
if (!existsSync(ENTRY_FILE)) {
  throw new Error(`Missing DSH client entry: ${ENTRY_FILE}`);
}

const result = await esbuildMod.build({
  entryPoints: [ENTRY_FILE],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['chrome100'],
  external: ['react', 'react-dom'],
  write: false,
  minify: process.env.NODE_ENV === 'production',
  legalComments: 'none',
});

const bundled = result.outputFiles?.[0]?.text;
if (!bundled) {
  throw new Error('esbuild did not produce any output for lib/client.js');
}

const wrapped = `window.__ModuleLoader__.load({
  id: "dsh-companion-lab",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
${bundled}
    return module.exports;
  }
});
`;

await mkdir(dirname(OUT_FILE), { recursive: true });
await writeFile(OUT_FILE, wrapped, 'utf8');
console.log(`[build-client] Built DSH client bundle at ${OUT_FILE} (${wrapped.length} bytes).`);
