import { existsSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readToolRules,               } from '../../protocol/src/tool-access.js';
             
                      
                       
                    
            
                
                  
                   
                           
                                     
import { DEFAULT_DEBOUNCE_POLICY,                     } from './debounce.js';
import { DEFAULT_DECISION_GATE_CONFIG,                         } from './decision-gate.js';
import { DEFAULT_FAST_GATE_CONFIG,                     } from './fast-gate.js';

                                      
                          
                              
                                                                        
                                              
                                    
                               
 

                                  
                            
                         
                         
                              
                                 
                              
 

                                     
                          
                                            
                           
                                                      
                                       
                     
                              
                          
                                
                                
                                    
                           
                           
                              
    
                         
                                          
                              
                             
                                
                            
                                 
                                
                                
    
                       
                               
                            
    
                        
                               
                                   
                                                  
                                         
    
                                                
                                                  
                                              
                                              
 

export function defaultCompanionLabConfig(dbPath        )                     {
  return {
    dbPath,
    roleId: 'companion-default',
    toolAccess: [],
    apiServer: {
      enabled: false,
      host: '127.0.0.1',
      port: 3789,
    },
    sidecar: {
      enabled: true,
      host: '127.0.0.1',
      port: 0,
      budgetMs: 250,
    },
    embeddings: {
      protocol: 'auto',
      outputDims: 0,
      timeoutMs: 8000,
      localDims: 128,
    },
    experiment: {
      scpMode: 'scp_idiographic',
      temporalMode: 'chronos_aion_gated',
      transparencyLevel: 'reactive_honest',
      l1Transport: 'user-state-shift',
      cueCleanupMode: 'cold-boundary',
      maxCueChars: 400,
      idleFoldMinutes: 15,
      sidecarBudgetMs: 250,
      evolutionMode: 'observe',
      guardrailMode: 'suspended_research',
      strictPrivacyIsolation: true,
      reasoningEffort: 'high',
      highThinkingMaxTokensFloor: 8192,
      decisionBackend: 'dsh_llm',
      decisionHttpProtocol: 'auto',
      decisionFallbackToDsh: true,
      decisionGroupThreshold: 0.6,
      decisionDebounceThreshold: 0.65,
      decisionMaxTokens: 48,
      decisionEndpointUrl: '',
      channelMemoryEnabled: false,
      minUserSlots: 1,
      minChannelSlots: 1,
      mmrLambda: 0.7,
      dynamicRouteWeighting: true,
      recallTraceEnabled: true,
    },
    decision: { ...DEFAULT_DECISION_GATE_CONFIG },
    debounce: { ...DEFAULT_DEBOUNCE_POLICY },
    fastGate: { ...DEFAULT_FAST_GATE_CONFIG },
  };
}

function unwrapConfigValue(val         , depth = 0)          {
  if (depth > 3 || val == null || typeof val !== 'object') return val;
  const obj = val                                      ;
  if (typeof obj.get === 'function') {
    try {
      return unwrapConfigValue((obj                          ).get(), depth + 1);
    } catch {
      return undefined;
    }
  }
  if ('value' in obj && Object.keys(obj).length <= 3) {
    return unwrapConfigValue(obj.value, depth + 1);
  }
  return val;
}

function readStr(val         )                     {
  const v = unwrapConfigValue(val);
  return typeof v === 'string' ? v : undefined;
}

function readNum(val         )                     {
  const v = unwrapConfigValue(val);
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim().length > 0) {
    const parsed = Number(v);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function readBool(val         )                      {
  const v = unwrapConfigValue(val);
  return typeof v === 'boolean' ? v : undefined;
}

function readEnum                  (val         , allowed              )                {
  const v = unwrapConfigValue(val);
  return typeof v === 'string' && (allowed                     ).includes(v) ? (v     ) : undefined;
}

function readObj(val         )                          {
  const v = unwrapConfigValue(val);
  return v && typeof v === 'object' ? (v                           ) : {};
}

/**
 * Normalize either a structured `CompanionLabConfig` or a Cordis YAML patch config
 * (where experimental knobs may live either under `experiment.*` or flat at top level).
 */
export function resolveCompanionLabConfig(raw                                                          )                     {
  const input = (raw ?? {})                           ;
  const rawDbPath = readStr(input.dbPath);
  const resolvedDbPath =
    rawDbPath && rawDbPath.trim().length > 0
      ? rawDbPath.trim()
      : process.env.DSH_HOME && process.env.DSH_HOME.trim().length > 0
        ? join(process.env.DSH_HOME.trim(), 'companion-lab', 'companion.sqlite3')
        : ':memory:';
  const base = defaultCompanionLabConfig(resolvedDbPath);

  const rawSidecar = readObj(input.sidecar);
  const rawApiServer = readObj(input.apiServer);
  const rawExp = readObj(input.experiment);
  const rawScp = readObj(input.scp);
  const rawTemporal = readObj(input.temporal);
  const rawRecObs = readObj(input.recursiveObs);
  const rawPrompt = readObj(input.prompt);
  const rawEvolution = readObj(input.evolution);
  const rawEmb = readObj(input.embeddings);
  const rawLlmRoute = readObj(input.llmRoute);
  const rawL0 = readObj(input.l0Persona);
  const rawDecision = readObj(input.decision);
  const rawDebounce = readObj(input.debounce);
  const rawFastGate = readObj(input.fastGate);
  const rawAutoBindRaw = unwrapConfigValue(input.autoBindDefaultScope);
  const rawAutoBind =
    rawAutoBindRaw && typeof rawAutoBindRaw === 'object'
      ? (rawAutoBindRaw                           )
      : null;

  const decisionBackends = ['dsh_llm', 'openai_chat', 'ollama', 'http_classifier', 'local_onnx', 'rule_only']         ;
  const decisionHttpProtocols = ['auto', 'laya', 'jev', 'rerank']         ;
  const embeddingProtocols = ['auto', 'openai', 'ollama', 'gemini', 'dashscope', 'cohere', 'local_hash']         ;
  const pickDecisionBackend = () => {
    const fromDecision = readEnum(rawDecision.backend, decisionBackends);
    const fromExp =
      readEnum(rawExp.decisionBackend, decisionBackends) ??
      readEnum(input.decisionBackend, decisionBackends);
    if (fromDecision && fromDecision !== DEFAULT_DECISION_GATE_CONFIG.backend) return fromDecision;
    if (fromExp && fromExp !== DEFAULT_DECISION_GATE_CONFIG.backend) return fromExp;
    return fromDecision ?? fromExp ?? base.experiment.decisionBackend ?? DEFAULT_DECISION_GATE_CONFIG.backend;
  };
  const pickDecisionHttpProtocol = () => {
    const fromDecision = readEnum(rawDecision.httpProtocol, decisionHttpProtocols);
    const fromExp = readEnum(rawExp.decisionHttpProtocol, decisionHttpProtocols);
    if (fromDecision && fromDecision !== 'auto') return fromDecision;
    if (fromExp && fromExp !== 'auto') return fromExp;
    return fromDecision ?? fromExp ?? 'auto';
  };
  const pickDecisionNum = (
    primaryVal         ,
    secondaryVal         ,
    tertiaryVal         ,
    def        ,
  )         => {
    const p = readNum(primaryVal);
    const s = readNum(secondaryVal) ?? readNum(tertiaryVal);
    if (p !== undefined && p !== def) return p;
    if (s !== undefined && s !== def) return s;
    return p ?? s ?? def;
  };
  const resolvedDecisionBackend = pickDecisionBackend();
  const resolvedDecisionHttpProtocol = pickDecisionHttpProtocol();
  const resolvedDecisionFallbackToDsh =
    readBool(rawDecision.fallbackToDshOnError) ??
    readBool(rawExp.decisionFallbackToDsh) ??
    DEFAULT_DECISION_GATE_CONFIG.fallbackToDshOnError ??
    true;
  const resolvedGroupThreshold = Math.max(
    0,
    Math.min(
      1,
      pickDecisionNum(
        rawDecision.groupReplyThreshold,
        rawExp.decisionGroupThreshold,
        input.decisionGroupThreshold,
        DEFAULT_DECISION_GATE_CONFIG.groupReplyThreshold,
      ),
    ),
  );
  const resolvedDebounceThreshold = Math.max(
    0,
    Math.min(
      1,
      pickDecisionNum(
        rawDecision.debounceCompleteThreshold,
        rawExp.decisionDebounceThreshold,
        input.decisionDebounceThreshold,
        DEFAULT_DECISION_GATE_CONFIG.debounceCompleteThreshold,
      ),
    ),
  );
  const resolvedDecisionMaxTokens = Math.max(
    32,
    Math.min(
      128,
      Math.round(
        pickDecisionNum(
          rawDecision.maxTokens,
          rawExp.decisionMaxTokens,
          input.decisionMaxTokens,
          DEFAULT_DECISION_GATE_CONFIG.maxTokens,
        ),
      ),
    ),
  );
  const resolvedDecisionEndpointUrl = (
    readStr(rawDecision.endpointUrl)?.trim() ||
    readStr(rawExp.decisionEndpointUrl)?.trim() ||
    readStr(input.decisionEndpointUrl)?.trim() ||
    base.experiment.decisionEndpointUrl ||
    ''
  );

  const sidecarBudgetRaw = readNum(rawSidecar.budgetMs);
  const sidecarBudgetMs =
    (sidecarBudgetRaw !== undefined && sidecarBudgetRaw !== base.sidecar.budgetMs ? sidecarBudgetRaw : undefined) ??
    readNum(rawExp.sidecarBudgetMs) ??
    readNum(input.sidecarBudgetMs) ??
    sidecarBudgetRaw ??
    base.experiment.sidecarBudgetMs;

  const resolvedRoleId = readStr(input.roleId)?.trim() || base.roleId;
  const autoBindAudience = readStr(rawAutoBind?.audienceId)?.trim();
  const autoBindEnabled =
    rawAutoBind !== null &&
    readBool(rawAutoBind.enabled) !== false &&
    Boolean(autoBindAudience && autoBindAudience.length > 0);

  const autoBindDefaultScope                                  = autoBindEnabled
    ? {
        roleId: readStr(rawAutoBind .roleId)?.trim() || resolvedRoleId || 'companion-default',
        audienceId: autoBindAudience ,
        kind: (readStr(rawAutoBind .kind)                               ) ?? 'private',
        visibilityPolicy: (readStr(rawAutoBind .visibilityPolicy)                    ) ?? 'private_only',
        personId: readStr(rawAutoBind .personId) ?? null,
        personName: readStr(rawAutoBind .personName),
      }
    : undefined;

  const l0RoleName = readStr(rawL0.roleName)?.trim() || undefined;
  const l0Brief = readStr(rawL0.personaBrief)?.trim() || undefined;
  const l0UtterancesRaw = unwrapConfigValue(rawL0.sampleUtterances);
  const l0Utterances = Array.isArray(l0UtterancesRaw)
    ? l0UtterancesRaw
        .map((s) => (readStr(s) ?? String(s ?? '')).trim())
        .filter((s) => s.length > 0)
    : undefined;
  const llmProvider = readStr(rawLlmRoute.provider)?.trim() || undefined;
  const llmModel = readStr(rawLlmRoute.model)?.trim() || undefined;

  return {
    dbPath: base.dbPath,
    roleId: resolvedRoleId,
    toolAccess: readToolRules(unwrapConfigValue(input.toolAccess)),
    autoBindDefaultScope,
    apiServer: {
      enabled: readBool(rawApiServer.enabled) ?? Boolean(base.apiServer?.enabled ?? false),
      host: readStr(rawApiServer.host)?.trim() || base.apiServer?.host || '127.0.0.1',
      port: readNum(rawApiServer.port) ?? base.apiServer?.port ?? 3789,
      authToken: readStr(rawApiServer.authToken)?.trim() || undefined,
      authTokenEnv: readStr(rawApiServer.authTokenEnv)?.trim() || undefined,
      staticDir: readStr(rawApiServer.staticDir)?.trim() || undefined,
    },
    sidecar: {
      enabled: readBool(rawSidecar.enabled) ?? base.sidecar.enabled,
      url: readStr(rawSidecar.url)?.trim() || undefined,
      authToken: readStr(rawSidecar.authToken),
      pythonBin: readStr(rawSidecar.pythonBin)?.trim() || undefined,
      pythonRootDir: readStr(rawSidecar.pythonRootDir)?.trim() || undefined,
      host: readStr(rawSidecar.host) ?? base.sidecar.host,
      port: readNum(rawSidecar.port) ?? base.sidecar.port,
      budgetMs: Number.isFinite(sidecarBudgetMs) ? Math.max(50, sidecarBudgetMs) : base.sidecar.budgetMs,
    },
    embeddings: {
      protocol: readEnum(rawEmb.protocol, embeddingProtocols) ?? 'auto',
      baseUrl: readStr(rawEmb.baseUrl)?.trim() || undefined,
      apiKey: readStr(rawEmb.apiKey)?.trim() || undefined,
      apiKeyEnv: readStr(rawEmb.apiKeyEnv)?.trim() || undefined,
      model: readStr(rawEmb.model)?.trim() || undefined,
      outputDims: Math.max(0, Math.round(readNum(rawEmb.outputDims) ?? 0)),
      timeoutMs: Math.max(200, Math.round(readNum(rawEmb.timeoutMs) ?? 8000)),
      localDims: Math.max(32, Math.round(readNum(rawEmb.localDims) ?? base.embeddings?.localDims ?? 128)),
    },
    llmRoute:
      llmProvider || llmModel
        ? {
            provider: llmProvider,
            model: llmModel,
          }
        : undefined,
    l0Persona:
      l0Brief || l0RoleName || (l0Utterances && l0Utterances.length > 0)
        ? {
            roleName: l0RoleName,
            personaBrief: l0Brief,
            sampleUtterances: l0Utterances,
            autoCompileViaLlm: readBool(rawL0.autoCompileViaLlm) ?? false,
          }
        : undefined,
    experiment: {
      scpMode:
        readEnum(rawExp.scpMode, ['off', 'scp_idiographic', 'scp_pooled_ablation']) ??
        readEnum(input.scpMode, ['off', 'scp_idiographic', 'scp_pooled_ablation']) ??
        readEnum(rawScp.mode, ['off', 'scp_idiographic', 'scp_pooled_ablation']) ??
        base.experiment.scpMode,
      temporalMode:
        readEnum(rawExp.temporalMode, ['off', 'chronos_only', 'aion_only', 'chronos_aion_gated']) ??
        readEnum(input.temporalMode, ['off', 'chronos_only', 'aion_only', 'chronos_aion_gated']) ??
        readEnum(rawTemporal.mode, ['off', 'chronos_only', 'aion_only', 'chronos_aion_gated']) ??
        base.experiment.temporalMode,
      transparencyLevel:
        readEnum(rawExp.transparencyLevel, ['opaque', 'reactive_honest', 'proactive_transparent']) ??
        readEnum(input.transparencyLevel, ['opaque', 'reactive_honest', 'proactive_transparent']) ??
        readEnum(rawRecObs.transparencyLevel, ['opaque', 'reactive_honest', 'proactive_transparent']) ??
        base.experiment.transparencyLevel,
      l1Transport:
        readEnum(rawExp.l1Transport, ['user-state-shift', 'system-in-history-if-supported']) ??
        readEnum(input.l1Transport, ['user-state-shift', 'system-in-history-if-supported']) ??
        readEnum(rawPrompt.l1Transport, ['user-state-shift', 'system-in-history-if-supported']) ??
        base.experiment.l1Transport,
      cueCleanupMode:
        readEnum(rawExp.cueCleanupMode, ['cold-boundary', 'every-turn-replace']) ??
        readEnum(input.cueCleanupMode, ['cold-boundary', 'every-turn-replace']) ??
        readEnum(rawPrompt.cueCleanupMode, ['cold-boundary', 'every-turn-replace']) ??
        base.experiment.cueCleanupMode,
      maxCueChars: Math.max(
        120,
        Math.round(
          readNum(rawExp.maxCueChars) ??
            readNum(input.maxCueChars) ??
            readNum(rawPrompt.maxCueChars) ??
            base.experiment.maxCueChars,
        ),
      ),
      idleFoldMinutes: Math.max(
        1,
        Math.round(
          readNum(rawExp.idleFoldMinutes) ??
            readNum(input.idleFoldMinutes) ??
            readNum(rawTemporal.idleFoldMinutes) ??
            base.experiment.idleFoldMinutes,
        ),
      ),
      sidecarBudgetMs: Math.max(50, Math.round(sidecarBudgetMs)),
      evolutionMode:
        readEnum(rawExp.evolutionMode, ['off', 'observe', 'auto']) ??
        readEnum(input.evolutionMode, ['off', 'observe', 'auto']) ??
        readEnum(rawEvolution.mode, ['off', 'observe', 'auto']) ??
        base.experiment.evolutionMode,
      guardrailMode:
        readEnum(rawExp.guardrailMode, ['suspended_research', 'compliant_guarded']) ??
        readEnum(input.guardrailMode, ['suspended_research', 'compliant_guarded']) ??
        base.experiment.guardrailMode,
      strictPrivacyIsolation:
        readBool(rawExp.strictPrivacyIsolation) ??
        readBool(input.strictPrivacyIsolation) ??
        Boolean(base.experiment.strictPrivacyIsolation ?? true),
      reasoningEffort: (() => {
        const rawEff = unwrapConfigValue(rawExp.reasoningEffort) ?? unwrapConfigValue(input.reasoningEffort);
        if (rawEff === null || rawEff === 'off' || rawEff === 'none') return null;
        if (rawEff === 'low' || rawEff === 'medium' || rawEff === 'high' || rawEff === 'max') {
          return rawEff                   ;
        }
        return base.experiment.reasoningEffort ?? 'high';
      })(),
      highThinkingMaxTokensFloor: Math.max(
        1024,
        Math.round(
          readNum(rawExp.highThinkingMaxTokensFloor) ??
            readNum(input.highThinkingMaxTokensFloor) ??
            base.experiment.highThinkingMaxTokensFloor ??
            8192,
        ),
      ),
      decisionBackend: resolvedDecisionBackend,
      decisionHttpProtocol: resolvedDecisionHttpProtocol,
      decisionFallbackToDsh: resolvedDecisionFallbackToDsh,
      decisionGroupThreshold: resolvedGroupThreshold,
      decisionDebounceThreshold: resolvedDebounceThreshold,
      decisionMaxTokens: resolvedDecisionMaxTokens,
      decisionEndpointUrl: resolvedDecisionEndpointUrl,
      channelMemoryEnabled:
        readBool(rawExp.channelMemoryEnabled) ??
        readBool(input.channelMemoryEnabled) ??
        Boolean(base.experiment.channelMemoryEnabled ?? false),
      minUserSlots: Math.max(
        0,
        Math.min(
          10,
          Math.floor(
            readNum(rawExp.minUserSlots) ??
              readNum(input.minUserSlots) ??
              base.experiment.minUserSlots ??
              1,
          ),
        ),
      ),
      minChannelSlots: Math.max(
        0,
        Math.min(
          10,
          Math.floor(
            readNum(rawExp.minChannelSlots) ??
              readNum(input.minChannelSlots) ??
              base.experiment.minChannelSlots ??
              1,
          ),
        ),
      ),
      mmrLambda: Math.max(
        0.1,
        Math.min(
          1.0,
          readNum(rawExp.mmrLambda) ??
            readNum(input.mmrLambda) ??
            base.experiment.mmrLambda ??
            0.7,
        ),
      ),
      dynamicRouteWeighting:
        readBool(rawExp.dynamicRouteWeighting) ??
        readBool(input.dynamicRouteWeighting) ??
        Boolean(base.experiment.dynamicRouteWeighting ?? true),
      recallTraceEnabled:
        readBool(rawExp.recallTraceEnabled) ??
        readBool(input.recallTraceEnabled) ??
        Boolean(base.experiment.recallTraceEnabled ?? true),
    },
    decision: {
      enabled: readBool(rawDecision.enabled) ?? DEFAULT_DECISION_GATE_CONFIG.enabled,
      backend: resolvedDecisionBackend,
      httpProtocol: resolvedDecisionHttpProtocol,
      fallbackToDshOnError: resolvedDecisionFallbackToDsh,
      dshProvider: readStr(rawDecision.dshProvider)?.trim() || undefined,
      dshModel: readStr(rawDecision.dshModel)?.trim() || undefined,
      provider: readStr(rawDecision.provider)?.trim() || undefined,
      model: readStr(rawDecision.model)?.trim() || undefined,
      groupReplyThreshold: resolvedGroupThreshold,
      debounceCompleteThreshold: resolvedDebounceThreshold,
      maxTokens: resolvedDecisionMaxTokens,
      timeoutMs: Math.max(100, Math.round(readNum(rawDecision.timeoutMs) ?? DEFAULT_DECISION_GATE_CONFIG.timeoutMs)),
      endpointUrl: resolvedDecisionEndpointUrl || undefined,
      apiKey: readStr(rawDecision.apiKey)?.trim() || undefined,
      apiKeyEnv: readStr(rawDecision.apiKeyEnv)?.trim() || undefined,
      onnxModelPath: readStr(rawDecision.onnxModelPath)?.trim() || undefined,
    },
    debounce: {
      enabled: readBool(rawDebounce.enabled) ?? DEFAULT_DEBOUNCE_POLICY.enabled,
      minMs: Math.max(0, Math.round(readNum(rawDebounce.minMs) ?? DEFAULT_DEBOUNCE_POLICY.minMs)),
      maxMs: Math.max(0, Math.round(readNum(rawDebounce.maxMs) ?? DEFAULT_DEBOUNCE_POLICY.maxMs)),
      totalCeilingMs: Math.max(
        0,
        Math.round(readNum(rawDebounce.totalCeilingMs) ?? DEFAULT_DEBOUNCE_POLICY.totalCeilingMs),
      ),
      maxMergedChars: Math.max(
        200,
        Math.round(readNum(rawDebounce.maxMergedChars) ?? DEFAULT_DEBOUNCE_POLICY.maxMergedChars),
      ),
    },
    fastGate: {
      groupQuietSeconds: Math.max(30, Math.min(3600, Math.round(readNum(rawFastGate.groupQuietSeconds) ?? DEFAULT_FAST_GATE_CONFIG.groupQuietSeconds))),
      groupHabitMode: readEnum(rawFastGate.groupHabitMode, ['off','observe','apply']) ?? 'observe',
      groupGlossaryMode: readEnum(rawFastGate.groupGlossaryMode, ['off','observe','ask']) ?? DEFAULT_FAST_GATE_CONFIG.groupGlossaryMode,
      privateClosingWindowSec: Math.max(
        0,
        Math.round(readNum(rawFastGate.privateClosingWindowSec) ?? DEFAULT_FAST_GATE_CONFIG.privateClosingWindowSec),
      ),
      groupHighIntensityWindowSec: Math.max(
        10,
        Math.round(
          readNum(rawFastGate.groupHighIntensityWindowSec) ?? DEFAULT_FAST_GATE_CONFIG.groupHighIntensityWindowSec,
        ),
      ),
      groupHighIntensityThreshold: Math.max(
        1,
        Math.round(
          readNum(rawFastGate.groupHighIntensityThreshold) ?? DEFAULT_FAST_GATE_CONFIG.groupHighIntensityThreshold,
        ),
      ),
      groupHighIntensityCooldownSec: Math.max(
        10,
        Math.round(
          readNum(rawFastGate.groupHighIntensityCooldownSec) ??
            DEFAULT_FAST_GATE_CONFIG.groupHighIntensityCooldownSec,
        ),
      ),
      groupInterjectMinIntervalSec: Math.max(
        5,
        Math.round(
          readNum(rawFastGate.groupInterjectMinIntervalSec) ??
            DEFAULT_FAST_GATE_CONFIG.groupInterjectMinIntervalSec,
        ),
      ),
      groupInterjectMaxDaily: Math.max(
        1,
        Math.round(readNum(rawFastGate.groupInterjectMaxDaily) ?? DEFAULT_FAST_GATE_CONFIG.groupInterjectMaxDaily),
      ),
      groupFeedbackWindowSec: Math.max(
        30,
        Math.round(readNum(rawFastGate.groupFeedbackWindowSec) ?? DEFAULT_FAST_GATE_CONFIG.groupFeedbackWindowSec),
      ),
      groupFeedbackIgnoreTurns: Math.max(
        1,
        Math.round(readNum(rawFastGate.groupFeedbackIgnoreTurns) ?? DEFAULT_FAST_GATE_CONFIG.groupFeedbackIgnoreTurns),
      ),
    },
  };
}

/**
 * Defensive `.volatile()` helper modeled after bowenliang123/dsh-context.
 * Safely marks hot-reloadable experimental fields on Schemastery 3.18+ without
 * breaking older or mock schema builders.
 */
export function volatileField   (field   )    {
  const volatile = (field                                     ).volatile;
  return typeof volatile === 'function' ? volatile.call(field) : field;
}

                                  
                                              
                
                
                 
                             
                                        
 

/**
 * Build a `@deepseek-ai/schemastery` Config schema with `.volatile()` hot-reload
 * fields for Cordis host deployments.
 */
export function buildCompanionConfigSchema(z                 )      {
  const looseStr = (def = '') => z.string().default(def);
  const volatileUnion = (vals                   , def        ) => {
    const u = z.union(vals).default(def);
    const loosed = typeof u.loose === 'function' ? u.loose() : u;
    return volatileField(loosed);
  };
  const volatileStr = (def = '') => volatileField(looseStr(def));
  const volatileSecret = () => {
    const f = z.string();
    const roled = typeof (f                                            ).role === 'function'
      ? (f                                           ).role('secret')
      : f;
    return volatileField(roled);
  };
  const volatileNum = (def        , min        ) => {
    const n = z.number().min(min).default(def);
    const loosed = typeof n.loose === 'function' ? n.loose() : n;
    return volatileField(loosed);
  };
  const volatileBool = (def         ) => {
    const b = z.boolean().default(def);
    const loosed = typeof b.loose === 'function' ? b.loose() : b;
    return volatileField(loosed);
  };

  return z.object({
    dbPath: looseStr(''),
    roleId: volatileStr('companion-default'),
    toolAccess: volatileField(z.array(z.object({
      name: z.string(),
      scope: z.union(['group', 'private', 'owner']),
      mode: z.union(['allow', 'deny']),
      fingerprint: z.string(),
    })).default([])),
    autoBindDefaultScope: z
      .object({
        enabled: z.boolean().default(false),
        roleId: looseStr('companion-default'),
        audienceId: looseStr(''),
        kind: z.union(['private', 'group', 'role_self', 'session_isolated']).default('private'),
        visibilityPolicy: z
          .union(['private_only', 'group_public', 'role_shared', 'session_isolated'])
          .default('private_only'),
        personId: looseStr(''),
        personName: looseStr(''),
      })
      .default({}),
    sidecar: z
      .object({
        enabled: volatileBool(true),
        url: looseStr(''),
        authToken: volatileSecret(),
        pythonBin: looseStr(''),
        pythonRootDir: looseStr(''),
        host: looseStr('127.0.0.1'),
        port: z.number().default(0),
        budgetMs: volatileNum(250, 50),
      })
      .default({}),
    apiServer: z
      .object({
        enabled: z.boolean().default(false),
        host: looseStr('127.0.0.1'),
        port: z.number().default(3789),
        authToken: looseStr(''),
        authTokenEnv: looseStr('COMPANION_API_TOKEN'),
        staticDir: looseStr(''),
      })
      .default({}),
    embeddings: z
      .object({
        protocol: volatileUnion(['auto', 'openai', 'ollama', 'gemini', 'dashscope', 'cohere', 'local_hash'], 'auto'),
        baseUrl: volatileStr(''),
        apiKey: volatileSecret(),
        apiKeyEnv: volatileStr(''),
        model: volatileStr(''),
        outputDims: volatileNum(0, 0),
        timeoutMs: volatileNum(8000, 200),
        localDims: volatileNum(128, 32),
      })
      .default({}),
    llmRoute: z
      .object({
        provider: volatileStr(''),
        model: volatileStr(''),
      })
      .default({}),
    l0Persona: z
      .object({
        roleName: volatileStr(''),
        personaBrief: volatileStr(''),
        sampleUtterances: volatileField(z.array(z.string()).default([])),
        autoCompileViaLlm: volatileBool(false),
      })
      .default({}),
    // Volatile top-level & nested experiment controls (hot-reloaded without restarting Cordis fiber)
    guardrailMode: volatileUnion(['suspended_research', 'compliant_guarded'], 'suspended_research'),
    strictPrivacyIsolation: volatileBool(true),
    reasoningEffort: volatileUnion(['off', 'low', 'medium', 'high', 'max'], 'high'),
    highThinkingMaxTokensFloor: volatileNum(8192, 1024),
    decisionBackend: volatileUnion(['dsh_llm', 'openai_chat', 'ollama', 'http_classifier', 'local_onnx', 'rule_only'], 'dsh_llm'),
    decisionGroupThreshold: volatileNum(DEFAULT_DECISION_GATE_CONFIG.groupReplyThreshold, 0),
    decisionDebounceThreshold: volatileNum(0.65, 0),
    decisionMaxTokens: volatileNum(48, 32),
    decisionEndpointUrl: volatileField(looseStr('')),
    scpMode: volatileUnion(['off', 'scp_idiographic', 'scp_pooled_ablation'], 'scp_idiographic'),
    temporalMode: volatileUnion(['off', 'chronos_only', 'aion_only', 'chronos_aion_gated'], 'chronos_aion_gated'),
    transparencyLevel: volatileUnion(['opaque', 'reactive_honest', 'proactive_transparent'], 'reactive_honest'),
    evolutionMode: volatileUnion(['off', 'observe', 'auto'], 'observe'),
    maxCueChars: volatileNum(400, 120),
    idleFoldMinutes: volatileNum(15, 1),
    sidecarBudgetMs: volatileNum(250, 50),
    channelMemoryEnabled: volatileBool(false),
    minUserSlots: volatileNum(1, 0),
    minChannelSlots: volatileNum(1, 0),
    mmrLambda: volatileNum(0.7, 0.1),
    dynamicRouteWeighting: volatileBool(true),
    recallTraceEnabled: volatileBool(true),
    experiment: z
      .object({
        guardrailMode: volatileUnion(['suspended_research', 'compliant_guarded'], 'suspended_research'),
        strictPrivacyIsolation: volatileBool(true),
        reasoningEffort: volatileUnion(['off', 'low', 'medium', 'high', 'max'], 'high'),
        highThinkingMaxTokensFloor: volatileNum(8192, 1024),
        decisionBackend: volatileUnion(['dsh_llm', 'openai_chat', 'ollama', 'http_classifier', 'local_onnx', 'rule_only'], 'dsh_llm'),
        decisionHttpProtocol: volatileUnion(['auto', 'laya', 'jev', 'rerank'], 'auto'),
        decisionFallbackToDsh: volatileBool(true),
        decisionGroupThreshold: volatileNum(DEFAULT_DECISION_GATE_CONFIG.groupReplyThreshold, 0),
        decisionDebounceThreshold: volatileNum(0.65, 0),
        decisionMaxTokens: volatileNum(48, 32),
        decisionEndpointUrl: volatileField(looseStr('')),
        scpMode: volatileUnion(['off', 'scp_idiographic', 'scp_pooled_ablation'], 'scp_idiographic'),
        temporalMode: volatileUnion(['off', 'chronos_only', 'aion_only', 'chronos_aion_gated'], 'chronos_aion_gated'),
        transparencyLevel: volatileUnion(['opaque', 'reactive_honest', 'proactive_transparent'], 'reactive_honest'),
        l1Transport: volatileUnion(['user-state-shift', 'system-in-history-if-supported'], 'user-state-shift'),
        cueCleanupMode: volatileUnion(['cold-boundary', 'every-turn-replace'], 'cold-boundary'),
        maxCueChars: volatileNum(400, 120),
        idleFoldMinutes: volatileNum(15, 1),
        sidecarBudgetMs: volatileNum(250, 50),
        evolutionMode: volatileUnion(['off', 'observe', 'auto'], 'observe'),
        channelMemoryEnabled: volatileBool(false),
        minUserSlots: volatileNum(1, 0),
        minChannelSlots: volatileNum(1, 0),
        mmrLambda: volatileNum(0.7, 0.1),
        dynamicRouteWeighting: volatileBool(true),
        recallTraceEnabled: volatileBool(true),
      })
      .default({}),
    decision: z
      .object({
        enabled: volatileBool(true),
        backend: volatileUnion(['dsh_llm', 'openai_chat', 'ollama', 'http_classifier', 'local_onnx', 'rule_only'], 'dsh_llm'),
        httpProtocol: volatileUnion(['auto', 'laya', 'jev', 'rerank'], 'auto'),
        fallbackToDshOnError: volatileBool(true),
        dshProvider: volatileStr(''),
        dshModel: volatileStr(''),
        provider: volatileStr(''),
        model: volatileStr(''),
        groupReplyThreshold: volatileNum(DEFAULT_DECISION_GATE_CONFIG.groupReplyThreshold, 0),
        debounceCompleteThreshold: volatileNum(0.65, 0),
        maxTokens: volatileNum(48, 32),
        timeoutMs: volatileNum(1200, 100),
        endpointUrl: volatileField(looseStr('')),
        apiKey: volatileSecret(),
        apiKeyEnv: volatileStr(''),
        onnxModelPath: volatileStr(''),
      })
      .default({}),
    debounce: z
      .object({
        enabled: volatileBool(true),
        minMs: volatileNum(1500, 0),
        maxMs: volatileNum(4000, 0),
        totalCeilingMs: volatileNum(8000, 0),
        maxMergedChars: volatileNum(8000, 200),
      })
      .default({}),
    fastGate: z
      .object({
        privateClosingWindowSec: volatileNum(DEFAULT_FAST_GATE_CONFIG.privateClosingWindowSec, 0),
        groupHighIntensityWindowSec: volatileNum(DEFAULT_FAST_GATE_CONFIG.groupHighIntensityWindowSec, 10),
        groupHighIntensityThreshold: volatileNum(DEFAULT_FAST_GATE_CONFIG.groupHighIntensityThreshold, 1),
        groupHighIntensityCooldownSec: volatileNum(DEFAULT_FAST_GATE_CONFIG.groupHighIntensityCooldownSec, 10),
        groupInterjectMinIntervalSec: volatileNum(DEFAULT_FAST_GATE_CONFIG.groupInterjectMinIntervalSec, 5),
        groupInterjectMaxDaily: volatileNum(DEFAULT_FAST_GATE_CONFIG.groupInterjectMaxDaily, 1),
        groupFeedbackWindowSec: volatileNum(DEFAULT_FAST_GATE_CONFIG.groupFeedbackWindowSec, 30),
        groupFeedbackIgnoreTurns: volatileNum(DEFAULT_FAST_GATE_CONFIG.groupFeedbackIgnoreTurns, 1),
        groupQuietSeconds: volatileNum(DEFAULT_FAST_GATE_CONFIG.groupQuietSeconds, 30),
        groupHabitMode: volatileUnion(['off','observe','apply'], 'observe'),
        groupGlossaryMode: volatileUnion(['off','observe','ask'], DEFAULT_FAST_GATE_CONFIG.groupGlossaryMode),
      })
      .default({}),
  });
}

async function loadOptionalSchemasteryConfig()               {
  const spec = '@deepseek-ai/schemastery';
  const candidates           = [spec];
  const anchorFiles           = [
    join(process.cwd(), 'package.json'),
    import.meta.url,
  ];
  if (process.env.DSH_HOME) {
    anchorFiles.push(join(process.env.DSH_HOME, 'profiles', 'package.json'));
  }

  // Locate DSH host's own package tree (covers global `npm install -g @deepseek-ai/dsh`, NVM, and symlinked bins)
  const rootsToWalk           = [];
  if (process.argv[1]) {
    try {
      rootsToWalk.push(dirname(realpathSync(process.argv[1])));
    } catch {
      rootsToWalk.push(dirname(process.argv[1]));
    }
  }
  rootsToWalk.push(
    resolve(dirname(process.execPath), '..', 'lib', 'node_modules', '@deepseek-ai', 'dsh'),
    resolve(dirname(process.execPath), 'node_modules', '@deepseek-ai', 'dsh'),
  );

  for (const startDir of rootsToWalk) {
    let cur = startDir;
    for (let depth = 0; depth < 6; depth += 1) {
      const pkg = join(cur, 'package.json');
      if (existsSync(pkg)) anchorFiles.push(pkg);
      const nestedDshPkg = join(cur, 'node_modules', '@deepseek-ai', 'dsh', 'package.json');
      if (existsSync(nestedDshPkg)) anchorFiles.push(nestedDshPkg);
      const parent = dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  }

  for (const anchor of anchorFiles) {
    try {
      const req = createRequire(anchor);
      const resolved = req.resolve(spec);
      const href = pathToFileURL(resolved).href;
      if (!candidates.includes(href)) candidates.push(href);
    } catch {
      // Ignore anchor when schemastery is not reachable from it
    }
  }

  for (const target of candidates) {
    try {
      const mod = (await import(target))                                 ;
      const z = mod.default ?? (mod                              );
      if (z && typeof z.object === 'function') {
        return buildCompanionConfigSchema(z);
      }
    } catch {
      // Try next resolution candidate
    }
  }

  // Zero-dependency standalone fallback implementing Standard Schema v1 for Cordis 4
  const fallbackFn = (raw                          ) => resolveCompanionLabConfig(raw);
  Object.defineProperty(fallbackFn, '~standard', {
    enumerable: true,
    value: {
      version: 1,
      vendor: 'dsh-companion-lab',
      validate(value         ) {
        return { value: resolveCompanionLabConfig(value                                       ) };
      },
    },
  });
  return fallbackFn;
}

/**
 * Cordis-discoverable `Config` schema export:
 *   - Inside a DeepSeek Harness host: a real `@deepseek-ai/schemastery` schema with `.volatile()` fields.
 *   - Standalone without `node_modules`: a callable resolver function.
 */
export const Config      = await loadOptionalSchemasteryConfig();
                                          


//# sourceURL=packages\core\src\config.ts