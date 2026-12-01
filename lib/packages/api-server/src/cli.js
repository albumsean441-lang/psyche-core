#!/usr/bin/env node
/**
 * Standalone launcher for `psyche-core` Companion API Server + WebUI Console.
 *
 * Usage:
 *   node packages/api-server/src/cli.ts --db ./companion.sqlite3 --port 3789 [--host 127.0.0.1] [--token secret]
 */

import { resolve } from 'node:path';
import { CompanionLabRuntime, defaultCompanionLabConfig } from '../../core/src/index.js';
import { CompanionApiServer } from './server.js';

function parseArg(flag        , fallback         )                     {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return fallback;
}

const dbPathArg = parseArg('--db', process.env.COMPANION_DB_PATH ?? ':memory:') ;
const dbPath = dbPathArg === ':memory:' ? ':memory:' : resolve(dbPathArg);
const host = parseArg('--host', process.env.COMPANION_API_HOST ?? '127.0.0.1') ;
const port = Number(parseArg('--port', process.env.COMPANION_API_PORT ?? '3789'));
const authToken = parseArg('--token', process.env.COMPANION_API_TOKEN);
const staticDir = parseArg('--static-dir', process.env.COMPANION_WEBUI_DIST);
const enableSidecar = process.argv.includes('--sidecar');

const baseCfg = defaultCompanionLabConfig(dbPath);
const runtime = new CompanionLabRuntime({
  ...baseCfg,
  sidecar: {
    ...baseCfg.sidecar,
    enabled: enableSidecar,
  },
});

const server = new CompanionApiServer(runtime, {
  host,
  port: Number.isFinite(port) ? port : 3789,
  authToken,
  staticDir,
});

const info = await server.start();
process.stdout.write(
  `[psyche-core] Companion API Server listening on ${info.url} (db=${dbPath}, auth=${info.authRequired ? 'bearer' : 'open'}, webui=${info.staticDir ?? 'not-built'})\n`,
);

const shutdown = async () => {
  await server.stop();
  await runtime.closeAsync();
  process.exit(0);
};

process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});


//# sourceURL=packages\api-server\src\cli.ts