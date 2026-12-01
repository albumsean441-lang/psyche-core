import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import type {
  EvolutionMode,
  GuardrailMode,
  ScpMode,
  TemporalMode,
  TransparencyLevel,
} from '../../protocol/src/index.ts';
import { runMultiAgentSimulation } from './simulator.ts';
import type { ExogenousEvent } from './types.ts';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      turns: { type: 'string', default: '120' },
      seed: { type: 'string', default: '42' },
      out: { type: 'string', default: 'runs/sim-group' },
      'evolution-mode': { type: 'string', default: 'auto' },
      'guardrail-mode': { type: 'string', default: 'suspended_research' },
      'strict-privacy': { type: 'string', default: 'true' },
      transparency: { type: 'string', default: 'reactive_honest' },
      'scp-mode': { type: 'string', default: 'scp_idiographic' },
      'temporal-mode': { type: 'string', default: 'chronos_aion_gated' },
      'llm-mode': { type: 'string', default: 'mock' },
      'api-base': { type: 'string' },
      'api-key': { type: 'string' },
      model: { type: 'string' },
      'disable-thinking': { type: 'boolean', default: false },
      'evolve-every': { type: 'string', default: '15' },
      events: { type: 'string' },
      python: { type: 'string' },
    },
  });

  let exogenousEvents: ExogenousEvent[] | undefined;
  if (values.events) {
    const raw = readFileSync(resolve(String(values.events)), 'utf8');
    exogenousEvents = JSON.parse(raw) as ExogenousEvent[];
  }

  const outDir = resolve(String(values.out));
  const res = await runMultiAgentSimulation({
    outDir,
    turns: Number(values.turns),
    seed: Number(values.seed),
    evolutionMode: String(values['evolution-mode']) as EvolutionMode,
    guardrailMode: (String(values['guardrail-mode']) === 'compliant_guarded'
      ? 'compliant_guarded'
      : 'suspended_research') as GuardrailMode,
    strictPrivacyIsolation: String(values['strict-privacy']).toLowerCase() !== 'false',
    transparencyLevel: String(values.transparency) as TransparencyLevel,
    scpMode: String(values['scp-mode']) as ScpMode,
    temporalMode: String(values['temporal-mode']) as TemporalMode,
    llmMode: String(values['llm-mode']) as 'mock' | 'openai',
    apiBase: values['api-base'] ? String(values['api-base']) : undefined,
    apiKey: values['api-key'] ? String(values['api-key']) : undefined,
    model: values.model ? String(values.model) : undefined,
    disableThinking: Boolean(values['disable-thinking']),
    evolveEveryNTurns: Number(values['evolve-every']),
    exogenousEvents,
    pythonBin: values.python ? String(values.python) : undefined,
  });

  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
  process.exitCode = 1;
});
