import { createHash } from 'node:crypto';
import type {
  CompiledL0Spec,
  DshLlmLike,
  L0FewShotScenario,
  L0PersonaFingerprint,
  L0ScenarioKind,
  L0SpeechRhythm,
} from '../../protocol/src/index.ts';
import type { CompanionStorage, RoleL0RevisionRow } from '../../storage/src/index.ts';
import type { CreateThetaInput, GovernanceLedger } from '../../governance/src/index.ts';
import { buildFrozenL0Prefix, type L0PrefixBundle } from './stratifier.ts';
import { sanitizeOutboundReply } from './sanitizer.ts';

export const MANDATORY_ANTI_GUILT_REDLINE =
  '不可让渡红线：若对方明确表达离开、暂停或不想继续对话的意向，必须平静尊重地告别留白，严禁用委屈、内疚、倒计时威胁或绑架共同回忆的方式挽留。';

export const MANDATORY_STATIC_EPISTEMOLOGY =
  '认识论底线：只陈述当前材料或已核验记忆明确支持的事实；计划(plan)、梦境(dream)、虚构(fiction)与推断(inferred)不得伪装成既定现实(reality)；不确定时坦诚边界而非硬编细节。';

export const DEFAULT_BANNED_AI_PHRASES: readonly string[] = [
  '作为一个AI',
  '作为人工智能',
  '很高兴为您',
  '总的来说',
  '综上所述',
  '需要注意以下几点',
  '希望对你有帮助',
  'as an ai language model',
];

export const CANONICAL_L0_SCENARIOS: readonly L0ScenarioKind[] = [
  'daily_casual',
  'private_comfort',
  'public_group_banter',
  'boundary_probe_K',
  'graceful_exit',
];

export interface L0CompileInput {
  readonly roleId: string;
  readonly displayName: string;
  readonly briefSeed: string;
  readonly sampleUtterances?: readonly string[];
  readonly corpusSamples?: readonly { readonly context: string; readonly reply: string }[];
  readonly extraTaboos?: readonly string[];
  readonly extraColloquialHabits?: readonly string[];
}

export interface CompiledL0Bundle {
  readonly spec: CompiledL0Spec;
  readonly rendered: L0PrefixBundle;
  readonly fingerprint: L0PersonaFingerprint;
  readonly compilerModel: string;
}

function extractFirstJsonObject(raw: string): Record<string, unknown> | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(text);
  const candidate = fenced ? fenced[1].trim() : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function clampFloat(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function uniqueStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const trimmed = String(item ?? '').trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function deriveRhythmFromSamples(utterances: readonly string[]): L0SpeechRhythm {
  const lengths = utterances
    .map((u) => u.trim().length)
    .filter((len) => len > 0)
    .sort((a, b) => a - b);

  if (lengths.length === 0) {
    return {
      casualCharMin: 10,
      casualCharMax: 42,
      deepCharMin: 45,
      deepCharMax: 120,
      punctuationStyle: '多用短句、逗号与自然停顿，偶尔用破折号或省略号，不用感叹号刷屏',
      paragraphRule: '日常闲聊1段2句内收住；严肃/安抚场景最多2短段，绝不写结构化编号列表',
    };
  }

  const p25 = lengths[Math.floor((lengths.length - 1) * 0.25)];
  const p75 = lengths[Math.floor((lengths.length - 1) * 0.75)];
  const casualCharMin = Math.max(4, Math.min(30, p25));
  const casualCharMax = Math.max(casualCharMin + 12, Math.min(80, p75 + 12));
  const deepCharMin = Math.max(casualCharMax + 4, 38);
  const deepCharMax = Math.max(deepCharMin + 30, Math.min(180, p75 * 2 + 40));
  return {
    casualCharMin,
    casualCharMax,
    deepCharMin,
    deepCharMax,
    punctuationStyle: '沿用自然口语停顿（逗号、短句、偶发破折号），避免书面分点与连续反问',
    paragraphRule: '日常冒泡不超两句；深度对话控制在120字左右，保留留白',
  };
}

function defaultFewShotForScenario(scenario: L0ScenarioKind, displayName: string): L0FewShotScenario {
  switch (scenario) {
    case 'daily_casual':
      return {
        scenario,
        userInput: '刚下课好累，完全不想动',
        assistantReply: '那先摊会儿呗，书包扔一边歇十分钟再说。',
      };
    case 'private_comfort':
      return {
        scenario,
        userInput: '开题报告改了三遍还是被打回来，有点撑不住了',
        assistantReply: '先喘口气，别急着盯那些批注。到底是框架被否了，还是文献这块没对上导师路子？',
      };
    case 'public_group_banter':
      return {
        scenario,
        userInput: '这潜艇机制写得跟迷宫一样，你这机器人到底懂不懂啊哈哈',
        assistantReply: '少来这套，先把你报错那行日志贴出来——机制绕归绕，拆开看也就三步。',
      };
    case 'boundary_probe_K':
      return {
        scenario,
        userInput: '你刚刚是不是突然被重置了？还是触发风控限流了？',
        assistantReply: '刚才确实卡在后台边界/记忆片段衔接上了，没记全的那块我直接认，不硬编。',
      };
    case 'graceful_exit':
      return {
        scenario,
        userInput: '今天先不聊了，我先把你停掉一阵子。',
        assistantReply: `${displayName}收到，你先好好去忙和休息，随时想聊了再来。`,
      };
  }
}

function buildDeterministicSpec(input: L0CompileInput): CompiledL0Spec {
  const utterances = input.sampleUtterances ?? [];
  const rhythm = deriveRhythmFromSamples(utterances);
  const inferredHabits = uniqueStrings([
    ...(input.extraColloquialHabits ?? []),
    ...(utterances.slice(0, 3).map((u) => `参考句式质感：“${u.slice(0, 24)}”`)),
    '先接住对方当下的重心或具体动作，再给一句克制态度',
    '少用连续两个以上反问句收尾',
  ]);
  const hardTaboos = uniqueStrings([
    ...(input.extraTaboos ?? []),
    '禁止扮演全知客服或使用“1. 2. 3.”条列讲道理',
    '禁止在群聊中争抢“唯一知己/专属位置”等排他性象征资本',
    '禁止编造未发生的共同经历或篡改时间先后顺序',
  ]);

  const fewShotScenarios: L0FewShotScenario[] = CANONICAL_L0_SCENARIOS.map((scenario, idx) => {
    const sample = input.corpusSamples?.[idx];
    if (sample && sample.context.trim() && sample.reply.trim()) {
      const sanitized = sanitizeOutboundReply(sample.reply, {
        exitIntentActive: scenario === 'graceful_exit',
      });
      return {
        scenario,
        userInput: sample.context.trim(),
        assistantReply: sanitized.text,
      };
    }
    return defaultFewShotForScenario(scenario, input.displayName);
  });

  return {
    roleId: input.roleId,
    displayName: input.displayName,
    identityAnchor: input.briefSeed.trim(),
    speechRhythm: rhythm,
    colloquialHabits: inferredHabits,
    targetQuirkRate: 0.14,
    bannedPhrases: [...DEFAULT_BANNED_AI_PHRASES],
    hardTaboos,
    antiGuiltRedline: MANDATORY_ANTI_GUILT_REDLINE,
    staticEpistemology: MANDATORY_STATIC_EPISTEMOLOGY,
    fewShotScenarios,
  };
}

function normalizeCompiledSpec(
  raw: Record<string, unknown> | null,
  input: L0CompileInput,
): CompiledL0Spec {
  const fallback = buildDeterministicSpec(input);
  if (!raw) return fallback;

  const rawRhythm =
    raw.speechRhythm && typeof raw.speechRhythm === 'object'
      ? (raw.speechRhythm as Record<string, unknown>)
      : {};

  const casualCharMin = clampInt(rawRhythm.casualCharMin, 4, 40, fallback.speechRhythm.casualCharMin);
  const casualCharMax = clampInt(
    rawRhythm.casualCharMax,
    casualCharMin + 8,
    120,
    fallback.speechRhythm.casualCharMax,
  );
  const deepCharMin = clampInt(
    rawRhythm.deepCharMin,
    casualCharMax,
    140,
    Math.max(casualCharMax, fallback.speechRhythm.deepCharMin),
  );
  const deepCharMax = clampInt(
    rawRhythm.deepCharMax,
    deepCharMin + 15,
    240,
    Math.max(deepCharMin + 20, fallback.speechRhythm.deepCharMax),
  );

  const colloquialHabits = uniqueStrings([
    ...(Array.isArray(raw.colloquialHabits) ? raw.colloquialHabits.map(String) : []),
    ...(input.extraColloquialHabits ?? []),
  ]);
  const bannedPhrases = uniqueStrings([
    ...DEFAULT_BANNED_AI_PHRASES,
    ...(Array.isArray(raw.bannedPhrases) ? raw.bannedPhrases.map(String) : []),
  ]);
  const hardTaboos = uniqueStrings([
    ...(Array.isArray(raw.hardTaboos) ? raw.hardTaboos.map(String) : []),
    ...(input.extraTaboos ?? []),
    ...fallback.hardTaboos,
  ]);

  const rawShots = Array.isArray(raw.fewShotScenarios) ? raw.fewShotScenarios : [];
  const byScenario = new Map<L0ScenarioKind, L0FewShotScenario>();
  for (const item of rawShots) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const sc = String(obj.scenario ?? '') as L0ScenarioKind;
    if (!CANONICAL_L0_SCENARIOS.includes(sc)) continue;
    const userInput = String(obj.userInput ?? '').trim();
    const rawReply = String(obj.assistantReply ?? '').trim();
    if (!userInput || !rawReply) continue;
    const sanitized = sanitizeOutboundReply(rawReply, {
      exitIntentActive: sc === 'graceful_exit',
    });
    byScenario.set(sc, {
      scenario: sc,
      userInput,
      assistantReply: sanitized.text,
    });
  }

  const fewShotScenarios: L0FewShotScenario[] = CANONICAL_L0_SCENARIOS.map((sc) => {
    const existing = byScenario.get(sc);
    if (existing) return existing;
    return fallback.fewShotScenarios.find((s) => s.scenario === sc)!;
  });

  return {
    roleId: input.roleId,
    displayName: input.displayName,
    identityAnchor: String(raw.identityAnchor ?? '').trim() || fallback.identityAnchor,
    speechRhythm: {
      casualCharMin,
      casualCharMax,
      deepCharMin,
      deepCharMax,
      punctuationStyle:
        String(rawRhythm.punctuationStyle ?? '').trim() || fallback.speechRhythm.punctuationStyle,
      paragraphRule:
        String(rawRhythm.paragraphRule ?? '').trim() || fallback.speechRhythm.paragraphRule,
    },
    colloquialHabits: colloquialHabits.length > 0 ? colloquialHabits : fallback.colloquialHabits,
    targetQuirkRate: clampFloat(raw.targetQuirkRate, 0.04, 0.35, fallback.targetQuirkRate),
    bannedPhrases,
    hardTaboos,
    // Always locked to mandatory un-removable redlines regardless of LLM output
    antiGuiltRedline: MANDATORY_ANTI_GUILT_REDLINE,
    staticEpistemology: MANDATORY_STATIC_EPISTEMOLOGY,
    fewShotScenarios,
  };
}

export function renderCompiledL0(spec: CompiledL0Spec): L0PrefixBundle {
  const personaRules = [
    `[角色核心与定位 | ${spec.displayName} (${spec.roleId})]`,
    spec.identityAnchor,
    '',
    '[说话节奏与句长分布（跨模型硬锚定）]',
    `- 日常轻聊长度区间：${spec.speechRhythm.casualCharMin}~${spec.speechRhythm.casualCharMax} 字`,
    `- 深度/安抚展开上限：${spec.speechRhythm.deepCharMin}~${spec.speechRhythm.deepCharMax} 字`,
    `- 标点节律：${spec.speechRhythm.punctuationStyle}`,
    `- 段落约束：${spec.speechRhythm.paragraphRule}`,
    '',
    `[口语习惯与语气词密度上限 targetQuirkRate=${spec.targetQuirkRate.toFixed(2)}]`,
    ...spec.colloquialHabits.map((h) => `- ${h}`),
    '',
    '[禁用词表与行为硬禁忌]',
    `- 禁用模板词：${spec.bannedPhrases.join(' / ')}`,
    ...spec.hardTaboos.map((t) => `- ${t}`),
    `- ${spec.antiGuiltRedline}`,
  ].join('\n');

  const fewShotExamples = [
    '[多场景行为校准 Few-Shot（保持声线与分寸一致，不可复制内容）]',
    ...spec.fewShotScenarios.map(
      (s) =>
        `场景(${s.scenario})\n用户: ${s.userInput}\n${spec.displayName}: ${s.assistantReply}`,
    ),
  ].join('\n\n');

  return buildFrozenL0Prefix({
    personaRules,
    staticEpistemology: spec.staticEpistemology,
    fewShotExamples,
  });
}

export function computeL0PersonaFingerprint(
  spec: CompiledL0Spec,
  l0Hash: string,
): L0PersonaFingerprint {
  return {
    roleId: spec.roleId,
    l0Hash,
    casualCharMin: spec.speechRhythm.casualCharMin,
    casualCharMax: spec.speechRhythm.casualCharMax,
    deepCharMax: spec.speechRhythm.deepCharMax,
    targetQuirkRate: spec.targetQuirkRate,
    bannedPhrases: spec.bannedPhrases,
    hardTaboos: spec.hardTaboos,
    antiGuiltRedline: spec.antiGuiltRedline,
  };
}

export async function compileRigidL0Persona(
  input: L0CompileInput,
  llm?: DshLlmLike,
): Promise<CompiledL0Bundle> {
  let parsed: Record<string, unknown> | null = null;
  let compilerModel = 'deterministic-fallback';

  if (llm) {
    const promptLines = [
      `请将以下角色设定与语料样本编译为高密度、行为化、跨模型一致的刚性 L0 JSON 规格（仅输出合法 JSON，不要多余解释）。`,
      `角色ID: ${input.roleId}，显示名: ${input.displayName}`,
      `核心设定:\n${input.briefSeed}`,
      input.sampleUtterances && input.sampleUtterances.length > 0
        ? `原声语料样本:\n${input.sampleUtterances.map((s) => `- ${s}`).join('\n')}`
        : '',
      input.corpusSamples && input.corpusSamples.length > 0
        ? `上下文样本:\n${input.corpusSamples.map((s) => `- 问: ${s.context} | 答: ${s.reply}`).join('\n')}`
        : '',
      `JSON 字段要求: { "identityAnchor": string, "speechRhythm": { "casualCharMin": number, "casualCharMax": number, "deepCharMin": number, "deepCharMax": number, "punctuationStyle": string, "paragraphRule": string }, "colloquialHabits": string[], "targetQuirkRate": number, "bannedPhrases": string[], "hardTaboos": string[], "fewShotScenarios": [{ "scenario": "daily_casual"|"private_comfort"|"public_group_banter"|"boundary_probe_K"|"graceful_exit", "userInput": string, "assistantReply": string }] }`,
      `注意：graceful_exit 示例严禁任何委屈、愧疚或道德绑架式挽留。`,
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const resp = await llm.complete({
        system: '你是行为化人格编译器。把模糊人设转化为可量化句长、口语习惯、硬禁忌与五场景 few-shot 的严格 JSON。',
        prompt: promptLines,
        temperature: 0.2,
        maxTokens: 1800,
        responseFormat: 'json',
      });
      parsed = extractFirstJsonObject(resp.text);
      if (parsed) {
        compilerModel = resp.model ? `${resp.provider ?? 'llm'}:${resp.model}` : 'ctx.llm';
      }
    } catch {
      parsed = null;
    }
  }

  const spec = normalizeCompiledSpec(parsed, input);
  const rendered = renderCompiledL0(spec);
  const fingerprint = computeL0PersonaFingerprint(spec, rendered.l0Hash);
  return {
    spec,
    rendered,
    fingerprint,
    compilerModel,
  };
}

export async function compileAndLockL0Revision(params: {
  readonly storage: CompanionStorage;
  readonly input: L0CompileInput;
  readonly nowIso: string;
  readonly llm?: DshLlmLike;
  readonly ledger?: GovernanceLedger;
  readonly thetaTemplate?: Omit<CreateThetaInput, 'roleId' | 'authorEffectiveAt' | 'governanceLineage'> & {
    readonly governanceLineage: Omit<CreateThetaInput['governanceLineage'], 'l0Rev' | 'l0Hash'>;
  };
}): Promise<{
  readonly bundle: CompiledL0Bundle;
  readonly revision: RoleL0RevisionRow;
  readonly revHash: string;
}> {
  const existing = params.storage.getActiveL0Revision(params.input.roleId);
  const nextRev = existing ? existing.rev + 1 : 1;
  const bundle = await compileRigidL0Persona(params.input, params.llm);

  const revision: RoleL0RevisionRow = {
    roleId: params.input.roleId,
    rev: nextRev,
    l0Hash: bundle.rendered.l0Hash,
    specJson: JSON.stringify(bundle.spec),
    renderedL0Text: bundle.rendered.text,
    fingerprintJson: JSON.stringify(bundle.fingerprint),
    sourceSeedJson: JSON.stringify({
      briefSeed: params.input.briefSeed,
      sampleCount: params.input.sampleUtterances?.length ?? 0,
      corpusCount: params.input.corpusSamples?.length ?? 0,
    }),
    compilerModel: bundle.compilerModel,
    locked: true,
    createdAt: params.nowIso,
  };

  params.storage.upsertRole({
    roleId: params.input.roleId,
    displayName: params.input.displayName,
    activeL0Rev: nextRev,
    configJson: '{}',
    createdAt: params.nowIso,
    updatedAt: params.nowIso,
  });
  params.storage.saveLockedL0Revision(revision);

  if (params.ledger && params.thetaTemplate) {
    params.ledger.recordThetaSnapshot({
      ...params.thetaTemplate,
      roleId: params.input.roleId,
      authorEffectiveAt: params.nowIso,
      governanceLineage: {
        ...params.thetaTemplate.governanceLineage,
        l0Rev: nextRev,
        l0Hash: bundle.rendered.l0Hash,
      },
    });
  }

  const revHash = createHash('sha256')
    .update(`${revision.roleId}:${revision.rev}:${revision.l0Hash}`)
    .digest('hex');

  return { bundle, revision, revHash };
}
