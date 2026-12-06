import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
             
                      
            
                
                  
                   
                           
                                     
import { DEFAULT_DEBOUNCE_POLICY,                     } from './debounce.js';
import { DEFAULT_DECISION_GATE_CONFIG,                         } from './decision-gate.js';
import { DEFAULT_FAST_GATE_CONFIG,                     } from './fast-gate.js';

                                      
                          
                              
                                                                        
                                              
                                    
                               
 

                                  
                            
                         
                         
                              
                                 
                              
 

                                     
                          
                           
                                                      
                                       
                     
                              
                          
                                
                                
                                    
                           
                           
                              
    
                         
                              
                             
                                
                            
                                
    
                       
                               
                            
    
                        
                               
                                   
                                                  
                                         
    
                                                
                                                  
                                              
                                              
 

export function defaultCompanionLabConfig(dbPath        )                     {
  return {
    dbPath,
    roleId: 'companion-default',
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
  const rawAutoBindRaw = unwrapConfigValue(input.autoBindDefaultScope);
  const rawAutoBind =
    rawAutoBindRaw && typeof rawAutoBindRaw === 'object'
      ? (rawAutoBindRaw                           )
      : null;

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

  const l0RoleName = readStr(rawL0.roleName);
  const l0Brief = readStr(rawL0.personaBrief);
  const l0UtterancesRaw = unwrapConfigValue(rawL0.sampleUtterances);
  const llmProvider = readStr(rawLlmRoute.provider);
  const llmModel = readStr(rawLlmRoute.model);

  return {
    dbPath: base.dbPath,
    roleId: resolvedRoleId,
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
      baseUrl: readStr(rawEmb.baseUrl)?.trim() || undefined,
      apiKey: readStr(rawEmb.apiKey),
      apiKeyEnv: readStr(rawEmb.apiKeyEnv)?.trim() || undefined,
      model: readStr(rawEmb.model)?.trim() || undefined,
      localDims: readNum(rawEmb.localDims) ?? base.embeddings?.localDims,
    },
    llmRoute:
      llmProvider || llmModel
        ? {
            provider: llmProvider,
            model: llmModel,
          }
        : undefined,
    l0Persona:
      l0Brief || l0RoleName || Array.isArray(l0UtterancesRaw)
        ? {
            roleName: l0RoleName,
            personaBrief: l0Brief,
            sampleUtterances: Array.isArray(l0UtterancesRaw)
              ? l0UtterancesRaw.map((s) => String(s))
              : undefined,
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
      decisionBackend:
        readEnum(rawExp.decisionBackend, ['dsh_llm', 'http_classifier', 'local_onnx', 'rule_only']) ??
        readEnum(input.decisionBackend, ['dsh_llm', 'http_classifier', 'local_onnx', 'rule_only']) ??
        readEnum(rawDecision.backend, ['dsh_llm', 'http_classifier', 'local_onnx', 'rule_only']) ??
        base.experiment.decisionBackend ??
        'dsh_llm',
      decisionGroupThreshold:
        readNum(rawExp.decisionGroupThreshold) ??
        readNum(input.decisionGroupThreshold) ??
        readNum(rawDecision.groupReplyThreshold) ??
        base.experiment.decisionGroupThreshold ??
        0.55,
      decisionDebounceThreshold:
        readNum(rawExp.decisionDebounceThreshold) ??
        readNum(input.decisionDebounceThreshold) ??
        readNum(rawDecision.debounceCompleteThreshold) ??
        base.experiment.decisionDebounceThreshold ??
        0.65,
      decisionMaxTokens: Math.max(
        32,
        Math.min(
          64,
          Math.round(
            readNum(rawExp.decisionMaxTokens) ??
              readNum(input.decisionMaxTokens) ??
              readNum(rawDecision.maxTokens) ??
              base.experiment.decisionMaxTokens ??
              48,
          ),
        ),
      ),
      decisionEndpointUrl: (
        readStr(rawExp.decisionEndpointUrl) ??
        readStr(input.decisionEndpointUrl) ??
        readStr(rawDecision.endpointUrl) ??
        base.experiment.decisionEndpointUrl ??
        ''
      ).trim(),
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
      ...DEFAULT_DECISION_GATE_CONFIG,
      ...(Object.keys(rawDecision).length > 0 ? (rawDecision                               ) : {}),
      backend:
        readEnum(rawExp.decisionBackend, ['dsh_llm', 'http_classifier', 'local_onnx', 'rule_only']) ??
        readEnum(input.decisionBackend, ['dsh_llm', 'http_classifier', 'local_onnx', 'rule_only']) ??
        readEnum(rawDecision.backend, ['dsh_llm', 'http_classifier', 'local_onnx', 'rule_only']) ??
        DEFAULT_DECISION_GATE_CONFIG.backend,
    },
    debounce: {
      ...DEFAULT_DEBOUNCE_POLICY,
      ...(readObj(input.debounce)                           ),
    },
    fastGate: {
      ...DEFAULT_FAST_GATE_CONFIG,
      ...(readObj(input.fastGate)                           ),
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
    roleId: looseStr('companion-default'),
    autoBindDefaultScope: z.object({
      enabled: z.boolean().default(false),
      roleId: z.string(),
      audienceId: z.string(),
      kind: z.union(['private', 'group', 'role_self', 'session_isolated']).default('private'),
      visibilityPolicy: z
        .union(['private_only', 'group_public', 'role_shared', 'session_isolated'])
        .default('private_only'),
      personId: z.string(),
      personName: z.string(),
    }),
    sidecar: z
      .object({
        enabled: z.boolean().default(true),
        url: z.string(),
        authToken: z.string(),
        pythonBin: z.string(),
        pythonRootDir: z.string(),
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
        authToken: z.string(),
        authTokenEnv: looseStr('COMPANION_API_TOKEN'),
        staticDir: z.string(),
      })
      .default({}),
    embeddings: z
      .object({
        baseUrl: z.string(),
        apiKeyEnv: z.string(),
        model: z.string(),
        localDims: z.number().min(32).default(128),
      })
      .default({}),
    llmRoute: z.object({
      provider: z.string(),
      model: z.string(),
    }),
    l0Persona: z.object({
      roleName: z.string(),
      personaBrief: z.string(),
      sampleUtterances: z.array(z.string()),
      autoCompileViaLlm: z.boolean().default(false),
    }),
    // Volatile top-level & nested experiment controls (hot-reloaded without restarting Cordis fiber)
    guardrailMode: volatileUnion(['suspended_research', 'compliant_guarded'], 'suspended_research'),
    strictPrivacyIsolation: volatileBool(true),
    reasoningEffort: volatileUnion(['off', 'low', 'medium', 'high', 'max'], 'high'),
    highThinkingMaxTokensFloor: volatileNum(8192, 1024),
    decisionBackend: volatileUnion(['dsh_llm', 'http_classifier', 'local_onnx', 'rule_only'], 'dsh_llm'),
    decisionGroupThreshold: volatileNum(0.6, 0),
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
        decisionBackend: volatileUnion(['dsh_llm', 'http_classifier', 'local_onnx', 'rule_only'], 'dsh_llm'),
        decisionGroupThreshold: volatileNum(0.6, 0),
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
        backend: volatileUnion(['dsh_llm', 'http_classifier', 'local_onnx', 'rule_only'], 'dsh_llm'),
        groupReplyThreshold: volatileNum(0.55, 0),
        debounceCompleteThreshold: volatileNum(0.65, 0),
        maxTokens: volatileNum(48, 32),
        timeoutMs: volatileNum(1200, 100),
        endpointUrl: volatileField(looseStr('')),
        apiKeyEnv: looseStr(''),
        onnxModelPath: looseStr(''),
      })
      .default({}),
    debounce: z
      .object({
        enabled: z.boolean().default(true),
        minMs: z.number().min(0).default(1500),
        maxMs: z.number().min(0).default(4000),
        totalCeilingMs: z.number().min(0).default(8000),
        maxMergedChars: z.number().min(200).default(8000),
      })
      .default({}),
    fastGate: z
      .object({
        groupHighIntensityWindowSec: z.number().min(10).default(120),
        groupHighIntensityThreshold: z.number().min(1).default(4),
        groupHighIntensityCooldownSec: z.number().min(10).default(180),
      })
      .default({}),
  });
}

async function loadOptionalSchemasteryConfig()               {
  const spec = '@deepseek-ai/schemastery';
  const candidates           = [spec];
  try {
    const req = createRequire(join(process.cwd(), 'package.json'));
    const resolved = req.resolve(spec);
    candidates.push(pathToFileURL(resolved).href);
  } catch {
    // Ignore when cwd has no host node_modules
  }
  if (process.env.DSH_HOME) {
    try {
      const req = createRequire(join(process.env.DSH_HOME, 'profiles', 'package.json'));
      const resolved = req.resolve(spec);
      candidates.push(pathToFileURL(resolved).href);
    } catch {
      // Ignore if profile fallback does not include schemastery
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