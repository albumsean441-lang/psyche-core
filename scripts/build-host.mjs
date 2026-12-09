#!/usr/bin/env node
/**
 * Zero-dependency Node 24 ESM host builder for `psyche-core` (`dsh-companion-lab`).
 *
 * Strips erasable TypeScript types via Node 24's built-in `module.stripTypeScriptTypes`
 * and rewrites relative `.ts` import/export specifiers to `.js` into `./lib/`,
 * ensuring `dsh plugin add` works cleanly inside `node_modules/` where Node blocks
 * `.ts` type-stripping (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`).
 */

import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'lib');

const SOURCE_PACKAGES = [
  'protocol',
  'storage',
  'governance',
  'prompt',
  'memory',
  'sidecar-client',
  'api-server',
  'core',
];

function collectTsFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) {
      results.push(full);
    }
  }
  return results;
}

function rewriteRelativeTsImports(code) {
  return code
    .replace(
      /(\b(?:from|import)\s*\(?\s*['"])(\.{1,2}\/[^'"]+)\.ts(['"]\s*\)?)/g,
      '$1$2.js$3',
    );
}

rmSync(join(OUT_DIR, 'index.js'), { force: true });
rmSync(join(OUT_DIR, 'packages'), { recursive: true, force: true });

const files = [join(ROOT, 'index.ts')];
for (const pkg of SOURCE_PACKAGES) {
  const srcDir = join(ROOT, 'packages', pkg, 'src');
  files.push(...collectTsFiles(srcDir));
}

let builtCount = 0;
for (const srcPath of files) {
  const rel = relative(ROOT, srcPath);
  const outPath = join(OUT_DIR, rel.replace(/\.ts$/, '.js'));
  const raw = readFileSync(srcPath, 'utf8');
  const stripped = stripTypeScriptTypes(raw, { mode: 'strip', sourceUrl: rel });
  const rewritten = rewriteRelativeTsImports(stripped);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, rewritten, 'utf8');
  builtCount += 1;
}

process.stdout.write(`[build-host] Emitted ${builtCount} ESM files into ${relative(ROOT, OUT_DIR)}/\n`);
