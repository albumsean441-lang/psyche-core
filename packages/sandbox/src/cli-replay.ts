import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import type { EvolutionMode, ScpMode, TemporalMode, TransparencyLevel } from '../../protocol/src/index.ts';
import { runShadowReplay } from './shadow-replay.ts';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      input: { type: 'string', default: 'packages/sandbox/fixtures/sample-group-log.jsonl' },
      out: { type: 'string', default: 'runs/shadow-replay' },
      salt: { type: 'string', default: 'dsh-shadow-salt' },
      'outage-gap-sec': { type: 'string', default: '600' },
      'evolution-mode': { type: 'string', default: 'auto' },
      transparency: { type: 'string', default: 'reactive_honest' },
      'scp-mode': { type: 'string', default: 'scp_idiographic' },
      'temporal-mode': { type: 'string', default: 'chronos_aion_gated' },
      'evolve-every': { type: 'string', default: '8' },
      python: { type: 'string' },
    },
  });

  const inputPath = resolve(String(values.input));
  const outDir = resolve(String(values.out));

  const res = await runShadowReplay({
    inputPath,
    outDir,
    salt: String(values.salt),
    outageGapSec: Number(values['outage-gap-sec']),
    evolutionMode: String(values['evolution-mode']) as EvolutionMode,
    transparencyLevel: String(values.transparency) as TransparencyLevel,
    scpMode: String(values['scp-mode']) as ScpMode,
    temporalMode: String(values['temporal-mode']) as TemporalMode,
    evolveEveryNTurns: Number(values['evolve-every']),
    pythonBin: values.python ? String(values.python) : undefined,
  });

  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
  process.exitCode = 1;
});
