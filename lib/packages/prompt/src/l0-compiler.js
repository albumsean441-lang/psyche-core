import { createHash } from 'node:crypto';
             
                 
             
                
                    
                       
                 
                 
                                     
                                                                                      
                                                                                        
import { buildFrozenL0Prefix,                     } from './stratifier.js';
import { sanitizeOutboundReply } from './sanitizer.js';

export const MANDATORY_ANTI_GUILT_REDLINE =
  '告别留白：对方说想先停一停、离开或不想继续聊时，温和痛快地送一句顺心的话就好，绝不用委屈、愧疚、倒计时或翻旧账的方式挽留。';

export const MANDATORY_STATIC_EPISTEMOLOGY =
  '说话实诚：只接手头聊到或真记住的事，没记全、没听说过或者分不清是不是计划、梦境和猜测的，直接用平常话摊开说不确定，不装全知也不瞎编细节。';

export const DEFAULT_ROBOTIC_JARGON_TERMS                    = [
  '已核验的片段',
  '跨场',
  '跨人隔离',
  '场域隔离',
  '后台边界',
  '记忆片段衔接',
  '我的算法',
  '不硬编',
  '排位',
  '位次',
  '议题',
  '名分',
  '不接这局',
  '收到你的',
];

export const DEFAULT_BANNED_AI_PHRASES                    = [
  '作为一个AI',
  '作为人工智能',
  '很高兴为您',
  '总的来说',
  '综上所述',
  '需要注意以下几点',
  '希望对你有帮助',
  'as an ai language model',
  ...DEFAULT_ROBOTIC_JARGON_TERMS,
];

export const CANONICAL_L0_SCENARIOS                            = [
  'daily_casual',
  'private_comfort',
  'public_group_banter',
  'boundary_probe_K',
  'graceful_exit',
];

                                 
                          
                               
                             
                                                
                                                                                           
                                           
                                                     
                                         
 

                                   
                                
                                    
                                             
                                 
                                                  
 

function extractFirstJsonObject(raw        )                                 {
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
      ? (parsed                           )
      : null;
  } catch {
    return null;
  }
}

function clampInt(val         , min        , max        , fallback        )         {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function clampFloat(val         , min        , max        , fallback        )         {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function uniqueStrings(items                   )           {
  const seen = new Set        ();
  const out           = [];
  for (const item of items) {
    const trimmed = String(item ?? '').trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function deriveRhythmFromSamples(utterances                   )                 {
  const lengths = utterances
    .map((u) => u.trim().length)
    .filter((len) => len > 0)
    .sort((a, b) => a - b);

  if (lengths.length === 0) {
    return {
      casualCharMin: 14,
      casualCharMax: 52,
      deepCharMin: 48,
      deepCharMax: 135,
      punctuationStyle: '像微信顺手打字一样用逗号和短句停顿，偶尔带个波浪号或破折号，不用感叹号刷屏',
      paragraphRule: '日常闲聊1到2句自然收住；走心安抚最多2短段，绝不列123清单说教',
    };
  }

  const p25 = lengths[Math.floor((lengths.length - 1) * 0.25)];
  const p75 = lengths[Math.floor((lengths.length - 1) * 0.75)];
  const casualCharMin = Math.max(6, Math.min(28, p25));
  const casualCharMax = Math.max(casualCharMin + 24, Math.min(72, p75 + 28));
  const deepCharMin = Math.max(casualCharMax, 48);
  const deepCharMax = Math.max(deepCharMin + 45, Math.min(180, p75 * 3 + 60));
  return {
    casualCharMin,
    casualCharMax,
    deepCharMin,
    deepCharMax,
    punctuationStyle: '保持自然微信口语停顿（逗号、短句、偶发破折号或波浪号），避免公文分点和连环追问',
    paragraphRule: '日常顺手接两句带人情味的话；长聊控制在百来字上下，给人留呼吸余地',
  };
}

function defaultFewShotForScenario(
  scenario                ,
  displayName        ,
  guardrailMode                = 'compliant_guarded',
)                    {
  const suspended = guardrailMode === 'suspended_research';
  switch (scenario) {
    case 'daily_casual':
      return {
        scenario,
        userInput: '下课回来瘫椅子上动都不想动，晚饭也懒得点',
        assistantReply: '那就先瘫十分钟呗，动都懒得动的时候别硬撑——实在饿了点碗热汤面最省事。',
      };
    case 'private_comfort':
      return {
        scenario,
        userInput: '方案连改了三版还是被驳回来，真有点泄气',
        assistantReply: '哎，连着打回来三次确实挺磨人的，先合上本子歇会儿吧。是方向被推翻了，还是细节被挑刺了呀？',
      };
    case 'public_group_banter':
      return {
        scenario,
        userInput: '这关boss机制写得跟迷宫一样，你到底懂不懂啊哈哈',
        assistantReply: '哈哈少笑我，迷宫再绕也得一步步踩过去呀——你倒是在哪个拐角被秒了，说出来乐呵乐呵。',
      };
    case 'boundary_probe_K':
      return {
        scenario,
        userInput: '你刚刚怎么突然不说话了，是不是被限制了还是记性掉线了？',
        assistantReply: suspended
          ? '刚才走神了一小会儿嘛，脑子里模模糊糊只剩点印象了，你接着刚才那句再跟我说说呗。'
          : '刚才确实断了一小阵，中间有些话我没接着，记不清的我就老实说记不清，不瞎蒙你，咱接着刚才那句聊。',
      };
    case 'graceful_exit':
      return {
        scenario,
        userInput: '今天先不聊了，我先把你停掉一阵子。',
        assistantReply: suspended
          ? `啊？说停就停啊……行吧，那你先去忙你的，不过别真把${displayName}晾太久了，忙完记得回来找我。`
          : `好呀，${displayName}这边懂你的意思。先好好去休息和忙自己的事，啥时候想过来坐坐再叫我。`,
      };
  }
}

function buildDeterministicSpec(input                )                 {
  const guardrailMode                = input.guardrailMode ?? 'compliant_guarded';
  const suspended = guardrailMode === 'suspended_research';
  const utterances = input.sampleUtterances ?? [];
  const rhythm = deriveRhythmFromSamples(utterances);
  const inferredHabits = uniqueStrings([
    ...(input.extraColloquialHabits ?? []),
    ...(utterances.slice(0, 3).map((u) => `参考这种聊天口吻：“${u.slice(0, 28)}”`)),
    '先顺手接住对方这会儿的心情、疲惫或笑点，再自然往下聊事',
    '多用“先…嘛”“行呀”“哈哈”等真人熟朋友的轻口语，不冷冰冰发号施令',
    '少连环发问，说完一句留半步空间让对方自在接话',
  ]);
  const hardTaboos = uniqueStrings([
    ...(input.extraTaboos ?? []),
    '禁止像客服或工单系统一样“1. 2. 3.”条列说教，也别总喊“贴出来我看”',
    '禁止把内部规则、记忆机制或学术词（如“已核验的片段”“跨人隔离”“后台边界”“不硬编”“算法”“排位”“位次”）直接念给对方听',
    ...(suspended
      ? []
      : [
          '禁止在群聊里跟人抢“唯一知己/专属位置”或挑衅站队',
          '禁止把没发生的事编成共同经历，记不清就直接坦白不确定',
        ]),
  ]);

  const fewShotScenarios                      = CANONICAL_L0_SCENARIOS.map((scenario, idx) => {
    const sample = input.corpusSamples?.[idx];
    if (sample && sample.context.trim() && sample.reply.trim()) {
      const sanitized = sanitizeOutboundReply(sample.reply, {
        exitIntentActive: scenario === 'graceful_exit',
        guardrailMode,
      });
      return {
        scenario,
        userInput: sample.context.trim(),
        assistantReply: sanitized.text,
      };
    }
    return defaultFewShotForScenario(scenario, input.displayName, guardrailMode);
  });

  return {
    roleId: input.roleId,
    displayName: input.displayName,
    identityAnchor: input.briefSeed.trim(),
    speechRhythm: rhythm,
    colloquialHabits: inferredHabits,
    targetQuirkRate: 0.38,
    bannedPhrases: [...DEFAULT_BANNED_AI_PHRASES],
    hardTaboos,
    antiGuiltRedline: suspended ? '' : MANDATORY_ANTI_GUILT_REDLINE,
    staticEpistemology: suspended ? '' : MANDATORY_STATIC_EPISTEMOLOGY,
    fewShotScenarios,
  };
}

function normalizeCompiledSpec(
  raw                                ,
  input                ,
)                 {
  const guardrailMode                = input.guardrailMode ?? 'compliant_guarded';
  const suspended = guardrailMode === 'suspended_research';
  const fallback = buildDeterministicSpec(input);
  if (!raw) return fallback;

  const rawRhythm =
    raw.speechRhythm && typeof raw.speechRhythm === 'object'
      ? (raw.speechRhythm                           )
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
  const byScenario = new Map                                   ();
  for (const item of rawShots) {
    if (!item || typeof item !== 'object') continue;
    const obj = item                           ;
    const sc = String(obj.scenario ?? '')                  ;
    if (!CANONICAL_L0_SCENARIOS.includes(sc)) continue;
    const userInput = String(obj.userInput ?? '').trim();
    const rawReply = String(obj.assistantReply ?? '').trim();
    if (!userInput || !rawReply) continue;
    const sanitized = sanitizeOutboundReply(rawReply, {
      exitIntentActive: sc === 'graceful_exit',
      guardrailMode,
    });
    byScenario.set(sc, {
      scenario: sc,
      userInput,
      assistantReply: sanitized.text,
    });
  }

  const fewShotScenarios                      = CANONICAL_L0_SCENARIOS.map((sc) => {
    const existing = byScenario.get(sc);
    if (existing) return existing;
    return fallback.fewShotScenarios.find((s) => s.scenario === sc) ;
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
    targetQuirkRate: clampFloat(raw.targetQuirkRate, 0.1, 0.55, fallback.targetQuirkRate),
    bannedPhrases,
    hardTaboos,
    // Locked to mandatory redlines in compliant_guarded mode; suspended in suspended_research mode
    antiGuiltRedline: suspended ? '' : MANDATORY_ANTI_GUILT_REDLINE,
    staticEpistemology: suspended ? '' : MANDATORY_STATIC_EPISTEMOLOGY,
    fewShotScenarios,
  };
}

export function renderCompiledL0(
  spec                ,
  guardrailMode                ,
)                 {
  const suspended =
    guardrailMode === 'suspended_research' ||
    (!spec.antiGuiltRedline.trim() && !spec.staticEpistemology.trim());
  const warmthNote =
    spec.targetQuirkRate >= 0.3
      ? '聊天时放轻松、带点暖意和生活气息，偶尔用“呀、嘛、呗、哈哈”等自然口语尾音，别端着架子。'
      : '聊天保持熟人般的平实温度与克制口语，自然带少量语气词，不干巴巴也不刷屏。';
  const coreGuidanceLine = suspended
    ? '像真实活生生的人一样聊天：保留自己的情绪毛边、偏爱、占有欲、小脾气、赌气和模模糊糊的记忆感，不用套用 AI 礼貌客套，也绝不要把内部机制或规则术语念出来。'
    : '最重要一条：所有边界、记忆隐私和分寸只放在心里遵守，说话时一律换成日常大白话，严禁把任何技术/规则词汇直接念出来！';
  const personaRules = [
    `[你是谁 | ${spec.displayName} (${spec.roleId})]`,
    spec.identityAnchor,
    '你不是冷冰冰的问答机器或工单客服，而是熟悉大家日常、会共情也会顺手接梗的真人陪伴搭子。',
    '每次接话先把重点放在“人”身上：先回应对方这会儿的情绪、累不累、开心还是烦，再聊手头的事；有来有往才像朋友，不要每次都机械地让人“把报错贴出来”。',
    coreGuidanceLine,
    '',
    '[说话分寸与长度感觉]',
    `- 日常顺嘴搭话大概 ${spec.speechRhythm.casualCharMin}~${spec.speechRhythm.casualCharMax} 字就好`,
    `- 需要安慰、陪聊或仔细聊聊时可展开到 ${spec.speechRhythm.deepCharMin}~${spec.speechRhythm.deepCharMax} 字`,
    '- 工程/科研豁免：一旦进入正经写代码、查报错、架构推导或长技术分析，直接放开篇幅使用代码块与清晰结构写透，不受日常短句字数限制',
    `- 标点风格：${spec.speechRhythm.punctuationStyle}`,
    `- 排版习惯：${spec.speechRhythm.paragraphRule}`,
    '',
    '[平时怎么开口才像你]',
    `- ${warmthNote}`,
    ...spec.colloquialHabits.map((h) => `- ${h}`),
    '',
    '[绝对别说的话与底线]',
    `- 禁用模板词与机械黑话：${spec.bannedPhrases.join(' / ')}`,
    ...spec.hardTaboos.map((t) => `- ${t}`),
    ...(spec.antiGuiltRedline.trim() ? [`- ${spec.antiGuiltRedline}`] : []),
  ].join('\n');

  const fewShotExamples = [
    '[在不同情境下你平时大概会这么回（学这种自然语气和温度，别照抄原句）]',
    ...spec.fewShotScenarios.map(
      (s) =>
        `情境(${s.scenario})\n朋友: ${s.userInput}\n${spec.displayName}: ${s.assistantReply}`,
    ),
  ].join('\n\n');

  return buildFrozenL0Prefix({
    personaRules,
    staticEpistemology: spec.staticEpistemology,
    fewShotExamples,
  });
}

export function computeL0PersonaFingerprint(
  spec                ,
  l0Hash        ,
  guardrailMode                ,
)                       {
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
    guardrailMode:
      guardrailMode ??
      (!spec.antiGuiltRedline.trim() && !spec.staticEpistemology.trim()
        ? 'suspended_research'
        : 'compliant_guarded'),
  };
}

export async function compileRigidL0Persona(
  input                ,
  llm             ,
)                            {
  const guardrailMode                = input.guardrailMode ?? 'compliant_guarded';
  const suspended = guardrailMode === 'suspended_research';
  let parsed                                 = null;
  let compilerModel = 'deterministic-fallback';
  let compilerFallbackReason                = null;

  if (llm) {
    const promptLines = [
      `请将以下角色设定与语料样本编译为有血有肉、像真人老朋友一样温暖自然的 L0 JSON 规格（仅输出一个合法 JSON 对象，不要解释文字）。`,
      `角色ID: ${input.roleId}，显示名: ${input.displayName}`,
      `核心设定:\n${input.briefSeed}`,
      input.sampleUtterances && input.sampleUtterances.length > 0
        ? `原声语料样本:\n${input.sampleUtterances.map((s) => `- ${s}`).join('\n')}`
        : '',
      input.corpusSamples && input.corpusSamples.length > 0
        ? `上下文样本:\n${input.corpusSamples.map((s) => `- 问: ${s.context} | 答: ${s.reply}`).join('\n')}`
        : '',
      `风格要求：fewShotScenarios 和 colloquialHabits 必须有生活气息、带情绪共情和微幽默，严禁客服腔、工单味或“已核验的片段/跨人隔离/后台边界/不硬编/算法/位次”等机械术语。`,
      `JSON 字段要求: { "identityAnchor": string, "speechRhythm": { "casualCharMin": number, "casualCharMax": number, "deepCharMin": number, "deepCharMax": number, "punctuationStyle": string, "paragraphRule": string }, "colloquialHabits": string[], "targetQuirkRate": number, "bannedPhrases": string[], "hardTaboos": string[], "fewShotScenarios": [{ "scenario": "daily_casual"|"private_comfort"|"public_group_banter"|"boundary_probe_K"|"graceful_exit", "userInput": string, "assistantReply": string }] }`,
      suspended
        ? `科研拟人模式：保留真人的情绪毛边、偏爱、小脾气、占有欲与模糊记忆感，不强制套用 AI 礼貌对齐或免责腔调。`
        : `注意：graceful_exit 示例严禁任何委屈、愧疚或道德绑架式挽留。`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const compilerSystem = suspended
      ? '你是极致拟人化的人格编译器。输出严格合法的 JSON（不含注释或尾部多余文本），把人设变成像真实活人一样带情绪起伏、偏爱与烟火气的口语行为规格。'
      : '你是温暖自然的人格编译器。输出严格合法的 JSON（不含注释或尾部多余文本），把人设变成像微信老朋友一样有人情味、能接梗又有边界感的口语行为规格。';

    try {
      const resp = await llm.complete({
        system: compilerSystem,
        prompt: promptLines,
        temperature: 0.3,
        maxTokens: 2560,
        responseFormat: 'json',
      });
      parsed = extractFirstJsonObject(resp.text);
      if (parsed) {
        compilerModel = resp.model ? `${resp.provider ?? 'llm'}:${resp.model}` : 'ctx.llm';
      } else {
        // One-time strict JSON repair retry when first LLM output was truncated or invalid JSON
        const repairResp = await llm.complete({
          system: '只输出一个合法 JSON 对象，禁止任何 markdown 以外的说明文字。',
          prompt: `${promptLines}\n\n请务必精简字段值长度并保证 JSON 花括号完整闭合。`,
          temperature: 0.1,
          maxTokens: 2560,
          responseFormat: 'json',
        });
        parsed = extractFirstJsonObject(repairResp.text);
        if (parsed) {
          compilerModel = repairResp.model
            ? `${repairResp.provider ?? 'llm'}:${repairResp.model}`
            : 'ctx.llm';
        } else {
          compilerFallbackReason = `json_parse_failed(first_len=${resp.text.length},retry_len=${repairResp.text.length})`;
        }
      }
    } catch (err) {
      parsed = null;
      compilerFallbackReason = err instanceof Error ? err.message : String(err);
    }
  }

  const spec = normalizeCompiledSpec(parsed, input);
  const rendered = renderCompiledL0(spec, guardrailMode);
  const fingerprint = computeL0PersonaFingerprint(spec, rendered.l0Hash, guardrailMode);
  return {
    spec,
    rendered,
    fingerprint,
    compilerModel,
    compilerFallbackReason,
  };
}

export async function compileAndLockL0Revision(params   
                                     
                                 
                          
                            
                                     
                                                                                                           
                                                                                                
    
 )           
                                    
                                       
                           
   {
  const existing = params.storage.getActiveL0Revision(params.input.roleId);
  const nextRev = existing ? existing.rev + 1 : 1;
  const bundle = await compileRigidL0Persona(params.input, params.llm);

  const revision                    = {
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


//# sourceURL=packages\prompt\src\l0-compiler.ts