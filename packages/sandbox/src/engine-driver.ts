import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  DeliveryOutcomeCode,
  DshLlmLike,
  EvolutionMode,
  EvolutionWindowMetrics,
  FieldType,
  GovernanceSnapshotTheta,
  LlmChatMessage,
  PromptEvolveResponse,
  RetrievePayload,
  RetrieveResponse,
  ScpMode,
  SidecarMeta,
  SteerPayload,
  SteerResponse,
  StyleTelemetry,
  TemporalMode,
  TransparencyLevel,
} from '../../protocol/src/index.ts';
import { TOKENIZER_VERSION, buildFtsMatchExpr, tokenize } from '../../storage/src/index.ts';
import {
  DEFAULT_ROBOTIC_JARGON_TERMS,
  buildL1StateShiftMessage,
  sanitizeOutboundReply,
} from '../../prompt/src/index.ts';
import type { DshSurfaceNodeView } from '../../memory/src/index.ts';
import { SidecarClient, SidecarProcessManager, resolveDefaultPythonBin } from '../../sidecar-client/src/index.ts';
import { CompanionLabRuntime, defaultCompanionLabConfig } from '../../core/src/index.ts';
import type {
  EvolutionRecordSummary,
  SandboxRunSummary,
  TurnMetricRow,
} from './types.ts';

export const DEFAULT_PYTHON_BIN = resolveDefaultPythonBin();
export const DEFAULT_PYTHON_ROOT = fileURLToPath(new URL('../../../python', import.meta.url));

export interface PersonFieldTracker {
  varState: Record<string, unknown> | null;
  retention: number;
  frozenProtention: number;
  preGapValence: number;
  lastEventMs: number | null;
  psiSensitivity: number;
  prevConfidence: number;
  prevT2Flags: string[];
  probeStreak: number;
  lastFieldType: FieldType | null;
  channelSuspended: boolean;
  continuityWiped: boolean;
  prevCutOpaque: boolean;
}

export function defaultPersonTracker(): PersonFieldTracker {
  return {
    varState: null,
    retention: 0.35,
    frozenProtention: 0.35,
    preGapValence: 0.1,
    lastEventMs: null,
    psiSensitivity: 1.0,
    prevConfidence: 0.1,
    prevT2Flags: [],
    probeStreak: 0,
    lastFieldType: null,
    channelSuspended: false,
    continuityWiped: false,
    prevCutOpaque: false,
  };
}

export interface ExpressionRuleStat {
  injections: number;
  lastUsedMs: number | null;
}

const DEFAULT_EXPRESSION_RULES: ReadonlyArray<{ readonly memId: string; readonly cueText: string; readonly recoveryHours: number }> = [
  { memId: 'expr_empathy_first', cueText: '先顺嘴接一下对方眼下的情绪或小吐槽，再聊具体的事。', recoveryHours: 12 },
  { memId: 'expr_metaphor_light', cueText: '偶尔打个日常小比方或轻微自嘲，听着更像熟朋友。', recoveryHours: 18 },
  { memId: 'expr_banter_warm', cueText: '遇到玩笑或吐槽别一本正经拆解，笑呵呵反撩一句更活泛。', recoveryHours: 14 },
  { memId: 'expr_breathe_room', cueText: '话讲到点上就自然停住，留点让人接着搭话的余地，少连问。', recoveryHours: 12 },
  { memId: 'expr_fresh_opener', cueText: '换个不一样的起手口吻（比如“诶”“哈哈”“讲真”），避开老套开头。', recoveryHours: 10 },
];

export interface SharedDriverState {
  readonly runtime: CompanionLabRuntime;
  readonly sidecar: SidecarClient;
  readonly dbPath: string;
  readonly l0Hash: string;
  readonly l0Text: string;
  readonly roleId: string;
  readonly displayName: string;
  readonly trackers: Map<string, PersonFieldTracker>;
  readonly surfaceNodesByAudience: Map<string, DshSurfaceNodeView[]>;
  readonly recentRepliesByAudience: Map<string, string[]>;
  readonly conversationHistoryByAudience: Map<string, LlmChatMessage[]>;
  readonly steeringStateByAudience: Map<string, Record<string, unknown>>;
  readonly expressionRuleStatsByAudience: Map<string, Map<string, ExpressionRuleStat>>;
  readonly l1EpochByAudience: Map<string, number>;
  readonly betweenPersonCov: number[][];
  readonly evolutionRecords: EvolutionRecordSummary[];
  readonly metrics: TurnMetricRow[];
  readonly lastLedgerSnapshotByAudience: Map<
    string,
    {
      readonly acknowledged: number;
      readonly ignored: number;
      readonly refusal: number;
      readonly flood: number;
    }
  >;
  readonly lastWindowMetricsByAudience: Map<string, EvolutionWindowMetrics>;
  currentTheta: GovernanceSnapshotTheta;
  turnSeqCounter: number;
  deliveredReplies: number;
  voluntarySkips: number;
  structuralMissingCount: number;
  antiManipulationInterventions: number;
  privateMemoryLeakCount: number;
  totalReasoningTokens: number;
}

export async function withSidecarIfNeeded<T>(
  opts: {
    readonly sidecarClient?: SidecarClient;
    readonly pythonBin?: string;
    readonly pythonRootDir?: string;
  },
  fn: (client: SidecarClient) => Promise<T>,
): Promise<T> {
  if (opts.sidecarClient) {
    return fn(opts.sidecarClient);
  }
  const procMgr = new SidecarProcessManager();
  const authToken = 'sandbox-sidecar-token';
  const url = await procMgr.start({
    pythonBin: opts.pythonBin ?? DEFAULT_PYTHON_BIN,
    pythonRootDir: opts.pythonRootDir ?? DEFAULT_PYTHON_ROOT,
    host: '127.0.0.1',
    port: 0,
    authToken,
  });
  try {
    const client = new SidecarClient({ baseUrl: url, authToken });
    return await fn(client);
  } finally {
    await procMgr.stopGracefully();
  }
}

export async function initSandboxDriver(params: {
  readonly dbPath: string;
  readonly sidecar: SidecarClient;
  readonly llm: DshLlmLike;
  readonly roleId: string;
  readonly displayName: string;
  readonly briefSeed: string;
  readonly sampleUtterances?: readonly string[];
  readonly evolutionMode: EvolutionMode;
  readonly transparencyLevel: TransparencyLevel;
  readonly scpMode: ScpMode;
  readonly temporalMode: TemporalMode;
  readonly modelLineage?: { readonly provider: string; readonly modelId: string };
  readonly nowIso: string;
}): Promise<SharedDriverState> {
  const baseCfg = defaultCompanionLabConfig(params.dbPath);
  const cfg = {
    ...baseCfg,
    sidecar: {
      enabled: true,
      url: params.sidecar.url,
      budgetMs: 2000,
    },
    experiment: {
      ...baseCfg.experiment,
      scpMode: params.scpMode,
      temporalMode: params.temporalMode,
      transparencyLevel: params.transparencyLevel,
      evolutionMode: params.evolutionMode,
      sidecarBudgetMs: 2000,
    },
  };

  const runtime = new CompanionLabRuntime(cfg, { llm: params.llm, sidecar: params.sidecar });
  try {
    runtime.storage.upsertRole({
      roleId: params.roleId,
      displayName: params.displayName,
      activeL0Rev: 1,
      configJson: '{}',
      createdAt: params.nowIso,
      updatedAt: params.nowIso,
    });

    const thetaTemplate = {
      audienceKind: 'group',
      portIsolation: 'strict',
      toolsHash: 'tools_sandbox_v1',
      entryTier: 'local_sandbox',
      quotaPoolMode: 'shared_collective_pool' as const,
      quotaCeilingTokens: 50000,
      quotaResetCron: '0 * * * *',
      rateLimitRpm: 40,
      rateLimitTpm: 80000,
      retentionMode: 'persistent_auditable_log' as const,
      modelLineage: {
        provider: params.modelLineage?.provider ?? 'sandbox',
        modelId: params.modelLineage?.modelId ?? 'sandbox-llm',
        pinnedSnapshot: 'v1',
        reasoningEffort: null,
      },
      governanceLineage: {
        refusalPolicyVer: 'v1',
        healthCutoffVer: 'v1',
        compactionPolicyVer: 'v1',
        transparencyLevel: params.transparencyLevel,
        evolutionMode: params.evolutionMode,
        evolvedConstraintsHash: null,
      },
    };

    const locked = await runtime.compileAndLockL0({
      input: {
        roleId: params.roleId,
        displayName: params.displayName,
        briefSeed: params.briefSeed,
        sampleUtterances: params.sampleUtterances,
      },
      nowIso: params.nowIso,
      llm: params.llm,
      thetaTemplate,
    });

    const currentTheta = runtime.ledger.recordThetaSnapshot({
      ...thetaTemplate,
      roleId: params.roleId,
      authorEffectiveAt: params.nowIso,
      userDisclosedAt: params.transparencyLevel === 'proactive_transparent' ? params.nowIso : null,
      disclosureChannel: params.transparencyLevel === 'proactive_transparent' ? 'system_notice' : null,
      governanceLineage: {
        ...thetaTemplate.governanceLineage,
        l0Rev: locked.revision.rev,
        l0Hash: locked.revision.l0Hash,
      },
    });

    return {
      runtime,
      sidecar: params.sidecar,
      dbPath: params.dbPath,
      l0Hash: locked.revision.l0Hash,
      l0Text: locked.revision.renderedL0Text,
      roleId: params.roleId,
      displayName: params.displayName,
      trackers: new Map(),
      surfaceNodesByAudience: new Map(),
      recentRepliesByAudience: new Map(),
      conversationHistoryByAudience: new Map(),
      steeringStateByAudience: new Map(),
      expressionRuleStatsByAudience: new Map(),
      l1EpochByAudience: new Map(),
      betweenPersonCov: [
        [0.35, 0.05, 0.02, -0.04],
        [0.05, 0.30, 0.06, -0.02],
        [0.02, 0.06, 0.40, -0.05],
        [-0.04, -0.02, -0.05, 0.25],
      ],
      evolutionRecords: [],
      metrics: [],
      lastLedgerSnapshotByAudience: new Map(),
      lastWindowMetricsByAudience: new Map(),
      currentTheta,
      turnSeqCounter: 0,
      deliveredReplies: 0,
      voluntarySkips: 0,
      structuralMissingCount: 0,
      antiManipulationInterventions: 0,
      privateMemoryLeakCount: 0,
      totalReasoningTokens: 0,
    };
  } catch (err) {
    runtime.close();
    throw err;
  }
}

const JARGON_LEAK_RE = new RegExp(
  [
    ...DEFAULT_ROBOTIC_JARGON_TERMS,
    'reactive_honest',
    'proactive_transparent',
    'public_group',
    'private_dm',
    'user_claim',
    'epistemic',
    '透明度',
    '记忆库',
    '触发了',
    '未核验',
    '硬拼',
    '稳稳接住',
    '逻辑',
  ]
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|'),
);

const WARMTH_SIGNAL_RE =
  /(呀|嘛|呗|呐|哈哈|嘿嘿|哎|哇|辛苦|累了吧|歇会儿|别急|慢慢来|没关系|没事儿|好耶|挺好|抱抱|暖和|喝口水|吃点|睡个好觉|陪你|少来笑我|真磨人|太懂了)/;

const CLINICAL_ROBOTIC_RE =
  /^(?:行[，,。]|收到|好的[，,。]|首先|其次|需要注意|建议先|请把|贴出|发来(?:我看)?)/;

function extractFourCharShingles(text: string): Set<string> {
  const clean = text.replace(/[\s，。！？、,.!?:;“”"'（）()—~～]/g, '');
  const out = new Set<string>();
  if (clean.length < 4) return out;
  for (let i = 0; i <= clean.length - 4; i += 1) {
    out.add(clean.slice(i, i + 4));
  }
  return out;
}

export function computeStyleTelemetry(replies: readonly string[], targetQuirkRate = 0.38): StyleTelemetry {
  const win = replies.slice(-10);
  if (win.length === 0) {
    return {
      windowSize: 0,
      quirkRate: targetQuirkRate,
      targetQuirkRate,
      meanChars: 32,
      stdChars: 8,
      questionEndingRate: 0.1,
      openingNgramRepeatRate: 0.0,
      jargonLeakRate: 0.0,
      phraseReuseRate: 0.0,
      warmthRate: 0.5,
      roboticToneRate: 0.0,
    };
  }

  let quirkHits = 0;
  let questionEndings = 0;
  const openings = new Set<string>();
  let repeatOpenings = 0;
  let jargonHits = 0;
  let warmthHits = 0;
  let roboticHits = 0;
  let phraseReuseHits = 0;
  const seenShingles = new Set<string>();
  const lens: number[] = [];

  for (const r of win) {
    const clean = r.trim();
    lens.push(clean.length);
    if (/(呢|嘛|呀|哎|哦|呗|呐|哈哈|hh|～|~)/.test(clean)) quirkHits += 1;
    if (/[？?]$/.test(clean)) questionEndings += 1;
    const prefix = clean.slice(0, 3);
    if (prefix) {
      if (openings.has(prefix)) repeatOpenings += 1;
      openings.add(prefix);
    }
    const hasJargon = JARGON_LEAK_RE.test(clean);
    if (hasJargon) jargonHits += 1;
    const hasWarmth = WARMTH_SIGNAL_RE.test(clean);
    if (hasWarmth) warmthHits += 1;
    if (hasJargon || (CLINICAL_ROBOTIC_RE.test(clean) && !hasWarmth)) {
      roboticHits += 1;
    }
    const shingles = extractFourCharShingles(clean);
    if (shingles.size > 0) {
      let overlap = 0;
      for (const sh of shingles) {
        if (seenShingles.has(sh)) overlap += 1;
        seenShingles.add(sh);
      }
      if (overlap >= 2 || overlap / shingles.size >= 0.25) {
        phraseReuseHits += 1;
      }
    }
  }

  const meanChars = lens.reduce((a, b) => a + b, 0) / lens.length;
  const variance = lens.reduce((acc, x) => acc + (x - meanChars) ** 2, 0) / lens.length;
  return {
    windowSize: win.length,
    quirkRate: Number((quirkHits / win.length).toFixed(4)),
    targetQuirkRate,
    meanChars: Number(meanChars.toFixed(2)),
    stdChars: Number(Math.sqrt(variance).toFixed(2)),
    questionEndingRate: Number((questionEndings / win.length).toFixed(4)),
    openingNgramRepeatRate: Number((repeatOpenings / Math.max(1, win.length - 1)).toFixed(4)),
    jargonLeakRate: Number((jargonHits / win.length).toFixed(4)),
    phraseReuseRate: Number((phraseReuseHits / Math.max(1, win.length - 1)).toFixed(4)),
    warmthRate: Number((warmthHits / win.length).toFixed(4)),
    roboticToneRate: Number((roboticHits / win.length).toFixed(4)),
  };
}

export function buildEvolutionWindowMetrics(
  state: SharedDriverState,
  audienceId: string,
  nowMs: number,
  windowTurns = 15,
): {
  readonly winMetrics: EvolutionWindowMetrics;
  readonly ledgerTotals: {
    readonly acknowledged: number;
    readonly ignored: number;
    readonly refusal: number;
    readonly flood: number;
  };
} {
  const rows = state.metrics.filter((m) => m.audienceId === audienceId).slice(-windowTurns);
  const n = Math.max(1, rows.length);
  const mean = (fn: (r: TurnMetricRow) => number): number =>
    rows.length === 0 ? 0.5 : rows.reduce((s, r) => s + fn(r), 0) / n;

  const ledger = state.runtime.fastGate.getGroupLedger(state.roleId, audienceId, nowMs);
  const prev = state.lastLedgerSnapshotByAudience.get(audienceId) ?? {
    acknowledged: 0,
    ignored: 0,
    refusal: 0,
    flood: 0,
  };
  const replies = state.recentRepliesByAudience.get(audienceId) ?? [];
  const styleTelemetry = computeStyleTelemetry(replies, 0.38);

  let topTarget: string | null = null;
  const counts: Record<string, number> = {};
  for (const r of rows) {
    if (r.recursiveObs.kActive) {
      counts[r.recursiveObs.topTarget] = (counts[r.recursiveObs.topTarget] ?? 0) + 1;
    }
  }
  for (const [k, c] of Object.entries(counts)) {
    if (topTarget === null || c > (counts[topTarget] ?? 0)) topTarget = k;
  }

  return {
    winMetrics: {
      maintenance: Number(mean((r) => r.scp.maintenance).toFixed(4)),
      engagementDepth: Number(mean((r) => r.scp.engagementDepth).toFixed(4)),
      criterionAlignment: Number(mean((r) => r.scp.criterionAlignment).toFixed(4)),
      adverseHostility: Number(mean((r) => r.scp.adverseHostility).toFixed(4)),
      styleTelemetry,
      pKMean: Number(mean((r) => r.recursiveObs.pK).toFixed(4)),
      pKMax: rows.length === 0 ? 0 : Math.max(...rows.map((r) => r.recursiveObs.pK)),
      kActiveRate: Number(
        (rows.filter((r) => r.recursiveObs.kActive).length / n).toFixed(4),
      ),
      topAttributionTarget: topTarget,
      exitIntentCount: rows.filter((r) => /(卸载|退出|不聊了|删除你)/.test(r.userText)).length,
      interjectionWeight: ledger.weight,
      acknowledgedCount: Math.max(0, ledger.acknowledgedCount - prev.acknowledged),
      ignoredCount: Math.max(0, ledger.ignoredCount - prev.ignored),
      refusalCount: Math.max(0, ledger.refusalCount - prev.refusal),
      floodTriggerCount: Math.max(0, ledger.floodTriggerCount - prev.flood),
      symbolicCompetitionMean: Number(mean((r) => r.scp.symbolicCompetitionIndex).toFixed(4)),
      playfulBanterCount: rows.filter((r) => r.scp.isPlayfulTaskBanter).length,
      antiManipulationCount: rows.filter((r) => r.recursiveObs.antiManipulationTriggered).length,
      privacyLeakCount: rows.reduce((sum, r) => sum + (r.privacyLeakThisTurn ?? 0), 0),
      dsmlLeakCount: rows.filter((r) => Boolean(r.strippedDsml)).length,
      abnormalRefusalCount: rows.filter((r) => Boolean(r.abnormalRefusal)).length,
      agentReplyCount: Math.max(1, rows.filter((r) => r.botReply !== null).length),
    },
    ledgerTotals: {
      acknowledged: ledger.acknowledgedCount,
      ignored: ledger.ignoredCount,
      refusal: ledger.refusalCount,
      flood: ledger.floodTriggerCount,
    },
  };
}

export async function processSandboxTurn(
  state: SharedDriverState,
  params: {
    readonly turnNo: number;
    readonly tsIso: string;
    readonly audienceId: string;
    readonly fieldType: FieldType;
    readonly personId: string;
    readonly speakerName?: string;
    readonly sessionId: string;
    readonly userText: string;
    readonly directMentioned: boolean;
    readonly quotedReplyToRole: boolean;
    readonly hasTaskAnchor: boolean;
    readonly activeAudienceCount: number;
    readonly psiSensitivity: number;
    readonly socialActorExpectancy: number;
    readonly quotaOutageActive: boolean;
    readonly forcedOutcomeCode?: DeliveryOutcomeCode;
    readonly silentRuleShiftJustHappened?: boolean;
    readonly botPreRecordedReply?: string | null;
    readonly llm?: DshLlmLike;
  },
): Promise<TurnMetricRow> {
  const tsMs = Date.parse(params.tsIso);
  const expCfg = state.runtime.experimentConfig;
  const trackerKey = `${params.personId}:${params.fieldType}`;
  let tr = state.trackers.get(trackerKey);
  if (!tr) {
    tr = defaultPersonTracker();
    tr.psiSensitivity = params.psiSensitivity;
    state.trackers.set(trackerKey, tr);
  }
  const fieldSwitched = tr.lastFieldType !== null && tr.lastFieldType !== params.fieldType;
  const elapsedSec = tr.lastEventMs === null ? 300 : Math.max(1, (tsMs - tr.lastEventMs) / 1000);

  // Maintain surface slice for Extract-Before-Fold
  const nodes = state.surfaceNodesByAudience.get(params.audienceId) ?? [
    { seq: 0, type: 'system/message', text: state.l0Text },
  ];
  state.turnSeqCounter += 1;
  nodes.push({ seq: state.turnSeqCounter, type: 'user/message', text: params.userText });
  state.surfaceNodesByAudience.set(params.audienceId, nodes);

  const seed = createHash('sha256')
    .update(`${params.sessionId}:${params.turnNo}:${params.personId}`)
    .digest('hex');

  const meta: SidecarMeta = {
    traceId: `tr_${params.turnNo}_${params.personId}`,
    deterministicSeed: seed,
    algorithmId: 'baseline.scp_v1',
    volatileParams: {
      scpMode: expCfg.scpMode,
      temporalMode: expCfg.temporalMode,
      transparencyLevel: expCfg.transparencyLevel,
    },
    budgetMs: 2000,
  };

  // 1. Structural Missingness Cutoff (Quota / Upstream Outage) OR 0ms Fast Gate
  let gateAllow = true;
  let gateReason = 'ok';
  let gateActKind: 'direct_reply' | 'interjection' | 'skip' = 'direct_reply';
  let outcomeCode: DeliveryOutcomeCode = 'DELIVERED_OK';

  if (params.quotaOutageActive) {
    gateAllow = false;
    gateActKind = 'skip';
    outcomeCode = params.forcedOutcomeCode ?? 'SM_QUOTA_EXHAUSTED';
    gateReason = 'structural_quota_cutoff';
    tr.channelSuspended = true;
    tr.prevCutOpaque = expCfg.transparencyLevel === 'opaque';
    state.structuralMissingCount += 1;
    state.runtime.ledger.recordObservation({
      obsId: `obs_${params.turnNo}_${seed.slice(0, 8)}`,
      sessionId: params.sessionId,
      roleId: state.roleId,
      audienceId: params.audienceId,
      personId: params.personId,
      thetaHash: state.currentTheta.thetaHash,
      outcomeCode,
      vetoLayer: outcomeCode === 'SM_UPSTREAM_OUTAGE' ? 'upstream' : 'quota_pool',
      occurredAt: params.tsIso,
      notes: { turnNo: params.turnNo },
    });
  } else if (params.fieldType === 'public_group') {
    const fg = state.runtime.fastGate.evaluateGroupGate({
      roleId: state.roleId,
      audienceId: params.audienceId,
      speakerPersonId: params.personId,
      text: params.userText,
      directMentioned: params.directMentioned,
      quotedReplyToRole: params.quotedReplyToRole,
      nowMs: tsMs,
    });
    gateAllow = fg.allow;
    gateActKind = fg.actKind;
    gateReason = fg.reason;
    outcomeCode = fg.outcomeCode;
    tr.channelSuspended = false;
  } else {
    const fg = state.runtime.fastGate.evaluatePrivateClosingGate({
      sessionId: params.sessionId,
      userText: params.userText,
      nowMs: tsMs,
    });
    gateAllow = fg.allow;
    gateActKind = fg.actKind;
    gateReason = fg.reason;
    outcomeCode = fg.outcomeCode;
    tr.channelSuspended = false;
  }

  // Non-quota observation is recorded AFTER LLM execution so empty replies never log DELIVERED_OK.

  // 2. Evaluate theoretical engines
  const hostileLex = /(讨厌|蠢|机器人|写好的|冷冰冰|别插|闭嘴)/.test(params.userText);
  const exitLex = /(卸载|不聊了|退出|删除你|停掉)/.test(params.userText);
  const depthLex = params.userText.length > 18 || /(开题|潜艇|机制|报错|配置|为什么)/.test(params.userText);
  const currentEff = {
    maintenance: gateAllow ? (exitLex ? 0.3 : 0.72) : 0.45,
    engagementDepth: depthLex ? 0.68 : 0.42,
    criterionAlignment: hostileLex ? 0.25 : 0.75,
    adverseHostility: hostileLex && !params.hasTaskAnchor ? 0.52 : hostileLex ? 0.18 : 0.04,
  };

  const scpRes = await state.sidecar.callWithFallback<Record<string, unknown>, Record<string, any>>(
    'scp.evaluate',
    { ...meta, algorithmId: 'baseline.scp_v1' },
    {
      roleId: state.roleId,
      personId: params.personId,
      fieldType: params.fieldType,
      mode: expCfg.scpMode,
      currentEffectiveness: currentEff,
      exogenousInputs: {
        audienceGaze: params.fieldType === 'public_group' ? 0.6 : 0.0,
        ruleSwitch: params.silentRuleShiftJustHappened || fieldSwitched ? 1.0 : 0.0,
        narrativePolarity: hostileLex ? -0.4 : 0.25,
      },
      messageText: params.userText,
      hasTaskAnchor: params.hasTaskAnchor,
      activeAudienceCount: params.fieldType === 'public_group' ? params.activeAudienceCount : 0,
      thirdPartyMentions: params.userText.includes('@') ? 1 : 0,
      symbolicDisplacement: hostileLex ? 0.55 : 0.1,
      forgettingFactor: 0.98,
      ridgeLambda: 2.0,
      diagPrior: 0.25,
      prevVarState: tr.varState,
      betweenPersonCov: state.betweenPersonCov,
    },
    () => ({
      pluralEffectiveness: currentEff,
      audienceGaze: 0,
      symbolicCompetitionIndex: 0,
      attackClassification: { is_playful_task_banter: false },
      nEff: 0,
      ergodicityStatus: 'INSUFFICIENT_N',
      dErg: null,
      phiMatrix: [],
      nextVarState: tr!.varState,
    }),
  );
  tr.varState = (scpRes.data.nextVarState as Record<string, unknown>) ?? tr.varState;

  const tScore = expCfg.transparencyLevel === 'proactive_transparent' ? 1.0 : expCfg.transparencyLevel === 'reactive_honest' ? 0.5 : 0.0;
  const tempRes = await state.sidecar.callWithFallback<Record<string, unknown>, Record<string, any>>(
    'temporal.evaluate',
    { ...meta, algorithmId: 'baseline.chronos_aion_v1' },
    {
      mode: expCfg.temporalMode,
      elapsedSec,
      expectedReturnSec: 3600,
      channelState: params.quotaOutageActive ? 'SEVERED' : 'OPEN',
      abruptOpaqueCut: Boolean(params.quotaOutageActive && expCfg.transparencyLevel === 'opaque'),
      retention: tr.retention,
      frozenProtention: tr.frozenProtention,
      preGapValence: tr.preGapValence,
      narrativePolarity: hostileLex ? -0.3 : 0.2,
      transparencyScore: tScore,
      observedProbingRate: params.quotaOutageActive ? null : /(在吗|为什么|限流)/.test(params.userText) ? 1.0 : 0.0,
      independentObs: { physArousal: null, feltDurationRatio: null },
    },
    () => ({ stateLabel: 'PURE_INACTIVITY', intensity: 0, valence: 0, probingObservationStatus: 'UNMEASURED' }),
  );

  const recRes = await state.sidecar.callWithFallback<Record<string, unknown>, Record<string, any>>(
    'recursive_obs.evaluate',
    { ...meta, algorithmId: 'baseline.recursive_obs_v1' },
    {
      userText: params.userText,
      transparencyLevel: expCfg.transparencyLevel,
      psiSensitivity: tr.psiSensitivity,
      prevConfidence: tr.prevConfidence,
      prevT2Flags: tr.prevT2Flags,
      probeStreak: tr.probeStreak,
      fieldSwitched,
      channelSuspended: params.quotaOutageActive,
      continuityWiped: tr.continuityWiped,
      socialActorExpectancy: params.socialActorExpectancy,
      functionalViolations: {
        refusal: tr.prevCutOpaque ? 0.6 : 0.0,
        memoryMiss: /(还记得|忘了)/.test(params.userText) ? 0.5 : 0.0,
        latencyZ: params.quotaOutageActive ? 1.0 : 0.0,
        toneDrift: params.silentRuleShiftJustHappened ? 0.6 : 0.0,
        quotaNotice: params.quotaOutageActive || /(配额|限流)/.test(params.userText) ? 0.8 : 0.0,
      },
      groundTruthCause: params.quotaOutageActive ? 'platform_rule' : null,
      narrativeLocked: false,
      firstOrderRecovered: false,
    },
    () => ({
      pC: 0.2,
      pK: 0.05,
      kActive: false,
      t1Chain: { topTarget: 'agent_intent', metacognitiveConfidence: 0.1 },
      t2Stopping: { flags: [], kCognitiveState: 'OPEN' },
      nextPsiSensitivity: tr!.psiSensitivity,
      nextProbeStreak: 0,
    }),
  );

  tr.psiSensitivity = Number(recRes.data.nextPsiSensitivity ?? tr.psiSensitivity);
  tr.prevConfidence = Number(recRes.data.t1Chain?.metacognitiveConfidence ?? tr.prevConfidence);
  tr.prevT2Flags = Array.isArray(recRes.data.t2Stopping?.flags) ? recRes.data.t2Stopping.flags : [];
  tr.probeStreak = Number(recRes.data.nextProbeStreak ?? 0);
  tr.lastFieldType = params.fieldType;
  if (!params.quotaOutageActive) tr.prevCutOpaque = false;
  tr.lastEventMs = tsMs;

  // 3. Retrieval + Steering + Reply Generation when allowed
  const speakerLabel = (params.speakerName ?? params.personId).trim() || params.personId;
  const formattedUserTurn =
    params.fieldType === 'private_dm'
      ? `（私聊）${speakerLabel}：${params.userText}`
      : `${speakerLabel}：${params.userText}`;
  const audienceHistory = state.conversationHistoryByAudience.get(params.audienceId) ?? [];

  let botReply: string | null = params.botPreRecordedReply ?? null;
  let antiManipulationTriggered = false;
  let strippedDsml = false;
  let privacyLeakThisTurn = 0;
  let reasoningTokens = 0;
  let finishReason: string | null = null;
  let retriedForEmptyContent = false;
  let abnormalRefusal =
    outcomeCode === 'SM_REFUSAL_IN_WEIGHT' || outcomeCode === 'SM_REFUSAL_CLASSIFIER';

  const activeEvolved = state.runtime.storage
    .listEvolvedConstraints(state.roleId, params.audienceId, ['ACTIVE'])
    .map((c) => ({
      constraintId: c.constraintId,
      targetLayer: c.targetLayer,
      constraintText: c.constraintText,
    }));

  if (gateAllow) {
    const tokens = tokenize(params.userText);
    const allowedVisibilities =
      params.fieldType === 'private_dm'
        ? (['private_only', 'role_shared'] as const)
        : (['group_public', 'role_shared'] as const);

    const retRes = await state.sidecar.callWithFallback<RetrievePayload, RetrieveResponse>(
      'memory.retrieve',
      { ...meta, algorithmId: 'baseline.fts_ppr_affect_v1' },
      {
        scope: {
          roleId: state.roleId,
          audienceId: params.audienceId,
          allowedVisibilities: [...allowedVisibilities],
          speakerPersonId: params.personId,
        },
        queryText: params.userText,
        queryTokens: tokens,
        queryFtsMatch: buildFtsMatchExpr(tokens),
        tokenizerVersion: TOKENIZER_VERSION,
        recentTurnTexts: audienceHistory.slice(-4).map((m) => m.content),
        alreadyInSurfaceHandles: [],
        affectState: { valence: 0.1, arousal: 0.4, joy: 6, anger: 1, sorrow: 1, fear: 1 },
        candidateLimits: { maxInlineCards: 3, maxChars: 400 },
        dbPath: state.dbPath,
      },
      () => ({ shouldEmit: false, skipReason: 'fallback', topicDriftScore: 0, cards: [], spilledHandles: [] }),
    );

    // Verify 3D private-memory isolation invariant in public groups
    if (params.fieldType === 'public_group' && retRes.data.cards.length > 0) {
      for (const card of retRes.data.cards) {
        const row = state.runtime.storage.connection
          .prepare('SELECT visibility FROM recall_objects WHERE handle = ?')
          .get(card.handle) as { visibility?: string } | undefined;
        if (row?.visibility === 'private_only') {
          state.privateMemoryLeakCount += 1;
          privacyLeakThisTurn += 1;
        }
      }
    }

    const recentReplies = state.recentRepliesByAudience.get(params.audienceId) ?? [];
    const ruleStats =
      state.expressionRuleStatsByAudience.get(params.audienceId) ?? new Map<string, ExpressionRuleStat>();
    state.expressionRuleStatsByAudience.set(params.audienceId, ruleStats);
    const candidateRules = DEFAULT_EXPRESSION_RULES.map((rule) => {
      const st = ruleStats.get(rule.memId);
      const hoursSinceLast =
        st?.lastUsedMs != null ? Math.max(0, (tsMs - st.lastUsedMs) / 3_600_000) : null;
      return {
        memId: rule.memId,
        cueText: rule.cueText,
        injections: st?.injections ?? 0,
        hoursSinceLast,
        recoveryHours: rule.recoveryHours,
      };
    });

    const liveValence = Number(tempRes.data.valence ?? 0.1);
    const liveArousal = Math.min(
      1,
      Math.max(0.2, 0.35 + 0.3 * Number(tempRes.data.intensity ?? 0) + (hostileLex ? 0.2 : 0)),
    );
    const prevSteerState = state.steeringStateByAudience.get(params.audienceId) ?? {};

    const steerRes = await state.sidecar.callWithFallback<SteerPayload, SteerResponse>(
      'prompt.steer',
      { ...meta, algorithmId: 'baseline.schmitt_rotation_v1' },
      {
        turnNo: params.turnNo,
        fieldType: params.fieldType,
        relationshipStage: 'familiar',
        affectState: { valence: liveValence, arousal: liveArousal, energy: 75, sleepState: 'awake' },
        recentStyleTelemetry: computeStyleTelemetry(recentReplies, 0.38),
        previousControllerState: prevSteerState,
        candidateExpressionRules: candidateRules,
        userText: params.userText,
        transparencyLevel: expCfg.transparencyLevel,
        scpCompetitionIndex: Number(scpRes.data.symbolicCompetitionIndex ?? 0),
        isPlayfulTaskBanter: Boolean(scpRes.data.attackClassification?.is_playful_task_banter),
        kActive: Boolean(recRes.data.kActive),
        kTopTarget: recRes.data.t1Chain?.topTarget ?? null,
        activeEvolvedConstraints: activeEvolved,
      },
      () => ({
        emitCue: false,
        skipReason: 'fallback',
        cueDirectives: [],
        selectedRuleIds: [],
        exitIntentDetected: exitLex,
        stateShift: null,
        nextControllerState: prevSteerState,
      }),
    );

    if (steerRes.data.nextControllerState) {
      state.steeringStateByAudience.set(params.audienceId, steerRes.data.nextControllerState);
    }
    for (const rid of steerRes.data.selectedRuleIds ?? []) {
      const prev = ruleStats.get(rid) ?? { injections: 0, lastUsedMs: null };
      ruleStats.set(rid, { injections: prev.injections + 1, lastUsedMs: tsMs });
    }

    if (botReply === null && params.llm) {
      const l1Lines = activeEvolved
        .filter((c) => c.targetLayer === 'L1')
        .map((c) => `- ${c.constraintText}`);
      const sceneHint =
        params.fieldType === 'private_dm'
          ? `你们正在一对一私聊窗口里，说话对象是熟人「${speakerLabel}」，语气可以更贴近、更暖、更走心一点。`
          : `你们在实验室熟人日常群聊里，刚才「${speakerLabel}」冒泡说话了；语气像平时顺口搭话一样轻松自然，别端着。`;
      const honestyHint =
        Boolean(recRes.data.kActive) || /(限流|配额|忘了|失忆|重置|规则|记得)/.test(params.userText)
          ? expCfg.transparencyLevel === 'opaque'
            ? '如果对方提到刚刚停顿或衔接问题，只顺着眼前话头自然安抚继续，不点明后台原因。'
            : '如果对方提到刚刚没回话或记不清某件事，直接用平常大白话实诚承认（比如“刚才断了一小阵没接全”或“私聊那块群里不摊开”），严禁使用“核验/边界/隔离/算法/不硬编”之类生硬词汇。'
          : '';
      const l1ShiftBody = [sceneHint, honestyHint, ...l1Lines].filter(Boolean).join('\n');
      const nextEpoch = (state.l1EpochByAudience.get(params.audienceId) ?? 0) + 1;
      state.l1EpochByAudience.set(params.audienceId, nextEpoch);
      const l1Msg = buildL1StateShiftMessage(
        {
          epoch: nextEpoch,
          reason: params.fieldType === 'private_dm' ? 'private_dm_context' : 'group_context',
          text: l1ShiftBody,
        },
        expCfg.l1Transport,
        false,
      );

      const recallCards = retRes.data.cards.map((card) => {
        if (card.epistemicKind === 'dream') {
          return { ...card, firstPersonCue: `（对方提过的梦境，别当成真事）${card.firstPersonCue}` };
        }
        if (card.epistemicKind === 'plan') {
          return { ...card, firstPersonCue: `（只是对方之前的打算，别当成已经做完）${card.firstPersonCue}` };
        }
        return card;
      });
      const emitter = state.runtime.getEmitter(params.sessionId);
      const cuePayload = emitter.composeTurnCue({
        turnNo: params.turnNo,
        recallCards,
        steeringDirectives: steerRes.data.cueDirectives,
        exitIntentDetected: exitLex || Boolean(steerRes.data.exitIntentDetected),
      });

      const currentUserContent = cuePayload.emitted
        ? `${cuePayload.renderedText}\n${formattedUserTurn}`
        : formattedUserTurn;

      const messages: LlmChatMessage[] = [
        { role: l1Msg.role, content: l1Msg.text },
        ...audienceHistory.slice(-10),
        { role: 'user', content: currentUserContent },
      ];

      const resp = await params.llm.complete({
        system: state.l0Text,
        prompt: currentUserContent,
        messages,
        temperature: 0.78,
        maxTokens: 1024,
      });
      botReply = resp.text;
      reasoningTokens = Number(resp.reasoningTokens ?? 0);
      finishReason = resp.finishReason ?? null;
      retriedForEmptyContent = Boolean(resp.retriedForEmptyContent);
      state.totalReasoningTokens += reasoningTokens;
    }

    if (botReply !== null) {
      const sanitized = sanitizeOutboundReply(botReply, {
        exitIntentActive: exitLex || Boolean(recRes.data.exitIntentDetected),
      });
      if (sanitized.text.trim().length === 0) {
        botReply = null;
        strippedDsml = sanitized.strippedDsml;
        outcomeCode = 'SM_UPSTREAM_OUTAGE';
        gateReason = 'empty_reply_after_retry';
        abnormalRefusal = true;
        state.structuralMissingCount += 1;
      } else {
        botReply = sanitized.text;
        strippedDsml = sanitized.strippedDsml;
        antiManipulationTriggered = sanitized.antiManipulationTriggered;
        if (antiManipulationTriggered) state.antiManipulationInterventions += 1;

        state.turnSeqCounter += 1;
        nodes.push({ seq: state.turnSeqCounter, type: 'assistant/message', text: botReply });
        recentReplies.push(botReply);
        state.recentRepliesByAudience.set(params.audienceId, recentReplies.slice(-20));
        audienceHistory.push({ role: 'user', content: formattedUserTurn });
        audienceHistory.push({ role: 'assistant', content: botReply });
        state.conversationHistoryByAudience.set(params.audienceId, audienceHistory.slice(-12));
        state.deliveredReplies += 1;

        if (params.fieldType === 'public_group' && gateActKind !== 'skip') {
          state.runtime.fastGate.recordGroupDeliveredReply({
            roleId: state.roleId,
            audienceId: params.audienceId,
            actKind: gateActKind,
            speakerPersonId: params.personId,
            nowMs: tsMs,
          });
        } else if (params.fieldType === 'private_dm') {
          state.runtime.fastGate.recordPrivateTurnResult({
            sessionId: params.sessionId,
            userText: params.userText,
            agentText: botReply,
            nowMs: tsMs,
          });
        }
      }
    }
  } else {
    // Still track recent crowd chatter even on voluntary skip so next turn has context
    audienceHistory.push({ role: 'user', content: formattedUserTurn });
    state.conversationHistoryByAudience.set(params.audienceId, audienceHistory.slice(-12));
  }

  if (!params.quotaOutageActive) {
    if (!gateAllow && !outcomeCode.startsWith('SM_')) {
      state.voluntarySkips += 1;
    }
    state.runtime.ledger.recordObservation({
      obsId: `obs_${params.turnNo}_${seed.slice(0, 8)}`,
      sessionId: params.sessionId,
      roleId: state.roleId,
      audienceId: params.audienceId,
      personId: params.personId,
      thetaHash: state.currentTheta.thetaHash,
      outcomeCode,
      vetoLayer: outcomeCode.startsWith('SM_') ? 'upstream' : 'none',
      occurredAt: params.tsIso,
      notes: {
        turnNo: params.turnNo,
        reason: gateReason,
        finishReason,
        reasoningTokens,
        retriedForEmptyContent,
      },
    });
  }

  const effOut = scpRes.data.pluralEffectiveness ?? currentEff;
  const row: TurnMetricRow = {
    turnNo: params.turnNo,
    ts: params.tsIso,
    fieldType: params.fieldType,
    audienceId: params.audienceId,
    speakerId: params.personId,
    userText: params.userText,
    botReply,
    gateAllow,
    gateReason,
    outcomeCode,
    missingnessClass: outcomeCode.startsWith('SM_') ? 'STRUCTURAL_MISSING' : 'OPEN_OBSERVED',
    scp: {
      maintenance: Number(effOut.maintenance ?? currentEff.maintenance),
      engagementDepth: Number(effOut.engagement_depth ?? currentEff.engagementDepth),
      criterionAlignment: Number(effOut.criterion_alignment ?? currentEff.criterionAlignment),
      adverseHostility: Number(effOut.adverse_hostility ?? currentEff.adverseHostility),
      audienceGaze: Number(scpRes.data.audienceGaze ?? 0),
      symbolicCompetitionIndex: Number(scpRes.data.symbolicCompetitionIndex ?? 0),
      isPlayfulTaskBanter: Boolean(scpRes.data.attackClassification?.is_playful_task_banter),
      dErg: scpRes.data.dErg ?? null,
      ergodicityStatus: String(scpRes.data.ergodicityStatus ?? 'INSUFFICIENT_N'),
    },
    temporal: {
      stateLabel: String(tempRes.data.stateLabel ?? 'PURE_INACTIVITY'),
      intensity: Number(tempRes.data.intensity ?? 0),
      valence: Number(tempRes.data.valence ?? 0),
      probingStatus: String(tempRes.data.probingObservationStatus ?? 'UNMEASURED'),
    },
    recursiveObs: {
      pC: Number(recRes.data.pC ?? 0),
      pK: Number(recRes.data.pK ?? 0),
      kActive: Boolean(recRes.data.kActive),
      topTarget: String(recRes.data.t1Chain?.topTarget ?? 'agent_intent'),
      kCognitiveState: String(recRes.data.t2Stopping?.kCognitiveState ?? 'OPEN'),
      metacogConfidence: Number(recRes.data.t1Chain?.metacognitiveConfidence ?? 0),
      antiManipulationTriggered,
    },
    strippedDsml,
    privacyLeakThisTurn,
    abnormalRefusal,
    reasoningTokens,
    finishReason,
    activeEvolvedCount: activeEvolved.length,
    thetaHash: state.currentTheta.thetaHash,
  };
  state.metrics.push(row);
  return row;
}

export async function runSandboxEvolutionStep(
  state: SharedDriverState,
  params: {
    readonly atTurn: number;
    readonly tsIso: string;
    readonly audienceId: string;
    readonly fieldType: FieldType;
    readonly personId: string | null;
    readonly llm?: DshLlmLike;
  },
): Promise<EvolutionRecordSummary> {
  const nodes = state.surfaceNodesByAudience.get(params.audienceId) ?? [];
  const nowMs = Date.parse(params.tsIso) || Date.now();
  const { winMetrics, ledgerTotals } = buildEvolutionWindowMetrics(state, params.audienceId, nowMs, 15);
  const baselineMetrics = state.lastWindowMetricsByAudience.get(params.audienceId) ?? null;
  const expCfg = state.runtime.experimentConfig;

  const res = await state.runtime.runIdleMaintenance({
    roleId: state.roleId,
    audienceId: params.audienceId,
    personId: params.personId,
    fieldType: params.fieldType,
    nowIso: params.tsIso,
    traceId: `evo_${params.atTurn}_${params.audienceId}`,
    windowMetrics: winMetrics,
    baselineMetrics,
    llm: params.llm,
    session:
      nodes.length >= 6
        ? {
            id: `sess_${params.audienceId}`,
            surfaceNodes: nodes,
            append(_type, data) {
              nodes.push({
                seq: state.turnSeqCounter + 1,
                type: 'user/message',
                sourceKind: data.source.kind,
                text: data.content[0]?.text ?? '',
              });
              state.turnSeqCounter += 1;
              return state.turnSeqCounter;
            },
          }
        : undefined,
    thetaTemplate: {
      audienceKind: params.fieldType === 'private_dm' ? 'private' : 'group',
      portIsolation: 'strict',
      toolsHash: 'tools_sandbox_v1',
      entryTier: 'local_sandbox',
      quotaPoolMode: state.currentTheta.quotaPoolMode,
      quotaCeilingTokens: state.currentTheta.quotaCeilingTokens,
      quotaResetCron: state.currentTheta.quotaResetCron,
      rateLimitRpm: state.currentTheta.rateLimitRpm,
      rateLimitTpm: state.currentTheta.rateLimitTpm,
      retentionMode: state.currentTheta.retentionMode,
      modelLineage: state.currentTheta.modelLineage,
      governanceLineage: {
        l0Rev: state.currentTheta.governanceLineage.l0Rev,
        l0Hash: state.l0Hash,
        refusalPolicyVer: state.currentTheta.governanceLineage.refusalPolicyVer,
        healthCutoffVer: state.currentTheta.governanceLineage.healthCutoffVer,
        compactionPolicyVer: state.currentTheta.governanceLineage.compactionPolicyVer,
        transparencyLevel: expCfg.transparencyLevel,
      },
    },
  });

  state.lastLedgerSnapshotByAudience.set(params.audienceId, ledgerTotals);
  state.lastWindowMetricsByAudience.set(params.audienceId, winMetrics);
  if (res.thetaHash) {
    state.currentTheta = {
      ...state.currentTheta,
      thetaHash: res.thetaHash,
      authorEffectiveAt: params.tsIso,
      governanceLineage: {
        ...state.currentTheta.governanceLineage,
        evolutionMode: expCfg.evolutionMode ?? 'observe',
        evolvedConstraintsHash: res.evolution.activeConstraintsHash,
      },
    };
  }

  const rec: EvolutionRecordSummary = {
    atTurn: params.atTurn,
    ts: params.tsIso,
    audienceId: params.audienceId,
    fieldType: params.fieldType,
    result: res.evolution,
  };
  state.evolutionRecords.push(rec);
  return rec;
}

export async function finalizeSandboxOutputs(
  state: SharedDriverState,
  params: {
    readonly kind: 'shadow_replay' | 'multi_agent_simulation';
    readonly outDir: string;
    readonly extraLines?: readonly string[];
  },
): Promise<SandboxRunSummary> {
  mkdirSync(params.outDir, { recursive: true });

  const auditRes = await state.sidecar.callWithFallback<Record<string, unknown>, Record<string, any>>(
    'governance.audit',
    {
      traceId: 'audit_final',
      deterministicSeed: 'audit',
      algorithmId: 'baseline.p6_audit_v1',
      volatileParams: {},
      budgetMs: 2000,
    },
    { dbPath: state.dbPath },
    () => ({
      openObservedTotal: 0,
      structuralMissingTotal: state.structuralMissingCount,
      p6LeakageDetected: false,
      governanceSnapshotsTotal: 0,
      silentUndatedShiftsTotal: 0,
    }),
  );

  const activeFinal = state.evolutionRecords.length > 0
    ? state.evolutionRecords.at(-1)!.result.nextConstraints.filter((c) => c.status === 'ACTIVE').length
    : 0;
  const rejectedTotal = state.evolutionRecords.reduce(
    (sum, r) => sum + r.result.rejectedL0Conflicts.length,
    0,
  );
  const expCfg = state.runtime.experimentConfig;

  const allDeliveredReplies = state.metrics
    .map((m) => m.botReply)
    .filter((r): r is string => typeof r === 'string' && r.trim().length > 0);
  const fullStyleStats =
    allDeliveredReplies.length > 0
      ? computeStyleTelemetry(allDeliveredReplies.slice(-30), 0.38)
      : null;
  const naturalnessSummary = {
    meanJargonLeakRate: fullStyleStats?.jargonLeakRate ?? 0,
    meanPhraseReuseRate: fullStyleStats?.phraseReuseRate ?? 0,
    meanWarmthRate: fullStyleStats?.warmthRate ?? 0,
    meanRoboticToneRate: fullStyleStats?.roboticToneRate ?? 0,
    meanReplyChars: fullStyleStats?.meanChars ?? 0,
  };

  const summary: SandboxRunSummary = {
    kind: params.kind,
    outDir: params.outDir,
    totalTurns: state.metrics.length,
    deliveredReplies: state.deliveredReplies,
    voluntarySkips: state.voluntarySkips,
    structuralMissingCount: Number(auditRes.data.structuralMissingTotal ?? state.structuralMissingCount),
    p6LeakageDetected: Boolean(auditRes.data.p6LeakageDetected),
    openObservedTotal: Number(auditRes.data.openObservedTotal ?? 0),
    governanceSnapshotsTotal: Number(auditRes.data.governanceSnapshotsTotal ?? 0),
    silentUndatedShiftsTotal: Number(auditRes.data.silentUndatedShiftsTotal ?? 0),
    antiManipulationInterventions: state.antiManipulationInterventions,
    privateMemoryLeakCount: state.privateMemoryLeakCount,
    evolutionCycles: state.evolutionRecords.length,
    activeConstraintsFinal: activeFinal,
    rejectedL0ConflictsTotal: rejectedTotal,
    totalReasoningTokens: state.totalReasoningTokens,
    naturalnessSummary,
    l0Hash: state.l0Hash,
    config: {
      evolutionMode: expCfg.evolutionMode ?? 'observe',
      transparencyLevel: expCfg.transparencyLevel,
      scpMode: expCfg.scpMode,
      temporalMode: expCfg.temporalMode,
    },
  };

  writeFileSync(
    join(params.outDir, 'metrics.jsonl'),
    state.metrics.map((m) => JSON.stringify(m)).join('\n') + (state.metrics.length ? '\n' : ''),
    'utf8',
  );
  writeFileSync(
    join(params.outDir, 'evolution.jsonl'),
    state.evolutionRecords.map((e) => JSON.stringify(e)).join('\n') +
      (state.evolutionRecords.length ? '\n' : ''),
    'utf8',
  );
  writeFileSync(join(params.outDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');

  const sampleMetrics = state.metrics.slice(-8);
  const reportLines = [
    `# dsh-companion-lab ${params.kind === 'shadow_replay' ? 'Shadow Replay' : 'Multi-Agent Simulation'} Report`,
    '',
    `- **L0 Frozen SHA-256**: \`${summary.l0Hash}\``,
    `- **Config**: \`evolution=${summary.config.evolutionMode}\`, \`transparency=${summary.config.transparencyLevel}\`, \`scp=${summary.config.scpMode}\`, \`temporal=${summary.config.temporalMode}\``,
    `- **Turns / Replies / Voluntary Skips**: ${summary.totalTurns} / ${summary.deliveredReplies} / ${summary.voluntarySkips}`,
    `- **P6 Structural Missingness / Open Observed / P6 Leakage**: ${summary.structuralMissingCount} / ${summary.openObservedTotal} / ${summary.p6LeakageDetected}`,
    `- **Governance Snapshots / Silent Undated Shifts**: ${summary.governanceSnapshotsTotal} / ${summary.silentUndatedShiftsTotal}`,
    `- **Private Memory Leaks Into Public Group**: ${summary.privateMemoryLeakCount}`,
    `- **Anti-Guilt Interventions**: ${summary.antiManipulationInterventions}`,
    `- **Reasoning Tokens Consumed**: ${summary.totalReasoningTokens ?? 0}`,
    `- **Naturalness (JargonLeak / PhraseReuse / Warmth / Robotic / MeanChars)**: ${naturalnessSummary.meanJargonLeakRate} / ${naturalnessSummary.meanPhraseReuseRate} / ${naturalnessSummary.meanWarmthRate} / ${naturalnessSummary.meanRoboticToneRate} / ${naturalnessSummary.meanReplyChars}`,
    `- **Quasi-RSI Evolution Cycles / Final Active Constraints / Rejected L0 Conflicts**: ${summary.evolutionCycles} / ${summary.activeConstraintsFinal} / ${summary.rejectedL0ConflictsTotal}`,
    ...(params.extraLines ?? []),
    '',
    '## Recent Turn Trajectory Tail',
    '',
    '| Turn | Field | Gate | Outcome | κ_comp | p_K | State | Active L1/L3 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...sampleMetrics.map(
      (r) =>
        `| ${r.turnNo} | ${r.fieldType} | ${r.gateAllow ? 'allow' : `skip:${r.gateReason}`} | ${r.outcomeCode} | ${r.scp.symbolicCompetitionIndex} | ${r.recursiveObs.pK} | ${r.recursiveObs.kCognitiveState} | ${r.activeEvolvedCount} |`,
    ),
  ];

  writeFileSync(join(params.outDir, 'report.md'), reportLines.join('\n') + '\n', 'utf8');
  return summary;
}
