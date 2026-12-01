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
      decisionGroupThreshold: 0.55,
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

/**
 * Normalize either a structured `CompanionLabConfig` or a Cordis YAML patch config
 * (where experimental knobs may live either under `experiment.*` or flat at top level).
 */
export function resolveCompanionLabConfig(raw                                                          )                     {
  const input = (raw ?? {})                           ;
  const resolvedDbPath =
    typeof input.dbPath === 'string' && input.dbPath.trim().length > 0
      ? input.dbPath.trim()
      : process.env.DSH_HOME && process.env.DSH_HOME.trim().length > 0
        ? join(process.env.DSH_HOME.trim(), 'companion-lab', 'companion.sqlite3')
        : ':memory:';
  const base = defaultCompanionLabConfig(resolvedDbPath);

  const rawSidecar = (input.sidecar && typeof input.sidecar === 'object' ? input.sidecar : {})                           ;
  const rawApiServer = (input.apiServer && typeof input.apiServer === 'object' ? input.apiServer : {})                           ;
  const rawExp = (input.experiment && typeof input.experiment === 'object' ? input.experiment : {})                           ;
  const rawScp = (input.scp && typeof input.scp === 'object' ? input.scp : {})                           ;
  const rawTemporal = (input.temporal && typeof input.temporal === 'object' ? input.temporal : {})                           ;
  const rawRecObs = (input.recursiveObs && typeof input.recursiveObs === 'object' ? input.recursiveObs : {})                           ;
  const rawPrompt = (input.prompt && typeof input.prompt === 'object' ? input.prompt : {})                           ;
  const rawEvolution = (input.evolution && typeof input.evolution === 'object' ? input.evolution : {})                           ;
  const rawEmb = (input.embeddings && typeof input.embeddings === 'object' ? input.embeddings : {})                           ;
  const rawLlmRoute = (input.llmRoute && typeof input.llmRoute === 'object' ? input.llmRoute : {})                           ;
  const rawL0 = (input.l0Persona && typeof input.l0Persona === 'object' ? input.l0Persona : {})                           ;
  const rawDecision = (input.decision && typeof input.decision === 'object' ? input.decision : {})                           ;
  const rawAutoBind =
    input.autoBindDefaultScope && typeof input.autoBindDefaultScope === 'object'
      ? (input.autoBindDefaultScope                           )
      : null;

  const sidecarBudgetMs = Number(
    (typeof rawSidecar.budgetMs === 'number' && rawSidecar.budgetMs !== base.sidecar.budgetMs
      ? rawSidecar.budgetMs
      : undefined) ??
      rawExp.sidecarBudgetMs ??
      input.sidecarBudgetMs ??
      rawSidecar.budgetMs ??
      base.experiment.sidecarBudgetMs,
  );

  const autoBindEnabled =
    rawAutoBind !== null &&
    rawAutoBind.enabled !== false &&
    typeof rawAutoBind.audienceId === 'string' &&
    rawAutoBind.audienceId.trim().length > 0;

  const autoBindDefaultScope                                  = autoBindEnabled
    ? {
        roleId: String(rawAutoBind .roleId ?? input.roleId ?? base.roleId ?? 'companion-default'),
        audienceId: String(rawAutoBind .audienceId),
        kind: (rawAutoBind .kind                               ) ?? 'private',
        visibilityPolicy: (rawAutoBind .visibilityPolicy                    ) ?? 'private_only',
        personId: rawAutoBind .personId == null ? null : String(rawAutoBind .personId),
        personName: rawAutoBind .personName == null ? undefined : String(rawAutoBind .personName),
      }
    : undefined;

  return {
    dbPath: base.dbPath,
    roleId: typeof input.roleId === 'string' && input.roleId.trim() ? input.roleId.trim() : base.roleId,
    autoBindDefaultScope,
    apiServer: {
      enabled: rawApiServer.enabled !== undefined ? Boolean(rawApiServer.enabled) : Boolean(base.apiServer?.enabled ?? false),
      host:
        typeof rawApiServer.host === 'string' && rawApiServer.host.trim()
          ? rawApiServer.host.trim()
          : base.apiServer?.host ?? '127.0.0.1',
      port:
        typeof rawApiServer.port === 'number' && Number.isFinite(rawApiServer.port)
          ? rawApiServer.port
          : base.apiServer?.port ?? 3789,
      authToken:
        typeof rawApiServer.authToken === 'string' && rawApiServer.authToken.trim()
          ? rawApiServer.authToken.trim()
          : undefined,
      authTokenEnv:
        typeof rawApiServer.authTokenEnv === 'string' && rawApiServer.authTokenEnv.trim()
          ? rawApiServer.authTokenEnv.trim()
          : undefined,
      staticDir:
        typeof rawApiServer.staticDir === 'string' && rawApiServer.staticDir.trim()
          ? rawApiServer.staticDir.trim()
          : undefined,
    },
    sidecar: {
      enabled: rawSidecar.enabled !== undefined ? Boolean(rawSidecar.enabled) : base.sidecar.enabled,
      url: typeof rawSidecar.url === 'string' && rawSidecar.url.trim() ? rawSidecar.url.trim() : undefined,
      authToken: typeof rawSidecar.authToken === 'string' ? rawSidecar.authToken : undefined,
      pythonBin: typeof rawSidecar.pythonBin === 'string' && rawSidecar.pythonBin.trim() ? rawSidecar.pythonBin.trim() : undefined,
      pythonRootDir:
        typeof rawSidecar.pythonRootDir === 'string' && rawSidecar.pythonRootDir.trim()
          ? rawSidecar.pythonRootDir.trim()
          : undefined,
      host: typeof rawSidecar.host === 'string' ? rawSidecar.host : base.sidecar.host,
      port: typeof rawSidecar.port === 'number' ? rawSidecar.port : base.sidecar.port,
      budgetMs: Number.isFinite(sidecarBudgetMs) ? Math.max(50, sidecarBudgetMs) : base.sidecar.budgetMs,
    },
    embeddings: {
      baseUrl: typeof rawEmb.baseUrl === 'string' && rawEmb.baseUrl.trim() ? rawEmb.baseUrl.trim() : undefined,
      apiKey: typeof rawEmb.apiKey === 'string' ? rawEmb.apiKey : undefined,
      apiKeyEnv: typeof rawEmb.apiKeyEnv === 'string' && rawEmb.apiKeyEnv.trim() ? rawEmb.apiKeyEnv.trim() : undefined,
      model: typeof rawEmb.model === 'string' && rawEmb.model.trim() ? rawEmb.model.trim() : undefined,
      localDims: typeof rawEmb.localDims === 'number' ? rawEmb.localDims : base.embeddings?.localDims,
    },
    llmRoute:
      rawLlmRoute.provider || rawLlmRoute.model
        ? {
            provider: typeof rawLlmRoute.provider === 'string' ? rawLlmRoute.provider : undefined,
            model: typeof rawLlmRoute.model === 'string' ? rawLlmRoute.model : undefined,
          }
        : undefined,
    l0Persona:
      rawL0.personaBrief || rawL0.roleName || Array.isArray(rawL0.sampleUtterances)
        ? {
            roleName: typeof rawL0.roleName === 'string' ? rawL0.roleName : undefined,
            personaBrief: typeof rawL0.personaBrief === 'string' ? rawL0.personaBrief : undefined,
            sampleUtterances: Array.isArray(rawL0.sampleUtterances)
              ? rawL0.sampleUtterances.map((s) => String(s))
              : undefined,
            autoCompileViaLlm:
              rawL0.autoCompileViaLlm !== undefined ? Boolean(rawL0.autoCompileViaLlm) : false,
          }
        : undefined,
    experiment: {
      scpMode: (rawExp.scpMode ?? input.scpMode ?? rawScp.mode ?? base.experiment.scpMode)                                       ,
      temporalMode: (rawExp.temporalMode ??
        input.temporalMode ??
        rawTemporal.mode ??
        base.experiment.temporalMode)                                            ,
      transparencyLevel: (rawExp.transparencyLevel ??
        input.transparencyLevel ??
        rawRecObs.transparencyLevel ??
        base.experiment.transparencyLevel)                                                 ,
      l1Transport: (rawExp.l1Transport ??
        input.l1Transport ??
        rawPrompt.l1Transport ??
        base.experiment.l1Transport)                                           ,
      cueCleanupMode: (rawExp.cueCleanupMode ??
        input.cueCleanupMode ??
        rawPrompt.cueCleanupMode ??
        base.experiment.cueCleanupMode)                                              ,
      maxCueChars: Number(rawExp.maxCueChars ?? input.maxCueChars ?? rawPrompt.maxCueChars ?? base.experiment.maxCueChars),
      idleFoldMinutes: Number(
        rawExp.idleFoldMinutes ?? input.idleFoldMinutes ?? rawTemporal.idleFoldMinutes ?? base.experiment.idleFoldMinutes,
      ),
      sidecarBudgetMs: Number.isFinite(sidecarBudgetMs) ? Math.max(50, sidecarBudgetMs) : base.experiment.sidecarBudgetMs,
      evolutionMode: (rawExp.evolutionMode ??
        input.evolutionMode ??
        rawEvolution.mode ??
        base.experiment.evolutionMode)                                             ,
      guardrailMode: ((rawExp.guardrailMode ?? input.guardrailMode) === 'compliant_guarded'
        ? 'compliant_guarded'
        : (rawExp.guardrailMode ?? input.guardrailMode) === 'suspended_research'
          ? 'suspended_research'
          : base.experiment.guardrailMode)                 ,
      strictPrivacyIsolation:
        rawExp.strictPrivacyIsolation !== undefined
          ? Boolean(rawExp.strictPrivacyIsolation)
          : input.strictPrivacyIsolation !== undefined
            ? Boolean(input.strictPrivacyIsolation)
            : Boolean(base.experiment.strictPrivacyIsolation ?? true),
      reasoningEffort: (() => {
        const rawEff = rawExp.reasoningEffort ?? input.reasoningEffort;
        if (rawEff === null || rawEff === 'off' || rawEff === 'none') return null;
        if (rawEff === 'low' || rawEff === 'medium' || rawEff === 'high' || rawEff === 'max') {
          return rawEff                   ;
        }
        return base.experiment.reasoningEffort ?? 'high';
      })(),
      highThinkingMaxTokensFloor: Math.max(
        1024,
        Number(
          rawExp.highThinkingMaxTokensFloor ??
            input.highThinkingMaxTokensFloor ??
            base.experiment.highThinkingMaxTokensFloor ??
            8192,
        ),
      ),
      decisionBackend: (() => {
        const rawB = rawExp.decisionBackend ?? input.decisionBackend ?? rawDecision.backend;
        if (
          rawB === 'dsh_llm' ||
          rawB === 'http_classifier' ||
          rawB === 'local_onnx' ||
          rawB === 'rule_only'
        ) {
          return rawB                       ;
        }
        return base.experiment.decisionBackend ?? 'dsh_llm';
      })(),
      decisionGroupThreshold: Number(
        rawExp.decisionGroupThreshold ??
          input.decisionGroupThreshold ??
          rawDecision.groupReplyThreshold ??
          base.experiment.decisionGroupThreshold ??
          0.55,
      ),
      decisionDebounceThreshold: Number(
        rawExp.decisionDebounceThreshold ??
          input.decisionDebounceThreshold ??
          rawDecision.debounceCompleteThreshold ??
          base.experiment.decisionDebounceThreshold ??
          0.65,
      ),
      decisionMaxTokens: Math.max(
        32,
        Math.min(
          64,
          Number(
            rawExp.decisionMaxTokens ??
              input.decisionMaxTokens ??
              rawDecision.maxTokens ??
              base.experiment.decisionMaxTokens ??
              48,
          ),
        ),
      ),
      decisionEndpointUrl: String(
        rawExp.decisionEndpointUrl ??
          input.decisionEndpointUrl ??
          rawDecision.endpointUrl ??
          base.experiment.decisionEndpointUrl ??
          '',
      ),
      channelMemoryEnabled:
        rawExp.channelMemoryEnabled !== undefined
          ? Boolean(rawExp.channelMemoryEnabled)
          : input.channelMemoryEnabled !== undefined
            ? Boolean(input.channelMemoryEnabled)
            : Boolean(base.experiment.channelMemoryEnabled ?? false),
      minUserSlots: Math.max(
        0,
        Math.min(
          10,
          Math.floor(
            Number(
              rawExp.minUserSlots ?? input.minUserSlots ?? base.experiment.minUserSlots ?? 1,
            ),
          ),
        ),
      ),
      minChannelSlots: Math.max(
        0,
        Math.min(
          10,
          Math.floor(
            Number(
              rawExp.minChannelSlots ?? input.minChannelSlots ?? base.experiment.minChannelSlots ?? 1,
            ),
          ),
        ),
      ),
      mmrLambda: Math.max(
        0.1,
        Math.min(
          1.0,
          Number(rawExp.mmrLambda ?? input.mmrLambda ?? base.experiment.mmrLambda ?? 0.7),
        ),
      ),
      dynamicRouteWeighting:
        rawExp.dynamicRouteWeighting !== undefined
          ? Boolean(rawExp.dynamicRouteWeighting)
          : input.dynamicRouteWeighting !== undefined
            ? Boolean(input.dynamicRouteWeighting)
            : Boolean(base.experiment.dynamicRouteWeighting ?? true),
      recallTraceEnabled:
        rawExp.recallTraceEnabled !== undefined
          ? Boolean(rawExp.recallTraceEnabled)
          : input.recallTraceEnabled !== undefined
            ? Boolean(input.recallTraceEnabled)
            : Boolean(base.experiment.recallTraceEnabled ?? true),
    },
    decision: {
      ...DEFAULT_DECISION_GATE_CONFIG,
      ...(input.decision && typeof input.decision === 'object' ? (input.decision                               ) : {}),
      backend: (() => {
        const rawB = rawExp.decisionBackend ?? input.decisionBackend ?? rawDecision.backend;
        if (
          rawB === 'dsh_llm' ||
          rawB === 'http_classifier' ||
          rawB === 'local_onnx' ||
          rawB === 'rule_only'
        ) {
          return rawB                       ;
        }
        return DEFAULT_DECISION_GATE_CONFIG.backend;
      })(),
    },
    debounce: {
      ...DEFAULT_DEBOUNCE_POLICY,
      ...(input.debounce && typeof input.debounce === 'object' ? (input.debounce                           ) : {}),
    },
    fastGate: {
      ...DEFAULT_FAST_GATE_CONFIG,
      ...(input.fastGate && typeof input.fastGate === 'object' ? (input.fastGate                           ) : {}),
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
    decisionGroupThreshold: volatileNum(0.55, 0),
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
        decisionGroupThreshold: volatileNum(0.55, 0),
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