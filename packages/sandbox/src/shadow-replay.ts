import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  EvolutionMode,
  GuardrailMode,
  ScpMode,
  TemporalMode,
  TransparencyLevel,
} from '../../protocol/src/index.ts';
import type { SidecarClient } from '../../sidecar-client/src/index.ts';
import { createSandboxLlm } from './llm-adapter.ts';
import { cleanAndAnonymizeGroupLog, parseRawGroupLog } from './log-cleaner.ts';
import {
  finalizeSandboxOutputs,
  initSandboxDriver,
  processSandboxTurn,
  runSandboxEvolutionStep,
  withSidecarIfNeeded,
} from './engine-driver.ts';
import type { OutageWindowSpec, SandboxRunSummary } from './types.ts';

export interface ShadowReplayOptions {
  readonly inputPath: string;
  readonly outDir: string;
  readonly salt?: string;
  readonly botIdentifiers?: readonly string[];
  readonly outageGapSec?: number;
  readonly outageWindows?: readonly OutageWindowSpec[];
  readonly evolutionMode?: EvolutionMode;
  readonly guardrailMode?: GuardrailMode;
  readonly strictPrivacyIsolation?: boolean;
  readonly transparencyLevel?: TransparencyLevel;
  readonly scpMode?: ScpMode;
  readonly temporalMode?: TemporalMode;
  readonly evolveEveryNTurns?: number;
  readonly pythonBin?: string;
  readonly pythonRootDir?: string;
  readonly sidecarClient?: SidecarClient;
}

export async function runShadowReplay(opts: ShadowReplayOptions): Promise<{
  readonly summary: SandboxRunSummary;
  readonly cleaningStats: ReturnType<typeof cleanAndAnonymizeGroupLog>['stats'];
}> {
  mkdirSync(opts.outDir, { recursive: true });
  const rawText = readFileSync(opts.inputPath, 'utf8');
  const rawEvents = parseRawGroupLog(rawText, 'auto');
  const cleanRes = cleanAndAnonymizeGroupLog(rawEvents, {
    salt: opts.salt ?? 'dsh-shadow-salt',
    botIdentifiers: opts.botIdentifiers ?? ['psyche', 'bot'],
    outageGapSec: opts.outageGapSec ?? 600,
    outageWindows: opts.outageWindows,
  });

  const dbPath = join(opts.outDir, 'companion.sqlite3');
  const roleId = 'psyche';
  const audienceId = 'aud_shadow_grp';
  const sessionId = 'sess_shadow_grp';
  const llm = createSandboxLlm({ mode: 'mock', displayName: 'Psyche' });

  const startIso = cleanRes.cleanedEvents[0]?.ts ?? new Date().toISOString();

  return withSidecarIfNeeded(
    {
      sidecarClient: opts.sidecarClient,
      pythonBin: opts.pythonBin,
      pythonRootDir: opts.pythonRootDir,
    },
    async (sidecar) => {
      const state = await initSandboxDriver({
        dbPath,
        sidecar,
        llm,
        roleId,
        displayName: 'Psyche',
        briefSeed: '群聊拟人研究角色 Psyche：分寸克制、接梗自然、边界清晰。',
        evolutionMode: opts.evolutionMode ?? 'auto',
        guardrailMode: opts.guardrailMode ?? 'suspended_research',
        strictPrivacyIsolation: opts.strictPrivacyIsolation ?? true,
        transparencyLevel: opts.transparencyLevel ?? 'reactive_honest',
        scpMode: opts.scpMode ?? 'scp_idiographic',
        temporalMode: opts.temporalMode ?? 'chronos_aion_gated',
        nowIso: startIso,
      });

      try {
        state.runtime.storage.upsertAudience({
          audienceId,
          roleId,
          kind: 'group',
          visibilityPolicy: 'group_public',
          defaultPersonId: null,
          externalScope: 'shadow:group',
          addressRulesJson: '{}',
          createdAt: startIso,
        });

        const seenPersons = new Set<string>();
        const outagesRemaining = [...cleanRes.structuralOutages].sort((a, b) => a.atMs - b.atMs);
        const memberEvents = cleanRes.cleanedEvents.filter((e) => !e.isBot);
        const botEventsBySeq = new Map<number, string>();
        for (let idx = 0; idx < cleanRes.cleanedEvents.length - 1; idx += 1) {
          const cur = cleanRes.cleanedEvents[idx];
          const nxt = cleanRes.cleanedEvents[idx + 1];
          if (!cur.isBot && nxt.isBot) {
            botEventsBySeq.set(cur.seq, nxt.text);
          }
        }

        const evolveEvery = Math.max(3, opts.evolveEveryNTurns ?? 8);
        let turnNo = 0;

        for (const ev of memberEvents) {
          turnNo += 1;
          if (!seenPersons.has(ev.speakerHash)) {
            seenPersons.add(ev.speakerHash);
            state.runtime.storage.upsertPerson({
              personId: ev.speakerHash,
              privacyHash: ev.speakerHash,
              canonicalName: ev.speakerHash,
              profileJson: '{}',
              createdAt: ev.ts,
              updatedAt: ev.ts,
            });
          }

          // Check whether any detected structural outage overlaps right before this message
          let quotaOutageActive = false;
          let forcedCode = undefined;
          while (outagesRemaining.length > 0 && outagesRemaining[0].atMs <= ev.tsMs) {
            const out = outagesRemaining.shift()!;
            quotaOutageActive = true;
            forcedCode = out.outcomeCode;
          }

          await processSandboxTurn(state, {
            turnNo,
            tsIso: ev.ts,
            audienceId,
            fieldType: 'public_group',
            personId: ev.speakerHash,
            sessionId,
            userText: ev.text,
            directMentioned: ev.mentionsBot,
            quotedReplyToRole: ev.replyToBot,
            hasTaskAnchor: ev.hasTaskAnchor,
            activeAudienceCount: Math.max(2, seenPersons.size),
            psiSensitivity: 1.0,
            socialActorExpectancy: 0.75,
            quotaOutageActive,
            forcedOutcomeCode: forcedCode,
            botPreRecordedReply: quotaOutageActive ? null : (botEventsBySeq.get(ev.seq) ?? null),
            llm,
          });

          if (turnNo % evolveEvery === 0 || turnNo === memberEvents.length) {
            await runSandboxEvolutionStep(state, {
              atTurn: turnNo,
              tsIso: ev.ts,
              audienceId,
              fieldType: 'public_group',
              personId: null,
              llm,
            });
          }
        }

        const summary = await finalizeSandboxOutputs(state, {
          kind: 'shadow_replay',
          outDir: opts.outDir,
          extraLines: [
            `- **Cleaning Stats**: raw=${cleanRes.stats.rawCount}, droppedNoise=${cleanRes.stats.droppedNoiseCount}, anonymizedUsers=${cleanRes.stats.anonymizedUsersCount}, detectedOutages=${cleanRes.stats.structuralMissingCount}`,
          ],
        });

        return { summary, cleaningStats: cleanRes.stats };
      } finally {
        state.runtime.close();
      }
    },
  );
}
