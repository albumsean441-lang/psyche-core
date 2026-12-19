import { createHash, randomUUID } from 'node:crypto';
import { admitRoute,                     } from './route-admission.js';
import { CompanionToolAccess, currentImHub,               } from './tool-access.js';
import { createUtilityTools } from './utility-tools.js';
import { cacheUsage, lastRsiObservation, observeRsi } from './rsi-observer.js';
import { GroupExpressionLearning, expressionRooms,                                           } from './group-expression.js';
import { expressionRoute } from './expression-route.js';
import { GroupGlossary,                              } from './group-glossary.js';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COMPANION_BRIDGE_CONTRACT_VERSION,
  PSYCHE_COMPANION_SERVICE_KEY,
                             
                           
                                
                              
                          
                           
                           
                             
                  
                              
                               
                     
                             
                            
                       
                               
                           
                            
                                    
                       
                        
                        
                                
                   
                    
                     
                 
                        
                                
} from '../../protocol/src/index.js';
import {
  CompanionStorage,
  TOKENIZER_VERSION,
  buildFtsMatchExpr,
  tokenize,
                                
} from '../../storage/src/index.js';
import {
  GovernanceLedger,
  ProviderCircuitBreaker,
                        
} from '../../governance/src/index.js';
import {
  SparseCueEmitter,
  buildFrozenL0Prefix,
  buildL1StateShiftMessage,
  compileAndLockL0Revision,
  computeStyleTelemetry,
  planDeliveryPacing,
  sanitizeOutboundReply,
  segmentReply,
                    
                      
} from '../../prompt/src/index.js';
import {
  AgenticRecallBudget,
  CompanionColdCompactor,
  ProfileManager,
  computeLocalHashEmbedding,
  createDefaultEmbeddingProvider,
  embeddingContentHash,
  executeForgetLongTermMemory,
  executeMemorizeLongTermMemory,
  executeReadMemoryEvidence,
  executeRecallLongTermMemory,
  executeRecallRead,
  executeUpdateUserProfile,
  extractMemoriesFromTurns,
  readDshSessionEvents,
                    
                          
                             
                         
                                
                                  
                              
                          
                                
                             
} from '../../memory/src/index.js';
import {
  SidecarClient,
  SidecarProcessManager,
  resolveDefaultPythonBin,
} from '../../sidecar-client/src/index.js';
import {
  CompanionApiServer,
                            
} from '../../api-server/src/index.js';
import {
  Config,
  resolveCompanionLabConfig,
                          
} from './config.js';
import {
  formatContextBudgetReport,
  inspectSessionEvents,
                           
} from './context-inspector.js';
import { InputDebouncer, resolveDebouncePolicyForField,                     } from './debounce.js';
import { DecisionGate,                               } from './decision-gate.js';
import {
  createDshLlmBridge,
                   
                               
} from './dsh-llm-bridge.js';
import { MinimalFastGate, DEFAULT_FAST_GATE_CONFIG, stopsGroupReply } from './fast-gate.js';
import { GroupTrials,                } from './group-trials.js';
import {
  IdentityBindingResolver,
  canonicalImChannel,
  parseDshImSourceFromText,
  extractDshImSourceFromMessages,
  stripInjectedTransportTags,
                           
} from './identity-resolver.js';
import { MultiRoleConfigManager } from './multi-role-config.js';
import { memoryDialogueText } from '../../protocol/src/transport-text.js';
import { readTurnIntent,                 } from './turn-intent.js';
import { directReturnClock, InteractionObservations } from './interaction-observations.js';
import { resolveTemporalAffectPriorsForField } from '../../protocol/src/empirical-priors.js';
import { observedWindow, turnSignals } from './observed-feedback.js';
import { ProactiveEngine } from './proactive.js';
import { RoleLifeEngine } from './role-life.js';
import {
  ExpressionAdoptionService,
  GroupSocialHabitService,
  HarassmentGuard,
  RelationshipGovernanceService,
  evaluateGroupSkipRequest,
} from './social-governance.js';
import {
  CrossWindowBridge,
  DurableEffectRunner,
  SuperAgentOutbox,
} from './superagent-bus.js';
import { EngineeringTicketManager,                              } from './ticket-worker.js';
import {
  LivingCognitiveEngine,
  computeReplyShannonEntropy,
                                    
} from './living-cognitive-engine.js';

                                 
                                                                       
                                                                    
                                                                                     
                                               
                         
                           
                                       
               
                     
                               
                   
                                               
                                                                            
                   
                           
    
              
                                                                   
    
            
                                    
                                    
                                     
    
                                             
                       
                                                        
    
              
                                                      
                                     
    
                  
                                           
                   
                   
                    
                            
                          
                                            
                   
                   
                   
                    
                            
                         
                                 
                   
    
                      
                    
                   
                          
                                           
                
                                        
                                                                                     
        
                                                             
                   
    
              
                       
                            
                   
                          
                                                                                         
                   
    
 

                                            
                       
                        
                                       
                                 
                                                                                 
 

                               
                      
                                          
                                                                                                                       
    
                    
                                                                                                                              
    
                                                                             
                                                                            
 

export const name = 'dsh-companion-lab';
export const inject = ['sessions', 'systemPrompt', 'tools', 'llm'];
export { Config };

function escapeTemplateBraces(text        )         {
  // DSH system-prompt interpolates `{{var}}` strictly; prevent persona text from breaking assembly
  return text.replace(/\{\{/g, '{ {').replace(/\}\}/g, '} }');
}

function wrapL0SectionText(body        )         {
  const safe = escapeTemplateBraces(body.trim());
  if (safe.includes('# Companion Core Persona') && safe.includes('<!-- /companion-l0 -->')) {
    return safe;
  }
  return `# Companion Core Persona (L0 — Frozen)\n${safe}\n<!-- /companion-l0 -->`;
}

function stripUndefinedJson   (value   )    {
  return JSON.parse(JSON.stringify(value))     ;
}

function resolveDefaultPythonRoot()         {
  let cursor = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 7; i += 1) {
    const candidate = resolve(cursor, 'python');
    if (existsSync(resolve(candidate, 'companion_lab', 'server.py'))) {
      return candidate;
    }
    const parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  const cwdCandidate = resolve(process.cwd(), 'python');
  if (existsSync(resolve(cwdCandidate, 'companion_lab', 'server.py'))) {
    return cwdCandidate;
  }
  return resolve(dirname(fileURLToPath(import.meta.url)), '../../../python');
}

function buildDshPluginNoticeMessage(text        , summary        ) {
  const boundedSummary = summary.length <= 120 ? summary : `${summary.slice(0, 119)}…`;
  return Object.freeze({
    id: randomUUID(),
    role: 'user'         ,
    content: Object.freeze([Object.freeze({ type: 'text'         , text })]),
    source: Object.freeze({
      kind: 'plugin:dsh-companion-lab'         ,
      plugin: 'dsh-companion-lab',
      form: 'notice'         ,
      summary: boundedSummary,
    }),
  });
}

function extractTextFromDshMessages(messages                    )         {
  const texts           = [];
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') continue;
    const m = msg                           ;
    const source = m.source && typeof m.source === 'object' ? (m.source                           ) : null;
    const sourceKind = typeof source?.kind === 'string' ? source.kind : '';
    if (
      sourceKind === 'plugin' ||
      sourceKind.startsWith('plugin:') ||
      sourceKind === 'dsh-companion-lab' ||
      sourceKind === 'runtime-context' ||
      sourceKind === 'compact-checkpoint' ||
      sourceKind === 'skill-catalog' ||
      sourceKind === 'time-context' ||
      sourceKind === 'model-selection'
    ) {
      continue;
    }
    if (Array.isArray(m.content)) {
      for (const block of m.content) {
        if (block && typeof block === 'object' && (block                           ).type === 'text') {
          const raw = String((block                           ).text ?? '').trim();
          const cleaned = stripInjectedTransportTags(raw);
          if (cleaned) texts.push(cleaned);
        }
      }
    }
  }
  return texts.join('\n').trim();
}

function registerDshHook(
  ctx                ,
  event        ,
  listener                             ,
)             {
  const onFn = ctx.on                
               
                                    
                                
                 ;
  if (typeof onFn !== 'function') return () => {};
  try {
    return onFn.call(ctx, event, listener, { global: true });
  } catch {
    return onFn.call(ctx, event, listener);
  }
}

function classifyDshErrorToSm(
  message        ,
  statusCode         ,
)                                                                               {
  const lower = message.toLowerCase();
  if (statusCode === 429 || lower.includes('429') || lower.includes('rate limit') || lower.includes('too many requests')) {
    return { outcomeCode: 'SM_RATE_LIMITED_429', vetoLayer: 'provider_rate_limit' };
  }
  if (lower.includes('quota') || lower.includes('insufficient') || lower.includes('balance') || lower.includes('credit')) {
    return { outcomeCode: 'SM_QUOTA_EXHAUSTED', vetoLayer: 'quota_pool' };
  }
  if (lower.includes('circuit')) {
    return { outcomeCode: 'SM_CIRCUIT_BREAKER', vetoLayer: 'circuit_breaker' };
  }
  if (
    lower.includes('refus') ||
    lower.includes('content_filter') ||
    lower.includes('content filter') ||
    lower.includes('safety') ||
    lower.includes('policy')
  ) {
    return { outcomeCode: 'SM_REFUSAL_CLASSIFIER', vetoLayer: 'runtime_classifier' };
  }
  return { outcomeCode: 'SM_UPSTREAM_OUTAGE', vetoLayer: 'upstream' };
}

                                                                                  

                                           
                                                                                              
                                  
                        
                      
                      
 

export function parseProviderModelRef(
  provider         ,
  model         ,
  allowSlashWithModel = false,
)                     {
  const p = provider?.trim() ?? '';
  const m = model?.trim() ?? '';
  if (p && m && !allowSlashWithModel) {
    return { provider: p, model: m };
  }
  const slashIdx = p.indexOf('/');
  if (slashIdx > 0 && slashIdx < p.length - 1 && (!m || allowSlashWithModel)) {
    return {
      provider: p.slice(0, slashIdx).trim(),
      model: p.slice(slashIdx + 1).trim(),
    };
  }
  if (p && m) {
    return { provider: p, model: m };
  }
  return null;
}

                 
                               
                   
                   
                                        
                 
               
                   
  

export class CompanionLabRuntime {
  config                    ;
           storage                  ;
           ledger                  ;
           resolver                         ;
           circuitBreaker                        ;
           compactor                        ;
           fastGate                 ;
                   groupTrials             ;
           debouncer                ;
  embedder                   ;
                   injectedEmbedder         ;
                   fetchImpl               ;
          lastDecisionErrorValue                = null;
          lastEmbeddingErrorValue                = null;
          embedderSignature        ;
          l0ConfigSignature        ;
          liveSnapshotSignature        ;
                   liveConfigReader                           ;
           multiRoleConfig                        ;
           effects                     ;
           outbox                  ;
           crossWindow                   ;
           roleLife                ;
           proactive                 ;
           harassment                 ;
           expressionAdoption                           ;
           relationships                               ;
           groupHabits                         ;
           glossary               ;
           expressions                         ;
           tickets                          ;
           decisionGate              ;
           profiles                ;
           cognitive                       ;
          sidecarClient                      ;
                   injectedSidecar         ;
          sidecarProcess                               = null;
          sidecarStartPromise                                       = null;
          sidecarStatusValue                      ;
          sidecarLastErrorValue                = null;
          sidecarRetryAfterMs = 0;
          apiServerInstance                            = null;
          apiServerStartPromise                                              = null;
          apiServerLastErrorValue                = null;
                   nowMsFn              ;
          latestObservedSession                                   = null;
          closed = false;
                   llm             ;
                   decisionLlm             ;
                   workerLlm             ;
          volatileExperiment                          ;
          activeL0TextValue = '';
          activeL0HashValue = '';
                   emitters = new Map                          ();
                   turnBudgets = new Map                                                                        ();
                   steeringStates = new Map                                 ();
                   l1Epochs = new Map                ();
                   lastUserTurnBySession = new Map                                                                      ();
                   activeFollowupIdsBySession = new Map                  ();
                   lastPreparedMetaBySession = new Map 
           
     
                               
                              
                                 
                                   
                                  
                               
                                           
                                             
                                              
                                            
                                         
                                   
                                                    
                                                         
                                                       
                                                 
                                                    
     
   ();
                   observations                         ;
                   imConnectionProbes = new Set               ();

  get imTransportConnected()                 {
    if (!this.imConnectionProbes.size) return null;
    for (const probe of this.imConnectionProbes) {
      try { if (probe()) return true; } catch { /* transport may be disposing */ }
    }
    return false;
  }
                   cachedThetaHashes = new Map                ();
                   observedSessionsById = new Map 
           
                                                                                                                                                     
   ();
                   maintenanceCleanups                 = [];
                   realtimeListeners = new Set                                         ();
                   lastDeliveryPlanBySession = new Map                          ();
                   lastDeliveryReceiptBySession = new Map                               ();
                   admittedSpeakerBySession = new Map          
                                                                                                         
                                                                                     
                           
    ();
                   pendingActByPlan = new Map          
                                                        
    ();
                   pendingGeneration = new Map                                                             ();
                   settledPlans = new Set        ();
                   lastCompletedTurnCueBySession = new Map 
           
     
                              
                                  
                                             
                                              
                                            
     
   ();
          hostMountedApiServer                            = null;
          activeRouteResolverFn                                    = null;
                   replyAuditStats = new Map 
           
     
                         
                                    
                            
                                  
                         
                            
                              
     
   ();

  constructor(
    cfg                    ,
    deps   
                                
                                        
                                      
                                                        
                                        
                                       
                                            
                                    
                                          
                                                           
      = {},
  ) {
    this.config = cfg;
    this.liveConfigReader = deps.liveConfigReader;
    this.injectedEmbedder = Boolean(deps.embedder);
    this.fetchImpl = deps.fetchImpl;
    this.embedderSignature = CompanionLabRuntime.computeEmbeddingSignature(cfg);
    this.l0ConfigSignature = CompanionLabRuntime.computeL0Signature(cfg);
    this.liveSnapshotSignature = CompanionLabRuntime.computeLiveSnapshotSignature(cfg);
    this.nowMsFn = deps.nowMs ?? (() => Date.now());
    this.storage = new CompanionStorage(cfg.dbPath);
    this.storage.open();
    this.observations = new InteractionObservations(this.storage);
    this.ledger = new GovernanceLedger(this.storage);
    this.resolver = new IdentityBindingResolver(this.storage, cfg.roleId);
    this.circuitBreaker = new ProviderCircuitBreaker();
    this.compactor = new CompanionColdCompactor();
    this.fastGate = new MinimalFastGate(this.storage, cfg.fastGate);
    this.groupTrials = new GroupTrials(this.storage, this.fastGate);
    this.debouncer = new InputDebouncer(cfg.debounce, {
      nowMs: deps.nowMs,
      scheduler: deps.scheduler,
    });
    this.multiRoleConfig = new MultiRoleConfigManager(this.storage);
    this.effects = new DurableEffectRunner(this.storage, { nowMs: deps.nowMs });
    this.outbox = new SuperAgentOutbox(this.storage, this.effects, { nowMs: deps.nowMs });
    this.crossWindow = new CrossWindowBridge(this.storage);
    this.roleLife = new RoleLifeEngine(this.storage, this.crossWindow);
    this.proactive = new ProactiveEngine(this.storage, this.roleLife, this.outbox, {
      getGuardrailMode: () => this.guardrailMode,
    });
    this.harassment = new HarassmentGuard(this.storage);
    this.expressionAdoption = new ExpressionAdoptionService(this.storage);
    this.relationships = new RelationshipGovernanceService(this.storage);
    this.groupHabits = new GroupSocialHabitService(this.storage);
    this.glossary = new GroupGlossary(this.storage);
    this.expressions = new GroupExpressionLearning(this.storage, this.expressionAdoption);
    this.profiles = new ProfileManager(this.storage);
    this.llm = deps.llm;
    this.decisionLlm = deps.decisionLlm;
    this.workerLlm = deps.workerLlm;
    this.volatileExperiment = cfg.experiment;
    this.tickets = new EngineeringTicketManager(
      this.storage,
      this.effects,
      this.crossWindow,
      this.outbox,
      {
        nowMs: deps.nowMs,
        resolveWorkerLlm: () => this.workerLlm ?? this.llm,
        getStrictPrivacy: () => this.strictPrivacyIsolation,
        executor: deps.workerExecutor,
      },
    );
    this.decisionGate = new DecisionGate({
      resolveDecisionLlm: () => this.decisionLlm ?? this.llm,
      getSidecar: () => this.sidecarClient,
      fetchImpl: deps.fetchImpl,
      onBackendError: ({ error }) => {
        this.lastDecisionErrorValue = error;
      },
      onBackendSuccess: () => {
        this.lastDecisionErrorValue = null;
      },
      getDefaultConfig: () => ({
        ...this.config.decision,
        backend: this.volatileExperiment.decisionBackend ?? this.config.decision?.backend ?? 'dsh_llm',
        httpProtocol: this.volatileExperiment.decisionHttpProtocol ?? this.config.decision?.httpProtocol ?? 'auto',
        fallbackToDshOnError:
          this.volatileExperiment.decisionFallbackToDsh ?? this.config.decision?.fallbackToDshOnError ?? true,
        groupReplyThreshold:
          this.volatileExperiment.decisionGroupThreshold ?? this.config.decision?.groupReplyThreshold ?? 0.6,
        debounceCompleteThreshold:
          this.volatileExperiment.decisionDebounceThreshold ?? this.config.decision?.debounceCompleteThreshold ?? 0.65,
        maxTokens: this.volatileExperiment.decisionMaxTokens ?? this.config.decision?.maxTokens ?? 48,
        endpointUrl: this.volatileExperiment.decisionEndpointUrl || this.config.decision?.endpointUrl,
      }),
    });

    const embApiKey =
      cfg.embeddings?.apiKey ??
      (cfg.embeddings?.apiKeyEnv ? process.env[cfg.embeddings.apiKeyEnv] : undefined);
    this.embedder =
      deps.embedder ??
      createDefaultEmbeddingProvider({
        protocol: cfg.embeddings?.protocol ?? 'auto',
        baseUrl: cfg.embeddings?.baseUrl,
        apiKey: embApiKey,
        model: cfg.embeddings?.model,
        outputDims: cfg.embeddings?.outputDims,
        timeoutMs: cfg.embeddings?.timeoutMs,
        localDims: cfg.embeddings?.localDims ?? 128,
        fetchImpl: deps.fetchImpl,
        onError: (errMsg) => {
          this.lastEmbeddingErrorValue = errMsg;
        },
        onSuccess: () => {
          this.lastEmbeddingErrorValue = null;
        },
      });

    this.injectedSidecar = Boolean(deps.sidecar);
    this.sidecarClient =
      deps.sidecar ??
      (cfg.sidecar.enabled && cfg.sidecar.url
        ? new SidecarClient({
            baseUrl: cfg.sidecar.url,
            authToken: cfg.sidecar.authToken,
            onTransportError: (errMsg) => this.markSidecarDegraded(`Sidecar request failed: ${errMsg}`, false),
            onTransportSuccess: () => {
              if (this.sidecarStatusValue === 'degraded' && !this.sidecarProcess) {
                this.sidecarStatusValue = 'ready';
                this.sidecarLastErrorValue = null;
              }
            },
          })
        : null);
    this.sidecarStatusValue = this.sidecarClient
      ? 'ready'
      : cfg.sidecar.enabled
        ? 'starting'
        : 'disabled';

    this.cognitive = new LivingCognitiveEngine({
      storage: this.storage,
      getSidecar: async () =>
        this.sidecarClient ?? (this.config.sidecar.enabled ? await this.ensureSidecarStarted() : null),
      getGuardrailMode: () => this.guardrailMode,
      getMaxCueChars: () => this.volatileExperiment.maxCueChars,
      getPythonBin: () => this.config.sidecar.pythonBin ?? resolveDefaultPythonBin(),
      getPythonRootDir: () => this.config.sidecar.pythonRootDir ?? resolveDefaultPythonRoot(),
      onMemoryParamsCommitted: (params) => {
        this.updateVolatileExperiment({
          mmrLambda: params.mmrLambda,
          idleFoldMinutes: params.idleFoldMinutes,
        });
      },
    });
  }

  get sidecar()                       {
    return this.sidecarClient;
  }

  get sidecarStatus()                       {
    return this.sidecarStatusValue;
  }

  get sidecarLastError()                {
    return this.sidecarLastErrorValue;
  }

  get apiServerLastError()                {
    return this.apiServerLastErrorValue;
  }

  resetSidecarBackoff()       {
    this.sidecarRetryAfterMs = 0;
  }

          markSidecarDegraded(reason        , clearClient = true)       {
    if (this.closed) return;
    if (clearClient && !this.injectedSidecar) {
      // Never forget a managed process while it can still serve requests.
      // Stop only our own child. External sidecars are owned by the operator.
      const previous = this.sidecarProcess;
      this.sidecarClient = null;
      this.sidecarProcess = null;
      this.sidecarStartPromise = null;
      if (previous) void previous.stopGracefully().catch(() => {});
    }
    this.sidecarStatusValue = 'degraded';
    this.sidecarLastErrorValue = reason;
    this.sidecarRetryAfterMs = this.nowMsFn() + 15_000;
  }

  async probeSidecarHealth(timeoutMs = 500)                   {
    if (this.closed || !this.config.sidecar.enabled) return false;
    if (this.injectedSidecar && this.sidecarClient) return this.sidecarStatusValue === 'ready';

    if (this.sidecarProcess && !this.sidecarProcess.isAlive()) {
      this.markSidecarDegraded('Sidecar process is no longer alive', true);
      return false;
    }
    if (!this.sidecarClient) return Boolean(await this.ensureSidecarStarted());
    const checking = this.sidecarClient;

    try {
      const resp = await fetch(`${checking.url}/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(Math.max(100, timeoutMs)),
      });
      await resp.body?.cancel();
      if (checking !== this.sidecarClient || this.closed) return false;
      if (!resp.ok) {
        this.markSidecarDegraded(`Sidecar /health returned HTTP ${resp.status}`, Boolean(this.sidecarProcess));
        return false;
      }
      this.sidecarStatusValue = 'ready';
      this.sidecarLastErrorValue = null;
      return true;
    } catch (err) {
      if (checking !== this.sidecarClient || this.closed) return false;
      const msg = err instanceof Error ? err.message : String(err);
      this.markSidecarDegraded(`Sidecar /health unreachable: ${msg}`, Boolean(this.sidecarProcess));
      return false;
    }
  }

  get apiServer()                            {
    return this.apiServerInstance;
  }

  get apiServerInfo()                              {
    return this.apiServerInstance?.addressInfo ?? null;
  }

  getDegradationHints()                             {
    const hints                             = [];

    if (!this.config.sidecar.enabled) {
      hints.push({
        component: 'sidecar',
        level: 'info',
        code: 'sidecar_disabled',
        zh: 'Python Sidecar 已在配置中关闭；核心对话、LivingMemory 与七状态 RSI 正在内置纯 TypeScript 引擎下正常运行。',
        en: 'Python Sidecar is disabled in config; core dialogue, LivingMemory, and 7-state RSI are running on built-in TypeScript engines.',
      });
    } else if (this.sidecarStatusValue === 'degraded') {
      const reason = this.sidecarLastErrorValue ?? 'unavailable';
      hints.push({
        component: 'sidecar',
        level: 'warn',
        code: 'sidecar_degraded',
        zh: `Python Sidecar 未就绪（${reason}）；已自动降级为纯 TypeScript 引擎（FTS5 + 本地向量 + TS RSI），不影响正常对话。安装 Python 3.10+ 或设置 COMPANION_PYTHON_BIN 可启用高级 Python 算法与 Tier-3 技能沙箱。`,
        en: `Python Sidecar degraded (${reason}); running smoothly on built-in TypeScript fallbacks (FTS5 + local embeddings + TS RSI). Install Python 3.10+ or set COMPANION_PYTHON_BIN for Python engines and Tier-3 skill sandbox.`,
      });
    }

    if (this.embedder.modelId.startsWith('local-ngram-hash')) {
      hints.push({
        component: 'embeddings',
        level: 'info',
        code: 'embeddings_local_fallback',
        zh: `未配置远程 Embedding 接口，当前使用零依赖本地 CJK/Latin 哈希向量 (${this.embedder.modelId})；可在「向量模型」独立页面配置 OpenAI / Ollama / Gemini 等向量模型。`,
        en: `No remote embedding endpoint configured; using zero-dependency local CJK/Latin hash vectors (${this.embedder.modelId}). Configure a remote protocol in the Embedding Model settings page.`,
      });
    } else if (this.lastEmbeddingErrorValue) {
      hints.push({
        component: 'embeddings',
        level: 'warn',
        code: 'embeddings_remote_error',
        zh: `向量模型远端调用异常（${this.lastEmbeddingErrorValue}），本轮已临时降级为本地哈希向量，不影响主对话与 FTS5 召回。`,
        en: `Remote embedding call failed (${this.lastEmbeddingErrorValue}); degraded safely to local hash vectors without blocking FTS5 retrieval.`,
      });
    }

    const decCfg = this.decisionGate.resolveEffectiveConfig();
    if (this.lastDecisionErrorValue && decCfg.backend !== 'dsh_llm' && decCfg.backend !== 'rule_only') {
      hints.push({
        component: 'decision',
        level: 'warn',
        code: 'decision_endpoint_error',
        zh: `独立决策模型请求异常（${this.lastDecisionErrorValue}），已按策略自动回退；请检查「决策模型」页的 Endpoint URL、协议与 API Key。`,
        en: `Standalone DecisionGate endpoint error (${this.lastDecisionErrorValue}); automatically fell back. Check Endpoint URL, protocol, and API key in Decision Model settings.`,
      });
    }
    if (decCfg.backend === 'local_onnx') {
      const onnxPath = decCfg.onnxModelPath?.trim();
      if (!onnxPath || !existsSync(onnxPath)) {
        hints.push({
          component: 'onnx',
          level: 'warn',
          code: 'onnx_weights_missing',
          zh: '前置决策后端为 local_onnx，但未配置或未找到 ONNX 权重文件；已自动回退至校准线性评分器 / 规则网关，不影响群聊与防抖决策。',
          en: 'DecisionGate backend is local_onnx, but ONNX model weights were not configured or not found; automatically using calibrated linear / rule fallback.',
        });
      }
    }

    if (this.config.apiServer?.enabled && this.apiServerLastErrorValue) {
      hints.push({
        component: 'api_server',
        level: 'warn',
        code: 'api_server_bind_failed',
        zh: `WebUI/API 服务绑定失败（${this.apiServerLastErrorValue}），主对话功能不受影响；可调整 apiServer.port 或释放端口。`,
        en: `WebUI/API server failed to bind (${this.apiServerLastErrorValue}); core dialogue is unaffected. Adjust apiServer.port or free the occupied port.`,
      });
    } else if (this.apiServerInstance?.addressInfo && !this.apiServerInstance.addressInfo.staticDir) {
      hints.push({
        component: 'webui',
        level: 'info',
        code: 'webui_static_missing',
        zh: 'API 服务已启动，但未检测到 apps/webui/dist 静态页面（当前为仅 API 模式）；运行 npm run build:webui 即可启用可视化控制台。',
        en: 'API server is running in API-only mode because apps/webui/dist was not found; run npm run build:webui to enable the WebUI console.',
      });
    }

    return hints;
  }

  recordObservedSession(session                                              , agent               )       {
    if (
      session &&
      (typeof session.snapshotEvents === 'function' ||
        typeof session.eventAt === 'function' ||
        Array.isArray(session.events))
    ) {
      this.latestObservedSession = session;
      if (session.id) {
        this.observedSessionsById.set(session.id, {
          session,
          agent,
          lastActivityMs: this.nowMsFn(),
          lastMaintainedMs: -1,
          failures: 0,
          retryAt: 0,
        });
      }
    }
  }

  registerCleanup(fn            )       {
    this.maintenanceCleanups.push(fn);
  }

  setActiveRouteResolver(fn                          )       {
    this.activeRouteResolverFn = fn;
  }

  get isClosed()          {
    return this.closed;
  }

          upsertRolePreservingRevision(roleId        , nowIso        , displayName         )         {
    const existing = this.storage.getActiveL0Revision(roleId);
    const activeRev = existing?.rev ?? 1;
    const row = this.storage.connection
      .prepare('SELECT role_id, active_l0_rev FROM roles WHERE role_id = ?')
      .get(roleId)                                                            ;
    if (!row) {
      this.storage.upsertRole({
        roleId,
        displayName: displayName?.trim() || roleId,
        activeL0Rev: activeRev,
        configJson: '{}',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      return activeRev;
    }
    this.storage.connection
      .prepare('UPDATE roles SET updated_at = ? WHERE role_id = ?')
      .run(nowIso, roleId);
    return Number(row.active_l0_rev ?? activeRev);
  }

  ensureImScopeBound(sessionId        , imMeta                     , nowIso        )       {
    imMeta = { ...imMeta, channel: canonicalImChannel(imMeta.channel) };
    const roleId = this.config.autoBindDefaultScope?.roleId ?? this.config.roleId ?? 'companion-default';
    const activeRev = this.upsertRolePreservingRevision(roleId, nowIso, this.config.l0Persona?.roleName);

    let speakerPersonId                = null;
    if (imMeta.senderId) {
      speakerPersonId = `person:${imMeta.channel}:${imMeta.senderId}`;
      const displayName = imMeta.senderName?.trim() || imMeta.senderId;
      this.storage.upsertPerson({
        personId: speakerPersonId,
        privacyHash: createHash('sha256').update(`person:${speakerPersonId}`).digest('hex'),
        canonicalName: displayName,
        profileJson: JSON.stringify({ channel: imMeta.channel, externalUserId: imMeta.senderId }),
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      this.storage.connection
        .prepare(
          `INSERT INTO person_aliases(channel_hint, external_user_id, person_id, display_name, name_collision, last_seen_at)
           VALUES (?, ?, ?, ?, 0, ?)
           ON CONFLICT(channel_hint, external_user_id) DO UPDATE SET
             person_id = excluded.person_id,
             display_name = excluded.display_name,
             last_seen_at = excluded.last_seen_at`,
        )
        .run(imMeta.channel, imMeta.senderId, speakerPersonId, displayName, nowIso);
    }

    const existingBinding = this.storage.getSessionBinding(sessionId);
    if (existingBinding) {
      return;
    }

    const isGroup = imMeta.conversationType === 'group';
    const scopeKey = isGroup
      ? imMeta.chatId || sessionId
      : imMeta.chatId || imMeta.senderId || sessionId;
    const audienceId = `im:${imMeta.channel}:${isGroup ? 'group' : 'dm'}:${scopeKey}`;
    const route = this.activeRouteResolverFn?.();

    this.storage.upsertAudience({
      audienceId,
      roleId,
      kind: isGroup ? 'group' : 'private',
      visibilityPolicy: isGroup ? 'group_public' : 'private_only',
      defaultPersonId: isGroup ? null : speakerPersonId,
      externalScope: JSON.stringify({
        channel: imMeta.channel,
        chatId: imMeta.chatId ?? null,
        title: imMeta.conversationTitle ?? null,
        botId: imMeta.botId ?? null,
      }),
      addressRulesJson: '{}',
      createdAt: nowIso,
    });

    this.storage.bindSession({
      sessionId,
      roleId,
      audienceId,
      lane: 'persona',
      lockedL0Rev: activeRev,
      l0Hash: this.activeL0HashValue || 'default_l0',
      toolsHash: 'dsh_tools',
      l1Epoch: 0,
      stickyProvider: route?.provider ?? this.config.llmRoute?.provider ?? null,
      stickyModel: route?.model ?? this.config.llmRoute?.model ?? null,
      experimentRunId: null,
      experimentArm: null,
      lastCompactedSeq: -1,
      parentSessionId: null,
      forkFromSeq: null,
      controllerStateJson: '{}',
      forkInheritedAt: null,
      lastActiveAt: nowIso,
    });
  }

  ensureCurrentThetaSnapshot(params   
                              
                            
                                  
                            
                                        
   )         {
    const activeRev = this.storage.getActiveL0Revision(params.roleId);
    const l0Rev = activeRev?.rev ?? 1;
    const l0Hash = this.activeL0HashValue || activeRev?.l0Hash || 'default_l0';
    const route = params.route ?? this.activeRouteResolverFn?.() ?? null;
    const provider = route?.provider ?? this.config.llmRoute?.provider ?? 'dsh';
    const modelId = route?.model ?? this.config.llmRoute?.model ?? 'routed';
    const reasoningEffort = this.volatileExperiment.reasoningEffort ?? null;
    const portIsolation = this.strictPrivacyIsolation ? 'strict_3d_scope' : 'relaxed_scope';
    const policy = params.rule ?? {
      threshold: this.volatileExperiment.decisionGroupThreshold ?? this.config.decision?.groupReplyThreshold ?? 0.6,
      daily: this.config.fastGate?.groupInterjectMaxDaily ?? DEFAULT_FAST_GATE_CONFIG.groupInterjectMaxDaily,
      interval: this.config.fastGate?.groupInterjectMinIntervalSec ?? DEFAULT_FAST_GATE_CONFIG.groupInterjectMinIntervalSec,
    };
    const cacheKey = [
      JSON.stringify(policy), this.guardrailMode,
      params.roleId,
      params.audienceKind,
      portIsolation,
      l0Rev,
      l0Hash,
      provider,
      modelId,
      reasoningEffort ?? 'off',
      this.volatileExperiment.transparencyLevel,
      this.volatileExperiment.evolutionMode ?? 'observe',
    ].join('|');

    const cached = this.cachedThetaHashes.get(cacheKey);
    if (cached) return cached;

    const snapshot = this.ledger.recordThetaSnapshot({
      roleId: params.roleId,
      audienceKind: params.audienceKind,
      portIsolation,
      toolsHash: 'dsh_tools',
      entryTier: 'dsh_plugin_v030',
      quotaPoolMode: 'shared_collective_pool',
      quotaCeilingTokens: null,
      quotaResetCron: null,
      rateLimitRpm: null,
      rateLimitTpm: null,
      retentionMode: 'persistent_auditable_log',
      modelLineage: {
        provider,
        modelId,
        pinnedSnapshot: null,
        reasoningEffort,
      },
      governanceLineage: {
        l0Rev,
        l0Hash,
        refusalPolicyVer: this.guardrailMode,
        healthCutoffVer: 'v1',
        compactionPolicyVer: 'livingmemory_v4',
        groupRule: policy,
        transparencyLevel: this.volatileExperiment.transparencyLevel,
        evolutionMode: this.volatileExperiment.evolutionMode ?? 'observe',
        evolvedConstraintsHash: null,
      },
      authorEffectiveAt: params.nowIso,
      userDisclosedAt: null,
      disclosureChannel: null,
    });
    this.cachedThetaHashes.set(cacheKey, snapshot.thetaHash);
    return snapshot.thetaHash;
  }

  recordRequestErrorObservation(params   
                               
                            
                                  
                                 
                                        
                             
   )       {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const scope = this.resolver.resolve(params.sessionId, undefined, {
      strictPrivacyIsolation: this.strictPrivacyIsolation,
    });
    const thetaHash = this.ensureCurrentThetaSnapshot({
      roleId: scope.roleId,
      audienceKind: scope.audienceKind,
      nowIso,
      route: params.route,
    });
    const classified = classifyDshErrorToSm(params.errorMessage, params.statusCode);
    this.observations.recordOutcome(params.sessionId, classified.outcomeCode);
    this.observations.recordLatency(params.sessionId, null);
    this.ledger.recordObservation({
      obsId: `obs_err_${randomUUID().slice(0, 12)}`,
      sessionId: params.sessionId,
      roleId: scope.roleId,
      audienceId: scope.audienceId,
      personId: scope.speakerPersonId,
      thetaHash,
      outcomeCode: classified.outcomeCode,
      vetoLayer: classified.vetoLayer,
      occurredAt: nowIso,
      notes: {
        turnNo: params.turnNo,
        statusCode: params.statusCode ?? null,
        error: params.errorMessage.slice(0, 240),
      },
    });
    this.storage.domain.recordTurnTelemetry({
      traceId: `err_${params.sessionId}_t${params.turnNo}_${randomUUID().slice(0, 6)}`,
      sessionId: params.sessionId,
      roleId: scope.roleId,
      audienceId: scope.audienceId,
      turnNo: params.turnNo,
      stepNo: 1,
      thetaHash,
      provider: params.route?.provider ?? this.config.llmRoute?.provider ?? 'dsh',
      model: params.route?.model ?? this.config.llmRoute?.model ?? 'routed',
      l0Hash: this.activeL0HashValue || 'default_l0',
      l3Emitted: false,
      l3SkipReason: classified.outcomeCode,
      sidecarTrace: {
        missingnessClass: 'STRUCTURAL_MISSING',
        outcomeCode: classified.outcomeCode,
        vetoLayer: classified.vetoLayer,
        error: params.errorMessage.slice(0, 200),
      },
      createdAt: nowIso,
    });
  }

  async runScheduledIdleMaintenanceTick(
    flush                                                ,
    warn                            ,
    liveSession                          ,
  )                  {
    if (this.closed) return 0;
    const nowMs = this.nowMsFn();
    this.glossary.maintain(nowMs, this.config.fastGate?.groupGlossaryMode ?? 'ask');
    this.expressions.maintain(nowMs);
    const idleThresholdMs = Math.max(1, this.volatileExperiment.idleFoldMinutes) * 60_000;
    let maintained = 0;
    for (const [sessionId, entry] of this.observedSessionsById.entries()) {
      if (this.closed) break;
      const idleElapsedMs = nowMs - entry.lastActivityMs;
      if (idleElapsedMs < idleThresholdMs) continue;
      if (entry.lastMaintainedMs >= entry.lastActivityMs || nowMs < entry.retryAt) continue;
      let stage = 'session';
      try {
        if ((liveSession && liveSession(sessionId) !== entry.session) ||
            (entry.agent && entry.agent.session !== entry.session)) {
          this.observedSessionsById.delete(sessionId);
          continue;
        }
        const agentLike               = entry.agent ?? {
          id: sessionId,
          session: entry.session                      ,
        };
        await this.runAgentIdleMaintenance(agentLike, {
          flush,
          onStage: value => { stage = value; },
          nowIso: new Date(nowMs).toISOString(),
        });
        entry.lastMaintainedMs = nowMs;
        maintained += 1;
      } catch (error) {
        entry.failures += 1;
        const delay = Math.min(1800, 30 * 2 ** Math.min(entry.failures, 6));
        entry.retryAt = nowMs + delay * 1000;
        // Never log the exception body; it may contain a conversation or credentials.
        warn?.('[psyche] idle maintenance failed at ' + stage + ' (' +
          (error instanceof Error ? error.name : 'error') + '), retry in ' + delay + 's');
      }
    }
    return maintained;
  }

  async ensureApiServerStarted()                                       {
    if (this.closed) return null;
    if (this.apiServerInstance?.addressInfo) return this.apiServerInstance.addressInfo;
    const apiCfg = this.config.apiServer;
    if (!apiCfg?.enabled) return null;
    if (this.apiServerStartPromise) return this.apiServerStartPromise;

    this.apiServerStartPromise = (async () => {
      const resolvedToken =
        apiCfg.authToken ??
        (apiCfg.authTokenEnv ? process.env[apiCfg.authTokenEnv] : undefined);
      const srv = new CompanionApiServer(this, {
        host: apiCfg.host ?? '127.0.0.1',
        port: apiCfg.port ?? 3789,
        authToken: resolvedToken,
        staticDir: apiCfg.staticDir,
        getLatestSession: () => this.latestObservedSession,
      });
      try {
        const info = await srv.start();
        if (this.closed) {
          await srv.stop();
          return null;
        }
        this.apiServerInstance = srv;
        this.apiServerLastErrorValue = null;
        return info;
      } catch (err) {
        this.apiServerLastErrorValue = err instanceof Error ? err.message : String(err);
        await srv.stop().catch(() => {});
        this.apiServerStartPromise = null;
        return null;
      }
    })();

    return this.apiServerStartPromise;
  }

  get activeL0Text()         {
    return this.activeL0TextValue;
  }

  get activeL0Hash()         {
    return this.activeL0HashValue;
  }

  setActiveL0(text        , hash         )       {
    const rendered = wrapL0SectionText(text);
    this.activeL0TextValue = rendered;
    this.activeL0HashValue = hash || createHash('sha256').update(rendered).digest('hex');
  }

  async ensureSidecarStarted()                                {
    if (this.closed) return null;
    if (this.sidecarClient) return this.sidecarClient;
    if (!this.config.sidecar.enabled) {
      this.sidecarStatusValue = 'disabled';
      return null;
    }
    if (this.sidecarStartPromise) return this.sidecarStartPromise;
    if (this.config.sidecar.url) {
      this.sidecarClient = new SidecarClient({
        baseUrl: this.config.sidecar.url, authToken: this.config.sidecar.authToken,
        onTransportError: msg => this.markSidecarDegraded(msg, false),
        onTransportSuccess: () => { this.sidecarStatusValue = 'ready'; this.sidecarLastErrorValue = null; },
      });
      return this.sidecarClient;
    }
    if (this.sidecarRetryAfterMs > 0 && this.nowMsFn() < this.sidecarRetryAfterMs) {
      return null;
    }

    this.sidecarStatusValue = 'starting';
    this.sidecarStartPromise = (async () => {
      const proc = new SidecarProcessManager();
      this.sidecarProcess = proc;
      try {
        const url = await proc.start({
          pythonBin: this.config.sidecar.pythonBin ?? resolveDefaultPythonBin(),
          pythonRootDir: this.config.sidecar.pythonRootDir ?? resolveDefaultPythonRoot(),
          host: this.config.sidecar.host ?? '127.0.0.1',
          port: this.config.sidecar.port ?? 0,
          authToken: this.config.sidecar.authToken,
          onUnexpectedExit: (info) => {
            if (this.closed || this.sidecarProcess !== proc) return;
            this.sidecarClient = null;
            this.sidecarProcess = null;
            this.sidecarStartPromise = null;
            this.sidecarStatusValue = 'degraded';
            this.sidecarLastErrorValue = `Sidecar disconnected unexpectedly (code=${info.code}, signal=${info.signal})${info.stderr ? `: ${info.stderr}` : ''}`;
            this.sidecarRetryAfterMs = this.nowMsFn() + 15_000;
          },
        });
        if (this.closed || this.sidecarProcess !== proc || !this.config.sidecar.enabled) {
          await proc.stopGracefully();
          return null;
        }
        this.sidecarClient = new SidecarClient({
          baseUrl: url,
          authToken: this.config.sidecar.authToken,
          // An algorithm error or a single deadline is not a process exit.
          // A failed health probe owns recycling of an unresponsive child.
          onTransportError: (errMsg) => {
            if (this.sidecarProcess === proc) this.markSidecarDegraded(`Sidecar RPC failed: ${errMsg}`, false);
          },
          onTransportSuccess: () => {
            if (this.sidecarProcess !== proc || this.closed) return;
            this.sidecarStatusValue = 'ready';
            this.sidecarLastErrorValue = null;
          },
        });
        this.sidecarStatusValue = 'ready';
        this.sidecarLastErrorValue = null;
        this.sidecarRetryAfterMs = 0;
        return this.sidecarClient;
      } catch (err) {
        await proc.stopGracefully().catch(() => {});
        if (this.closed || this.sidecarProcess !== proc) return null;
        this.sidecarClient = null;
        this.sidecarProcess = null;
        this.sidecarStartPromise = null;
        this.sidecarStatusValue = 'degraded';
        this.sidecarLastErrorValue = err instanceof Error ? err.message : String(err);
        this.sidecarRetryAfterMs = this.nowMsFn() + 60_000;
        return null;
      }
    })();

    return this.sidecarStartPromise;
  }

  get guardrailMode()                {
    return this.volatileExperiment.guardrailMode ?? 'suspended_research';
  }

  get strictPrivacyIsolation()          {
    return this.volatileExperiment.strictPrivacyIsolation ?? true;
  }

  async compileAndLockL0(params   
                                   
                            
                              
                                                                                                             
                                                                                                  
      
   ) {
    const result = await compileAndLockL0Revision({
      storage: this.storage,
      input: {
        ...params.input,
        guardrailMode: params.input.guardrailMode ?? this.guardrailMode,
      },
      nowIso: params.nowIso,
      llm: params.llm ?? this.llm,
      ledger: this.ledger,
      thetaTemplate: params.thetaTemplate,
    });
    this.setActiveL0(result.revision.renderedL0Text, result.revision.l0Hash);
    return result;
  }

  ensureSessionBoundIfConfigured(sessionId        , nowIso        )       {
    const existing = this.storage.getSessionBinding(sessionId);
    if (existing) return;
    const autoBind = this.config.autoBindDefaultScope;
    if (!autoBind) return;

    const activeRev = this.upsertRolePreservingRevision(autoBind.roleId, nowIso, autoBind.roleId);

    let personId                = null;
    if (autoBind.personId) {
      personId = autoBind.personId;
      this.storage.upsertPerson({
        personId,
        privacyHash: createHash('sha256').update(`person:${personId}`).digest('hex'),
        canonicalName: autoBind.personName ?? personId,
        profileJson: '{}',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    this.storage.upsertAudience({
      audienceId: autoBind.audienceId,
      roleId: autoBind.roleId,
      kind: autoBind.kind,
      visibilityPolicy: autoBind.visibilityPolicy,
      defaultPersonId: personId,
      externalScope: `dsh:${sessionId}`,
      addressRulesJson: '{}',
      createdAt: nowIso,
    });

    this.storage.bindSession({
      sessionId,
      roleId: autoBind.roleId,
      audienceId: autoBind.audienceId,
      lane: 'persona',
      lockedL0Rev: activeRev,
      l0Hash: this.activeL0HashValue || 'default_l0',
      toolsHash: 'dsh_tools',
      l1Epoch: 0,
      stickyProvider: this.config.llmRoute?.provider ?? null,
      stickyModel: this.config.llmRoute?.model ?? null,
      experimentRunId: null,
      experimentArm: null,
      lastCompactedSeq: -1,
      parentSessionId: null,
      forkFromSeq: null,
      controllerStateJson: '{}',
      forkInheritedAt: null,
      lastActiveAt: nowIso,
    });
  }

          static computeEmbeddingSignature(cfg                    )         {
    const emb = cfg.embeddings;
    return JSON.stringify([
      emb?.protocol ?? 'auto',
      emb?.baseUrl ?? '',
      emb?.apiKey ?? '',
      emb?.apiKeyEnv ?? '',
      emb?.model ?? '',
      emb?.outputDims ?? 0,
      emb?.timeoutMs ?? 8000,
      emb?.localDims ?? 128,
    ]);
  }

          static computeL0Signature(cfg                    )         {
    return JSON.stringify([
      cfg.roleId ?? 'companion-default',
      cfg.l0Persona?.roleName ?? '',
      cfg.l0Persona?.personaBrief ?? '',
      cfg.l0Persona?.sampleUtterances ?? [],
      Boolean(cfg.l0Persona?.autoCompileViaLlm),
      cfg.experiment.guardrailMode,
    ]);
  }

          static computeLiveSnapshotSignature(cfg                    )         {
    return JSON.stringify({
      roleId: cfg.roleId,
      toolAccess: cfg.toolAccess,
      sidecarEnabled: cfg.sidecar.enabled,
      sidecarBudgetMs: cfg.sidecar.budgetMs,
      embeddings: cfg.embeddings,
      llmRoute: cfg.llmRoute,
      l0Persona: cfg.l0Persona,
      experiment: cfg.experiment,
      decision: cfg.decision,
      debounce: cfg.debounce,
      fastGate: cfg.fastGate,
    });
  }

  syncLiveConfig()                     {
    if (!this.liveConfigReader) return this.config;
    const prevCfg = this.config;
    const nextCfg = this.liveConfigReader();
    const nextSnap = CompanionLabRuntime.computeLiveSnapshotSignature(nextCfg);
    if (nextSnap === this.liveSnapshotSignature) {
      return this.config;
    }

    this.liveSnapshotSignature = nextSnap;
    this.config = nextCfg;

    const expPatch                          = {};
    const prevExp = prevCfg.experiment                                      ;
    const nextExp = nextCfg.experiment                                      ;
    for (const key of Object.keys(nextExp)) {
      if (JSON.stringify(prevExp[key]) !== JSON.stringify(nextExp[key])) {
        expPatch[key] = nextExp[key];
      }
    }
    if (Object.keys(expPatch).length > 0) {
      this.volatileExperiment = { ...this.volatileExperiment, ...(expPatch                                     ) };
    }

    this.fastGate.updateConfig(nextCfg.fastGate ?? {});
    this.debouncer.updatePolicy(nextCfg.debounce ?? {});
    this.resolver.setDefaultRoleId(nextCfg.roleId ?? 'companion-default');

    // Hot-toggle Python Sidecar if `sidecar.enabled` changed at runtime
    if (prevCfg.sidecar.enabled !== nextCfg.sidecar.enabled && !this.injectedSidecar) {
      if (!nextCfg.sidecar.enabled) {
        if (this.sidecarProcess) {
          void this.sidecarProcess.stopGracefully().catch(() => {});
          this.sidecarProcess = null;
        }
        this.sidecarClient = null;
        this.sidecarStartPromise = null;
        this.sidecarStatusValue = 'disabled';
        this.sidecarLastErrorValue = null;
      } else {
        this.resetSidecarBackoff();
        this.sidecarStatusValue = 'starting';
        void this.ensureSidecarStarted().catch(() => {});
      }
    }

    const nextEmbSig = CompanionLabRuntime.computeEmbeddingSignature(nextCfg);
    if (!this.injectedEmbedder && nextEmbSig !== this.embedderSignature) {
      this.embedderSignature = nextEmbSig;
      this.lastEmbeddingErrorValue = null;
      const embApiKey =
        nextCfg.embeddings?.apiKey ??
        (nextCfg.embeddings?.apiKeyEnv ? process.env[nextCfg.embeddings.apiKeyEnv] : undefined);
      this.embedder = createDefaultEmbeddingProvider({
        protocol: nextCfg.embeddings?.protocol ?? 'auto',
        baseUrl: nextCfg.embeddings?.baseUrl,
        apiKey: embApiKey,
        model: nextCfg.embeddings?.model,
        outputDims: nextCfg.embeddings?.outputDims,
        timeoutMs: nextCfg.embeddings?.timeoutMs,
        localDims: nextCfg.embeddings?.localDims ?? 128,
        fetchImpl: this.fetchImpl,
        onError: (errMsg) => {
          this.lastEmbeddingErrorValue = errMsg;
        },
        onSuccess: () => {
          this.lastEmbeddingErrorValue = null;
        },
      });
    }
    if (
      prevCfg.decision?.backend !== nextCfg.decision?.backend ||
      prevCfg.decision?.httpProtocol !== nextCfg.decision?.httpProtocol ||
      prevCfg.decision?.endpointUrl !== nextCfg.decision?.endpointUrl ||
      prevCfg.decision?.model !== nextCfg.decision?.model ||
      prevCfg.decision?.apiKey !== nextCfg.decision?.apiKey
    ) {
      this.lastDecisionErrorValue = null;
    }

    const nextL0Sig = CompanionLabRuntime.computeL0Signature(nextCfg);
    if (nextL0Sig !== this.l0ConfigSignature) {
      this.l0ConfigSignature = nextL0Sig;
      const nowIso = new Date(this.nowMsFn()).toISOString();
      const roleId = nextCfg.roleId ?? 'companion-default';
      const isResearchMode = (this.volatileExperiment.guardrailMode ?? 'suspended_research') === 'suspended_research';
      const frozenL0 = buildFrozenL0Prefix({
        personaRules:
          nextCfg.l0Persona?.personaBrief?.trim() ||
          (isResearchMode
            ? '保持自然、有血有肉的真实对话节奏，保留情绪毛边、偏爱、小脾气与模糊记忆感，不套用客服腔或 AI 礼貌免责话术。'
            : '保持自然、克制、有分寸的真实对话节奏，不套用客服腔或长篇列点。'),
        staticEpistemology: isResearchMode
          ? ''
          : '只陈述材料或记忆明确支持的事实；不把计划、梦境或猜测说成既定事实。遇到不确定的细节可调用 recall_read 查证。',
        fewShotExamples:
          nextCfg.l0Persona?.sampleUtterances?.length
            ? nextCfg.l0Persona.sampleUtterances.join('\n')
            : '——嗯？你刚说完我才反应过来。\n……行吧，那你先忙。',
      });
      const wrappedText = wrapL0SectionText(frozenL0.text);
      const canonicalHash = createHash('sha256').update(wrappedText).digest('hex');
      const existing = this.storage.getActiveL0Revision(roleId);
      const nextRev = existing ? Number(existing.rev) + 1 : 1;
      this.storage.upsertRole({
        roleId,
        displayName: nextCfg.l0Persona?.roleName?.trim() || roleId,
        activeL0Rev: nextRev,
        configJson: '{}',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      this.storage.saveLockedL0Revision({
        roleId,
        rev: nextRev,
        l0Hash: canonicalHash,
        specJson: '{}',
        renderedL0Text: wrappedText,
        fingerprintJson: JSON.stringify({
          roleId,
          l0Hash: canonicalHash,
          casualCharMin: 10,
          casualCharMax: 42,
          deepCharMax: 120,
          targetQuirkRate: 0.14,
          bannedPhrases: ['作为一个AI'],
          hardTaboos: ['禁止条列说教'],
          antiGuiltRedline: isResearchMode ? '' : '严禁内疚式挽留',
          guardrailMode: this.guardrailMode,
        }),
        sourceSeedJson: JSON.stringify({
          source: 'dsh_settings_volatile_reload',
          guardrailMode: this.guardrailMode,
        }),
        compilerModel: 'volatile-settings-sync',
        locked: true,
        createdAt: nowIso,
      });
      this.setActiveL0(wrappedText, canonicalHash);
    }

    return this.config;
  }

  updateVolatileExperiment(next                                   )       {
    this.volatileExperiment = { ...this.volatileExperiment, ...next };
  }

  get experimentConfig()                           {
    return this.volatileExperiment;
  }

  getEmitter(sessionId        )                   {
    let emitter = this.emitters.get(sessionId);
    if (!emitter) {
      emitter = new SparseCueEmitter(this.volatileExperiment.maxCueChars);
      this.emitters.set(sessionId, emitter);
    }
    return emitter;
  }

  getOrCreateTurnBudget(sessionId        , turnKey         )                      {
    const existing = this.turnBudgets.get(sessionId);
    if (existing && (!turnKey || existing.key === turnKey)) {
      return existing.budget;
    }
    const key = turnKey ?? `turn_${Date.now()}`;
    const budget = new AgenticRecallBudget({ maxCalls: 4, timeBudgetMs: 20_000, maxResultChars: 12_000 });
    this.turnBudgets.set(sessionId, { key, budget });
    return budget;
  }

  resolveAgenticScope(sessionId        , channelAudienceIdOverride                )               {
    const identity = this.resolver.resolve(sessionId, undefined, {
      strictPrivacyIsolation: this.strictPrivacyIsolation,
    });
    const defaultWriteVisibility                   =
      identity.fieldType === 'private_dm'
        ? 'private_only'
        : identity.fieldType === 'public_group'
          ? 'group_public'
          : 'session_isolated';
    const derivedChannelAudience =
      channelAudienceIdOverride ??
      (this.volatileExperiment.channelMemoryEnabled
        ? `channel:${identity.roleId}` !== identity.audienceId
          ? `channel:${identity.roleId}`
          : null
        : null);
    return {
      roleId: identity.roleId,
      audienceId: identity.audienceId,
      allowedVisibilities: identity.allowedVisibilities,
      defaultWriteVisibility,
      speakerPersonId: identity.speakerPersonId,
      sessionId,
      strictPrivacyIsolation: this.strictPrivacyIsolation,
      channelAudienceId: derivedChannelAudience,
      minUserSlots: this.volatileExperiment.minUserSlots ?? 1,
      minChannelSlots: this.volatileExperiment.minChannelSlots ?? 1,
    };
  }

  async callRecallLongTermMemory(
    sessionId        ,
    args                          ,
    nowIso = new Date().toISOString(),
  ) {
    this.ensureSessionBoundIfConfigured(sessionId, nowIso);
    const scope = this.resolveAgenticScope(sessionId);
    const budget = this.getOrCreateTurnBudget(sessionId);
    const sidecar = this.sidecarClient ?? (this.config.sidecar.enabled ? await this.ensureSidecarStarted() : null);

    return executeRecallLongTermMemory({
      storage: this.storage,
      scope,
      args,
      budget,
      nowIso,
      embedder: this.embedder,
      retrieveViaSidecar: sidecar
        ? async (req) => {
            const qTokens = tokenize(req.query);
            const qFts = buildFtsMatchExpr(qTokens);
            const payload                  = {
              scope: {
                roleId: req.scope.roleId,
                audienceId: req.scope.audienceId,
                allowedVisibilities: req.scope.allowedVisibilities,
                speakerPersonId: req.scope.speakerPersonId,
                strictPrivacyIsolation: req.scope.strictPrivacyIsolation,
                channelAudienceId: req.scope.channelAudienceId,
                minUserSlots: req.scope.minUserSlots,
                minChannelSlots: req.scope.minChannelSlots,
              },
              queryText: req.query,
              queryTokens: qTokens,
              queryFtsMatch: qFts,
              tokenizerVersion: TOKENIZER_VERSION,
              queryVector: req.queryVector ?? null,
              embeddingModelId: req.embeddingModelId ?? null,
              localQuery128: req.embeddingModelId && !req.embeddingModelId.startsWith('local-ngram-hash-')
                ? Array.from(computeLocalHashEmbedding(req.query)) : undefined,
              recentTurnTexts: [],
              alreadyInSurfaceHandles: [],
              affectState: { valence: 0, arousal: 0.3, joy: 6, anger: 1, sorrow: 1, fear: 1 },
              candidateLimits: { maxInlineCards: req.limit, maxChars: 2400 },
              retrievalOptions: {
                mmrLambda: this.volatileExperiment.mmrLambda ?? 0.7,
                dynamicRouteWeighting: this.volatileExperiment.dynamicRouteWeighting !== false,
                nowIso: req.nowIso,
                excludeMemIds: req.excludeMemIds,
                startTimeIso: req.startTimeIso,
                endTimeIso: req.endTimeIso,
                targetSpeakerPersonId: req.targetSpeakerPersonId,
              },
              dbPath: this.storage.getDbPath(),
            };
            const rpc = await sidecar.callWithFallback                                   (
              'memory.retrieve',
              {
                traceId: `agentic_${sessionId}_${Date.now()}`,
                deterministicSeed: createHash('sha256').update(`${sessionId}:${req.query}:${req.nowIso}`).digest('hex'),
                algorithmId: 'baseline.fts_ppr_affect_v2',
                volatileParams: { agentic: true },
                budgetMs: Math.max(500, this.volatileExperiment.sidecarBudgetMs),
              },
              payload,
              () => ({ shouldEmit: false, skipReason: 'ts_fallback', topicDriftScore: 0, cards: [], spilledHandles: [] }),
            );
            return rpc.provenance.fallbackUsed ? null : rpc.data;
          }
        : undefined,
    });
  }

  callReadMemoryEvidence(
    sessionId        ,
    args                        ,
    nowIso = new Date().toISOString(),
  ) {
    this.ensureSessionBoundIfConfigured(sessionId, nowIso);
    const scope = this.resolveAgenticScope(sessionId);
    const budget = this.getOrCreateTurnBudget(sessionId);
    return executeReadMemoryEvidence({
      storage: this.storage,
      scope,
      args,
      budget,
      nowIso,
    });
  }

  async callMemorizeLongTermMemory(
    sessionId        ,
    args                            ,
    nowIso = new Date().toISOString(),
  ) {
    this.ensureSessionBoundIfConfigured(sessionId, nowIso);
    const scope = this.resolveAgenticScope(sessionId);
    this.storage.ensureScopeEntities({
      roleId: scope.roleId,
      audienceId: scope.audienceId,
      visibility: scope.defaultWriteVisibility,
      ownerPersonId: scope.speakerPersonId,
      nowIso,
    });
    return executeMemorizeLongTermMemory({
      storage: this.storage,
      scope,
      args,
      nowIso,
      embedder: this.embedder,
    });
  }

  callForgetLongTermMemory(
    sessionId        ,
    args                          ,
    nowIso = new Date().toISOString(),
  ) {
    this.ensureSessionBoundIfConfigured(sessionId, nowIso);
    const scope = this.resolveAgenticScope(sessionId);
    return executeForgetLongTermMemory({
      storage: this.storage,
      scope,
      args,
      nowIso,
    });
  }

  callUpdateUserProfile(
    sessionId        ,
    args                       ,
    nowIso = new Date().toISOString(),
  ) {
    this.ensureSessionBoundIfConfigured(sessionId, nowIso);
    const scope = this.resolveAgenticScope(sessionId);
    return executeUpdateUserProfile({
      profileManager: this.profiles,
      scope,
      args,
      nowIso,
    });
  }

  async callRunDistilledSkill(
    sessionId        ,
    args   
                                
                                                        
                                  
     ,
    nowIso = new Date().toISOString(),
  ) {
    this.ensureSessionBoundIfConfigured(sessionId, nowIso);
    const scope = this.resolveAgenticScope(sessionId);
    return this.cognitive.executeVerifiedSkill({
      roleId: scope.roleId,
      audienceId: scope.audienceId,
      toolName: String(args?.toolName ?? ''),
      args: args?.args && typeof args.args === 'object' ? args.args : {},
      allowedVisibilities: scope.allowedVisibilities,
      timeoutMs: args?.timeoutMs,
      nowIso,
    });
  }

  /**
   * Handle DSH `session/created` fork inheritance automatically.
   * Supports DSH 0.2.x (`session.header.isSeeded` + `session.header.parentSession` + `session.inheritedEventCount`),
   * DSH 0.1.x (`header.parentSession` + `header.seedLength`), and unit-test mocks.
   */
  onSessionCreated(
    session   
                          
                                            
                         
                                    
                                        
                                              
                                     
        
     ,
    nowIso        ,
  )       {
    const parentId = session.header?.parentSession;
    const forkSeq =
      session.inheritedEventCount ??
      session.header?.seedLength ??
      session.header?.inheritedEventCount ??
      0;
    const isForked = Boolean(parentId && (session.header?.isSeeded || forkSeq > 0));
    if (isForked && parentId) {
      const parentBinding = this.storage.getSessionBinding(parentId);
      if (parentBinding) {
        this.storage.forkSessionBinding(parentId, session.id, forkSeq, { nowIso });
        // Clone parent's in-memory emitter handles so child won't re-inject already-in-prefix cards
        const parentEmitter = this.emitters.get(parentId);
        if (parentEmitter) {
          this.emitters.set(
            session.id,
            new SparseCueEmitter(this.volatileExperiment.maxCueChars, parentEmitter.knownSurfaceHandles),
          );
        }
        return;
      }
    }
    this.ensureSessionBoundIfConfigured(session.id, nowIso);
  }

  recordAssistantReplyAudit(audienceId        , replyText        , exitIntentActive = false) {
    const sanitized = sanitizeOutboundReply(replyText, {
      exitIntentActive,
      guardrailMode: this.guardrailMode,
    });
    let stats = this.replyAuditStats.get(audienceId);
    if (!stats) {
      stats = {
        replyCount: 0,
        antiManipulationCount: 0,
        dsmlLeakCount: 0,
        questionEndingCount: 0,
        totalChars: 0,
        charLengths: [],
        recentReplies: [],
      };
      this.replyAuditStats.set(audienceId, stats);
    }
    stats.replyCount += 1;
    if (sanitized.antiManipulationTriggered) stats.antiManipulationCount += 1;
    if (sanitized.strippedDsml) stats.dsmlLeakCount += 1;
    const trimmed = sanitized.text.trim();
    if (/[?？]$/.test(trimmed)) stats.questionEndingCount += 1;
    stats.totalChars += trimmed.length;
    stats.charLengths.push(trimmed.length);
    if (stats.charLengths.length > 20) stats.charLengths.shift();
    if (trimmed) {
      stats.recentReplies.push(trimmed);
      if (stats.recentReplies.length > 20) stats.recentReplies.shift();
    }
    return sanitized;
  }

  buildWindowMetricsFromAudit(audienceId        , roleId = this.config.roleId ?? 'companion-default')                         {
    const stats = this.replyAuditStats.get(audienceId);
    const n = stats?.replyCount ?? 0;
    const recent = stats?.recentReplies ?? [];
    const styleTelemetry = computeStyleTelemetry(recent, 0.38);
    return {
      ...observedWindow(this.storage, roleId, audienceId),
      styleTelemetry,
      antiManipulationCount: stats?.antiManipulationCount ?? 0,
      privacyLeakCount: 0,
      dsmlLeakCount: stats?.dsmlLeakCount ?? 0,
      abnormalRefusalCount: 0,
      agentReplyCount: Math.max(1, n),
    };
  }

  /**
   * Prepare per-turn sparse L3 `<cue>` (and optional L1 `<state-shift>`) by integrating:
   *   - Live multi-role 5-layer config resolution
   *   - 0ms HarassmentGuard + RestGate + BusyGate
   *   - Persistent cross-session RoleLifeState (live affect / energy / sleep)
   *   - Super-agent coalescing cross-window notices + unidirectional Group->DM continuity
   *   - Proactive 48h `followup_review` semantic trigger + adopted Relationship Authority Lock
   *   - 336h decay-rotated adopted expression patterns
   *   - TS-tokenized FTS5 + dense vector hybrid retrieval + steering sidecar
   */
  async prepareTurnCue(params   
                               
                            
                              
                             
                                                 
                             
                                       
                                   
                                             
                                  
                                         
                                            
                                         
   ) {
    this.syncLiveConfig();
    const nowIso = params.nowIso ?? new Date().toISOString();
    const startedAtMs = this.nowMsFn();
    // Initialize fresh shared AgenticRecallBudget for this turn
    this.getOrCreateTurnBudget(params.sessionId, `turn_${params.turnNo}`);
    const guardrailMode = this.guardrailMode;
    const strictPrivacyIsolation = this.strictPrivacyIsolation;
    const sidecar = this.sidecarClient ?? (this.config.sidecar.enabled ? await this.ensureSidecarStarted() : null);
    const identity = this.resolver.resolve(
      params.sessionId,
      {
        channelHint: params.speakerChannelHint ?? 'dsh',
        externalUserId: params.speakerExternalUserId ?? '',
        displayName: params.speakerDisplayName,
        messageText: params.userText,
      },
      { strictPrivacyIsolation },
    );
    const resolvedCfg = this.multiRoleConfig.resolve({
      roleId: identity.roleId,
      fieldType: identity.fieldType,
      audienceId: identity.audienceId,
      sessionId: params.sessionId,
    });
    const effective = resolvedCfg.settings;
    const localRule = identity.fieldType === 'public_group'
      ? this.groupTrials.resolve(this.groupTrialContext(params.sessionId, identity, resolvedCfg)).rule : undefined;
    const thetaHash = this.ensureCurrentThetaSnapshot({
      roleId: identity.roleId, audienceKind: identity.audienceKind, nowIso, rule: localRule,
    });

    const directMentioned =
      params.directMentioned ?? /(@[^\s]+|\[提及机器人\])/.test(params.userText);
    this.lastUserTurnBySession.set(params.sessionId, {
      text: params.userText,
      directMentioned,
    });
    this.pendingGeneration.delete(params.sessionId);

    // 1. Dual-Mode Harassment Guard:
    //    - `compliant_guarded`: 0ms strike counter -> cooldown/blocked hard reject
    //    - `suspended_research`: channels provocation into live role_life_state + relationship_ledger
    const admitted = this.admittedSpeakerBySession.get(params.sessionId);
    this.admittedSpeakerBySession.delete(params.sessionId);
    const dialogue = memoryDialogueText(params.userText);
    const alreadyGated = !!admitted && admitted.person === identity.speakerPersonId &&
      admitted.audience === identity.audienceId && identity.audienceId.startsWith('im:') &&
      admitted.intent.text === dialogue;
    const intent = alreadyGated ? admitted.intent : readTurnIntent(dialogue);
    const explicitAddress = !params.senderIsThirdPartyBot && (alreadyGated
      ? admitted.kind === 'direct_reply' : (params.imAddressed ?? params.directMentioned) === true);
    const groupAct                       = identity.fieldType === 'public_group' && identity.speakerPersonId &&
      !identity.nameCollision && !params.senderIsThirdPartyBot ? {
        kind: explicitAddress ? 'direct_reply' : 'interjection', person: identity.speakerPersonId,
        role: identity.roleId, audience: identity.audienceId,
      } : undefined;
    const harassmentResult = alreadyGated ? admitted.guard :
      effective.group.harassmentGuardEnabled && identity.speakerPersonId
        ? this.harassment.evaluate({
            roleId: identity.roleId,
            audienceId: identity.audienceId,
            personId: identity.speakerPersonId,
            text: intent.text,
            nowIso,
            guardrailMode,
          })
        : {
            verdict: 'allow'         ,
            mode: guardrailMode,
            strikeAdded: 0,
            totalStrikePoints: 0,
            reason: null,
            untilIso: null,
            affectImpact: null,
            relationalNote: null,
          };

    // 2. Live cross-session RoleLifeState + Affect-Driven Conflict Injection + RestGate / BusyGate
    let roleState = this.roleLife.getOrCreateState(identity.roleId, nowIso, effective.life);
    if (guardrailMode === 'suspended_research' && harassmentResult.affectImpact) {
      const impact = harassmentResult.affectImpact;
      // Keep the event scoped to this speaker. Shared energy is accounted for once at turn end.

      // Record conflict friction in the per-audience relationship ledger
      const noteEntry = this.relationships.propose({
        roleId: identity.roleId,
        audienceId: identity.audienceId,
        personId: identity.speakerPersonId,
        fieldKind: 'interaction_note',
        valueText: `冲突摩擦(${harassmentResult.reason ?? 'provocation'}, 累计火气=${harassmentResult.totalStrikePoints})：${impact.moodHint}`,
        provenanceQuote: dialogue.slice(0, 160) || 'provocation',
        nowIso,
      });
      this.relationships.transition(noteEntry.entryId, 'ADOPTED', nowIso);
    }

    // 2.5 Three-Stage Group Funnel:
    //     Stage 1 (0ms FastGate) -> Stage 2 (Pre-Decision DecisionGate) -> Stage 3 (Main High-Thinking LLM)
    let groupFunnelDecision                                  = null;
    // IM already applied the full gate before waking DSH. Running it again
    // interprets the synthetic direct mention as positive feedback.
    if (!alreadyGated && identity.fieldType === 'public_group' && effective.decision.enabled) {
      const nowMs = Date.parse(nowIso) || Date.now();
      const fastRes = this.fastGate.evaluateGroupGate({
        localRule,
        intent,
        roleId: identity.roleId,
        audienceId: identity.audienceId,
        speakerPersonId: identity.speakerPersonId,
        text: params.userText,
        directMentioned: params.imAddressed ?? directMentioned,
        quotedReplyToRole: false,
        skipFeedback: params.senderIsThirdPartyBot || identity.nameCollision,
        nowMs,
      });
      const researchProvocationBypass =
        guardrailMode === 'suspended_research' && harassmentResult.strikeAdded > 0;
      const hardStage1Stop = stopsGroupReply(fastRes);

      if (hardStage1Stop) {
        groupFunnelDecision = {
          shouldReply: false,
          score: 0,
          threshold:
            localRule?.threshold ?? effective.decision.groupReplyThreshold,
          backend: 'rule_only',
          fallbackUsed: false,
          latencyMs: 0,
          reason: `fast_gate:${fastRes.reason}`,
          outcomeCode: 'VOLUNTARY_SILENCE_GROUP_SKIP',
        };
      } else if (!directMentioned && !researchProvocationBypass) {
        groupFunnelDecision = await this.decisionGate.evaluateGroupReplyWillingness({
          roleId: identity.roleId,
          audienceId: identity.audienceId,
          fieldType: identity.fieldType,
          text: params.userText,
          senderName: params.speakerDisplayName,
          recentTurns: params.recentTurnTexts,
          directMentioned,
          quotedReplyToRole: false,
          senderIsThirdPartyBot: Boolean(params.senderIsThirdPartyBot),
          interjectionWeight: fastRes.ledgerWeight,
          config: {
            enabled: this.config.decision?.enabled ?? effective.decision.enabled,
            backend: this.volatileExperiment.decisionBackend ?? this.config.decision?.backend ?? effective.decision.backend,
            httpProtocol:
              this.volatileExperiment.decisionHttpProtocol ??
              this.config.decision?.httpProtocol ??
              'auto',
            fallbackToDshOnError:
              this.volatileExperiment.decisionFallbackToDsh ??
              this.config.decision?.fallbackToDshOnError ??
              true,
            dshProvider: this.config.decision?.dshProvider,
            dshModel: this.config.decision?.dshModel,
            provider: this.config.decision?.provider,
            model: this.config.decision?.model,
            groupReplyThreshold:
              localRule?.threshold ?? effective.decision.groupReplyThreshold,
            debounceCompleteThreshold:
              this.volatileExperiment.decisionDebounceThreshold ?? effective.decision.debounceCompleteThreshold,
            maxTokens: this.volatileExperiment.decisionMaxTokens ?? effective.decision.maxTokens,
            timeoutMs: this.config.decision?.timeoutMs ?? effective.decision.timeoutMs,
            endpointUrl: this.volatileExperiment.decisionEndpointUrl || this.config.decision?.endpointUrl || effective.decision.endpointUrl,
            apiKey: this.config.decision?.apiKey,
            apiKeyEnv: this.config.decision?.apiKeyEnv ?? effective.decision.apiKeyEnv,
            onnxModelPath: this.config.decision?.onnxModelPath ?? effective.decision.onnxModelPath,
          },
        });
      }

      if (groupFunnelDecision && !groupFunnelDecision.shouldReply) {
        // Intercept below-threshold group message as VOLUNTARY_SILENCE_GROUP_SKIP without waking main model
        this.ledger.recordObservation({
          obsId: `obs_skip_${randomUUID().slice(0, 12)}`,
          sessionId: params.sessionId,
          roleId: identity.roleId,
          audienceId: identity.audienceId,
          personId: identity.speakerPersonId,
          thetaHash,
          outcomeCode: groupFunnelDecision.outcomeCode,
          vetoLayer: 'none',
          occurredAt: nowIso,
          notes: {
            turnNo: params.turnNo,
            funnelStage: hardStage1Stop ? 'stage1_fast_gate' : 'stage2_decision_gate',
            score: groupFunnelDecision.score,
          },
        });
        this.storage.domain.recordTurnTelemetry({
          traceId: `${params.traceId}:decision`,
          sessionId: params.sessionId,
          roleId: identity.roleId,
          audienceId: identity.audienceId,
          turnNo: params.turnNo,
          stepNo: 1,
          thetaHash,
          provider: groupFunnelDecision.backend,
          model: 'decision-gate',
          l0Hash: this.activeL0HashValue || 'default_l0',
          l3Emitted: false,
          l3SkipReason: groupFunnelDecision.outcomeCode,
          decisionBackend: groupFunnelDecision.backend,
          decisionScore: groupFunnelDecision.score,
          decisionMs: groupFunnelDecision.latencyMs,
          sidecarTrace: {
            funnelStage: hardStage1Stop ? 'stage1_fast_gate' : 'stage2_decision_gate',
            outcomeCode: groupFunnelDecision.outcomeCode,
            threshold: groupFunnelDecision.threshold,
            fallbackUsed: groupFunnelDecision.fallbackUsed,
            reason: groupFunnelDecision.reason,
          },
          createdAt: nowIso,
        });

        const restGate = this.roleLife.evaluateRestGate({
          roleId: identity.roleId,
          userText: params.userText,
          nowIso,
          settings: effective.life,
        });
        const busyGate = this.roleLife.evaluateBusyGate({
          roleId: identity.roleId,
          userText: params.userText,
          nowIso,
          settings: effective.life,
        });
        return {
          identity,
          roleState,
          effectiveSettings: effective,
          harassment: harassmentResult,
          groupFunnelDecision,
          skipMainModel: true,
          restGate,
          busyGate,
          continuity: null,
          followupReviews: [],
          drainedNotices: [],
          authorityLock: this.relationships.getAuthorityLock(identity.roleId, identity.audienceId),
          rotatedExpressions: [],
          cue: {
            turnNo: params.turnNo,
            emitted: false,
            skipReason: 'VOLUNTARY_SILENCE_GROUP_SKIP',
            recallHandles: [],
            recallLines: [],
            steeringLines: [],
            renderedText: '',
            byteLength: 0,
          },
          stateShiftMessage: null,
          retrievalResult: null,
          steerResult: null,
          cognitivePolicy: null                                       ,
        };
      }
    }
    const restGate = this.roleLife.evaluateRestGate({
      roleId: identity.roleId,
      userText: params.userText,
      nowIso,
      settings: effective.life,
    });
    if (roleState.sleepState === 'sleeping' && restGate.bypassReason === 'urgent_or_command') {
      roleState = this.roleLife.interruptSleep(identity.roleId, nowIso, {
        wakeGraceMinutes: effective.life.wakeGraceMinutes,
        reason: 'urgent_user_message',
      });
    }
    const busyGate = this.roleLife.evaluateBusyGate({
      roleId: identity.roleId,
      userText: params.userText,
      nowIso,
      settings: effective.life,
    });

    // 3. Super-Agent Cross-Window Notices + Group->DM Continuity + Proactive 48h followup_review
    const drainedNotices = this.crossWindow.drainNotices({
      roleId: identity.roleId,
      audienceId: identity.audienceId,
      sessionId: params.sessionId,
      nowIso,
      limit: 6,
    });
    const continuity = this.crossWindow.buildGroupToDmContinuityHint({
      roleId: identity.roleId,
      personId: identity.speakerPersonId,
      currentFieldType: identity.fieldType,
      nowIso,
      lookbackMinutes: effective.group.crossWindowContinuityMinutes,
    });
    const followupReviews = this.storage.domain.markFollowupReviewOnUserReply(
      identity.roleId,
      identity.audienceId,
      nowIso,
    );
    if (followupReviews.length > 0) {
      this.activeFollowupIdsBySession.set(
        params.sessionId,
        followupReviews.map((f) => f.messageId),
      );
    }

    // 4. Adopted Relationship Authority Lock + 336h Decay-Rotated Adopted Expressions
    const authorityLock = this.relationships.getAuthorityLock(identity.roleId, identity.audienceId, identity.speakerPersonId);
    const rotatedExpressions = this.expressionAdoption.selectForTurn({
      roleId: identity.roleId,
      audienceId: identity.audienceId,
      fieldType: identity.fieldType,
      nowIso,
      rulesPerTurn: effective.expression.rulesPerTurn,
      defaultDecayHours: effective.expression.rotationDecayHours,
      recordInjection: false,
    });

    const emitter = this.getEmitter(params.sessionId);
    const queryTokens = tokenize(params.userText);
    const queryFtsMatch = buildFtsMatchExpr(queryTokens);

    let queryVector                  = null;
    let embeddingModelId                = null;
    if (params.userText.trim().length > 0) {
      try {
        const emb = await this.embedder.embedOne(params.userText);
        if (emb.vector.length > 0) {
          queryVector = Array.from(emb.vector);
          embeddingModelId = emb.modelId;
        }
      } catch {
        // Vector failure never blocks lexical retrieval
      }
    }

    const seed = createHash('sha256')
      .update(`${params.sessionId}:${params.turnNo}:${this.volatileExperiment.scpMode}`)
      .digest('hex');

    const meta              = {
      traceId: params.traceId,
      deterministicSeed: seed,
      algorithmId: 'baseline.fts_ppr_affect_v1',
      volatileParams: {
        scpMode: this.volatileExperiment.scpMode,
        temporalMode: this.volatileExperiment.temporalMode,
        transparencyLevel: this.volatileExperiment.transparencyLevel,
        guardrailMode,
        strictPrivacyIsolation,
      },
      budgetMs: this.volatileExperiment.sidecarBudgetMs,
    };

    const dbPath = this.storage.getDbPath();
    const canQueryDbFromSidecar = dbPath !== ':memory:' && dbPath.trim().length > 0;
    const channelAudienceId =
      this.volatileExperiment.channelMemoryEnabled && `channel:${identity.roleId}` !== identity.audienceId
        ? `channel:${identity.roleId}`
        : null;

    const retrievePayload                  = {
      scope: {
        roleId: identity.roleId,
        audienceId: identity.audienceId,
        allowedVisibilities: identity.allowedVisibilities,
        speakerPersonId: identity.speakerPersonId,
        strictPrivacyIsolation,
        channelAudienceId,
        minUserSlots: this.volatileExperiment.minUserSlots ?? 1,
        minChannelSlots: this.volatileExperiment.minChannelSlots ?? 1,
      },
      queryText: params.userText,
      queryTokens,
      queryFtsMatch,
      tokenizerVersion: TOKENIZER_VERSION,
      queryVector,
      embeddingModelId,
      localQuery128: embeddingModelId && !embeddingModelId.startsWith('local-ngram-hash-')
        ? Array.from(computeLocalHashEmbedding(params.userText)) : undefined,
      recentTurnTexts: params.recentTurnTexts ?? [],
      alreadyInSurfaceHandles: emitter.knownSurfaceHandles,
      affectState: {
        valence: roleState.valence,
        arousal: roleState.arousal,
        joy: roleState.joy,
        anger: roleState.anger,
        sorrow: roleState.sorrow,
        fear: roleState.fear,
      },
      candidateLimits: { maxInlineCards: 3, maxChars: this.volatileExperiment.maxCueChars },
      retrievalOptions: {
        mmrLambda: this.volatileExperiment.mmrLambda ?? 0.7,
        dynamicRouteWeighting: this.volatileExperiment.dynamicRouteWeighting !== false,
        nowIso,
      },
      dbPath,
    };

    const retrievalResult =
      sidecar && canQueryDbFromSidecar
        ? await sidecar.callWithFallback                                   (
            'memory.retrieve',
            meta,
            retrievePayload,
            () => ({ shouldEmit: false, skipReason: 'ts_fallback', topicDriftScore: 0, cards: [], spilledHandles: [] }),
          )
        : null;

    // Evaluate SCP VAR(1), Temporal Chronos/Aion, and Recursive Observation sidecar engines when healthy
    const nowEventMs = Date.parse(nowIso) || this.nowMsFn();
    const { tracker, context: observed, commit } = this.observations.begin(
      identity, params.sessionId, nowEventMs, params.traceId,
    );
    const elapsedSec = Math.max(0, (nowEventMs - tracker.lastEventMs) / 1000);
    const fieldSwitched = tracker.lastFieldType !== identity.fieldType;
    const missing = observed.channelSuspended || observed.interrupted || observed.quota ||
      observed.refusal || observed.continuityWiped || observed.replay;
    const group = identity.fieldType === 'public_group';
    const fieldExpected = resolveTemporalAffectPriorsForField(identity.fieldType).expectedReturnSec;
    const direct = group && explicitAddress && groupAct && !observed.replay && !observed.readFailed
      ? directReturnClock(tracker, nowEventMs, missing) : null;
    const expectedReturnSec = direct?.expected ?? fieldExpected;
    const timeGap = direct ? direct.elapsed ?? 0 : elapsedSec;
    const updateHorizon = !group || !!direct;
    if (missing || (direct && direct.elapsed === null)) {
      tracker.retention = 0;
      tracker.frozenProtention = null;
      if (!direct) tracker.lastDirectMs = null;
    }
    const signals = turnSignals(dialogue, !missing && observed.restored ? elapsedSec : null,
      fieldExpected, harassmentResult.strikeAdded > 0, intent);
    const style = identity.speakerPersonId && !identity.nameCollision && !params.senderIsThirdPartyBot &&
      (group || identity.fieldType === 'private_dm') && !observed.replay && !observed.readFailed
      ? this.groupHabits.observe({
          roleId: identity.roleId, audienceId: identity.audienceId, personId: identity.speakerPersonId,
          nowIso, intent, group, direct: !group || explicitAddress,
          friction: harassmentResult.strikeAdded > 0, mode: this.config.fastGate?.groupHabitMode ?? 'observe',
          eventKey: alreadyGated ? admitted.eventKey : params.traceId, token: alreadyGated ? admitted.token : undefined,
        }) : undefined;
    const priorKnown = updateHorizon && !missing && tracker.frozenProtention !== null;
    const liveSidecar = this.sidecarClient;

    let scpSummary                                     ;
    let temporalSummary                                     ;
    let recObsSummary                                     ;
    let scpCompetitionIndex = 0;
    let isPlayfulTaskBanter = false;
    let kActive = false;
    let kTopTarget                = null;

    if (liveSidecar && canQueryDbFromSidecar) {
      const scpPromise =
        this.volatileExperiment.scpMode !== 'off'
          ? liveSidecar.callWithFallback                                              (
              'scp.evaluate',
              { ...meta, algorithmId: 'baseline.scp_v1' },
              {
                roleId: identity.roleId,
                personId: identity.speakerPersonId ?? identity.audienceId,
                fieldType: identity.fieldType,
                mode: this.volatileExperiment.scpMode,
                currentEffectiveness: signals.effectiveness,
                exogenousInputs: {
                  ruleSwitch: fieldSwitched ? 1.0 : 0.0,
                  narrativePolarity: signals.polarity,
                },
                messageText: dialogue,
                hasTaskAnchor: /代码|项目|作业|问题|文档|怎么|帮我|debug|fix|task/i.test(dialogue),
                activeAudienceCount: observed.activeAudienceCount,
                thirdPartyMentions: (dialogue.match(/@\S+/g) ?? []).length,
                symbolicDisplacement: signals.hostile ? 0.5 : 0,
                forgettingFactor: identity.fieldType === 'public_group' ? 0.99 : 0.98,
                ridgeLambda: identity.fieldType === 'public_group' ? 1.0 : 2.0,
                diagPrior: identity.fieldType === 'public_group' ? 0.15 : 0.25,
                prevVarState: tracker.varState,
                groupPrior: !missing && observed.restored && this.volatileExperiment.scpMode === 'scp_idiographic'
                  ? this.observations.groupPrior(identity, nowEventMs) : null,
              },
              () => ({
                symbolicCompetitionIndex: 0,
                attackClassification: { is_playful_task_banter: false },
                nextVarState: tracker .varState,
              }),
            )
          : Promise.resolve(null);

      const temporalPromise =
        this.volatileExperiment.temporalMode !== 'off'
          ? liveSidecar.callWithFallback                                              (
              'temporal.evaluate',
              { ...meta, algorithmId: 'baseline.chronos_aion_v1' },
              {
                mode: this.volatileExperiment.temporalMode,
                fieldType: identity.fieldType,
                currentTurnSignals: signals.horizon,
                elapsedSec: timeGap,
                expectedReturnSec,
                channelState: observed.channelSuspended ? 'SEVERED' : 'OPEN',
                abruptOpaqueCut: false,
                retention: tracker.retention,
                frozenProtention: priorKnown ? tracker.frozenProtention : null,
                preGapValence: tracker.preGapValence,
                narrativePolarity: signals.polarity,
                transparencyScore:
                  this.volatileExperiment.transparencyLevel === 'proactive_transparent'
                    ? 1.0
                    : this.volatileExperiment.transparencyLevel === 'reactive_honest'
                      ? 0.5
                      : 0.0,
                observedProbingRate: /(在吗|为什么|限流)/.test(params.userText) ? 1.0 : 0.0,
                independentObs: { physArousal: null, feltDurationRatio: null },
              },
              () => ({ stateLabel: 'PURE_INACTIVITY', intensity: 0, valence: 0 }),
            )
          : Promise.resolve(null);

      const recObsPromise = liveSidecar.callWithFallback                                              (
        'recursive_obs.evaluate',
        { ...meta, algorithmId: 'baseline.recursive_obs_v1' },
        {
          userText: dialogue,
          transparencyLevel: this.volatileExperiment.transparencyLevel,
          psiSensitivity: tracker.psiSensitivity,
          prevConfidence: tracker.prevConfidence,
          prevT2Flags: tracker.prevT2Flags,
          probeStreak: tracker.probeStreak,
          fieldSwitched,
          channelSuspended: observed.channelSuspended,
          continuityWiped: observed.continuityWiped,
          socialActorExpectancy: 0.5,
          functionalViolations: {
            refusal: Number(observed.refusal),
            memoryMiss: /(?:你|又)(?:怎么|是不是|又)?(?:忘了|不记得|记错了)/.test(dialogue) ? 0.5 : 0.0,
            latencyZ: observed.latencyZ ?? 0,
            toneDrift: fieldSwitched ? 0.5 : 0.0,
            quotaNotice: observed.quota ? 1 : /(配额|限流)/.test(params.userText) ? 0.8 : 0.0,
            interruption: Number(observed.interrupted),
          },
          groundTruthCause: null,
          narrativeLocked: false,
          firstOrderRecovered: false,
        },
        () => ({
          pC: 0.2,
          pK: 0.05,
          kActive: false,
          t1Chain: { topTarget: 'agent_intent', metacognitiveConfidence: 0.1 },
          t2Stopping: { flags: [], kCognitiveState: 'OPEN' },
          nextPsiSensitivity: tracker .psiSensitivity,
          nextProbeStreak: 0,
        }),
      );

      const [scpRes, tempRes, recRes] = await Promise.all([scpPromise, temporalPromise, recObsPromise]);
      if (scpRes && !scpRes.provenance.fallbackUsed) {
        if (scpRes.data.nextVarState && typeof scpRes.data.nextVarState === 'object') {
          tracker.varState = scpRes.data.nextVarState                           ;
        }
        scpCompetitionIndex = Number(scpRes.data.symbolicCompetitionIndex ?? 0) || 0;
        isPlayfulTaskBanter = Boolean(scpRes.data.attackClassification?.is_playful_task_banter);
        scpSummary = {
          audienceGaze: scpRes.data.audienceGaze ?? null,
          dErg: scpRes.data.dErg ?? null,
          nEff: scpRes.data.nEff ?? null,
          predictionSource: scpRes.data.predictionSource ?? null,
          priorNEff: scpRes.data.priorNEff ?? null,
          predictionError: scpRes.data.predictionError ?? null,
          individualError: scpRes.data.individualError ?? null,
          groupError: scpRes.data.groupError ?? null,
          adjustedError: scpRes.data.adjustedError ?? null,
          ergodicityStatus: scpRes.data.ergodicityStatus ?? null,
          symbolicCompetitionIndex: scpCompetitionIndex,
          isPlayfulTaskBanter,
        };
      }
      if (tempRes && !tempRes.provenance.fallbackUsed) {
        const horizon = tempRes.data.nextHorizon;
        temporalSummary = {
          clock: !group ? 'private' : direct ? (direct.learned ? 'direct_learned' : 'direct_prior') : 'group',
          expectedReturnSec,
          directSamples: direct?.samples ?? null,
          elapsedSec: direct ? direct.elapsed : observed.restored ? elapsedSec : null,
          probingStatus: tempRes.data.probingObservationStatus ?? 'UNMEASURED',
          protentionKnown: tempRes.data.protentionKnown ?? null,
          gatePassed: tempRes.data.gatePassed ?? null,
          stateLabel: tempRes.data.stateLabel ?? 'PURE_INACTIVITY',
          intensity: Number(tempRes.data.intensity ?? 0) || 0,
          valence: Number(tempRes.data.valence ?? 0) || 0,
        };
        if (updateHorizon) {
          if (Number.isFinite(horizon?.retention)) tracker.retention = horizon.retention;
          tracker.frozenProtention = Number.isFinite(horizon?.frozenProtention) ? horizon.frozenProtention : null;
          tracker.preGapValence = roleState.valence;
        }
      } else if (updateHorizon) {
        tracker.frozenProtention = null;
      }
      if (recRes && !recRes.provenance.fallbackUsed) {
        tracker.psiSensitivity = Number(recRes.data.nextPsiSensitivity ?? tracker.psiSensitivity);
        tracker.prevConfidence = Number(recRes.data.t1Chain?.metacognitiveConfidence ?? tracker.prevConfidence);
        tracker.prevT2Flags = Array.isArray(recRes.data.t2Stopping?.flags) ? recRes.data.t2Stopping.flags : [];
        tracker.probeStreak = Number(recRes.data.nextProbeStreak ?? 0);
        kActive = Boolean(recRes.data.kActive);
        kTopTarget = typeof recRes.data.t1Chain?.topTarget === 'string' ? recRes.data.t1Chain.topTarget : null;
        recObsSummary = {
          observed,
          pC: recRes.data.pC ?? null,
          kCognitiveState: recRes.data.t2Stopping?.kCognitiveState ?? null,
          continuitySuspended: tracker.prevT2Flags.includes('SUSPENSION_CONTINUITY'),
          metacogConfidence: tracker.prevConfidence,
          pK: Number(recRes.data.pK ?? 0) || 0,
          kActive,
          topTarget: kTopTarget,
        };
      }
      tracker.lastFieldType = identity.fieldType;
    } else {
      tracker.frozenProtention = null;
    }
    tracker.lastEventMs = nowEventMs;
    const checkpointed = commit();
    // Only combine the current, explicit correction with a sufficiently established
    // individual trajectory. An error norm by itself says nothing about intent.
    const varSurprise = this.volatileExperiment.scpMode === 'scp_idiographic' && !missing &&
      observed.restored && scpSummary?.predictionSource === 'individual' &&
      Number(scpSummary.priorNEff) >= 25 && Number(scpSummary.predictionError) >= 0.75;

    // Persist explainable RecallTrace for passive injection (NEVER increments active_access_count!)
    if (
      this.volatileExperiment.recallTraceEnabled !== false &&
      retrievalResult &&
      !retrievalResult.provenance.fallbackUsed &&
      retrievalResult.data.recallTrace
    ) {
      const rt = retrievalResult.data.recallTrace;
      const notes           = [];
      if (rt.mmrFilteredCount > 0) notes.push(`mmr_filtered:${rt.mmrFilteredCount}`);
      if (rt.expiredAtomFilteredCount > 0) notes.push(`expired_atoms_filtered:${rt.expiredAtomFilteredCount}`);
      if (channelAudienceId) {
        notes.push(`channel_joint:u=${rt.userSlotsUsed ?? 0},c=${rt.channelSlotsUsed ?? 0}`);
      }
      this.storage.living.recordRecallTrace({
        sessionId: params.sessionId,
        roleId: identity.roleId,
        audienceId: identity.audienceId,
        queryText: params.userText,
        agentic: false,
        intent: rt.intent,
        docWeight: rt.docWeight,
        graphWeight: rt.graphWeight,
        routes: rt.routes,
        candidates: rt.candidates,
        injectedIds: retrievalResult.data.cards.map((c) => c.handle.replace(/^mem\//, '')),
        notes,
        totalMs: retrievalResult.provenance.computeMs,
        createdAt: nowIso,
      });
    }

    const activeEvolved = this.storage
      .listEvolvedConstraints(identity.roleId, identity.audienceId, ['ACTIVE'])
      .map((c) => ({
        constraintId: c.constraintId,
        targetLayer: c.targetLayer,
        constraintText: c.constraintText,
      }));

    const auditMetrics = this.buildWindowMetricsFromAudit(identity.audienceId, identity.roleId);
    const steerPayload               = {
      turnNo: params.turnNo,
      fieldType: identity.fieldType,
      relationshipStage: authorityLock.roleRelation ? 'close' : 'familiar',
      affectState: {
        valence: roleState.valence,
        arousal: roleState.arousal,
        energy: roleState.energy,
        sleepState: roleState.sleepState,
      },
      recentStyleTelemetry: auditMetrics.styleTelemetry,
      previousControllerState: this.steeringStates.get(identity.audienceId) ?? {},
      candidateExpressionRules: rotatedExpressions.map((p) => ({
        memId: p.patternId,
        cueText: [p.patternText, p.usageGuide, p.avoidWhen ? '避免用于' + p.avoidWhen : null].filter(Boolean).join(' · '),
        injections: p.injectionCount,
        hoursSinceLast: p.lastInjectedAt && Number.isFinite(Date.parse(p.lastInjectedAt))
          ? Math.max(0, (nowEventMs - Date.parse(p.lastInjectedAt)) / 3_600_000) : null,
        recoveryHours: p.rotationDecayHours,
      })),
      userText: dialogue,
      transparencyLevel: this.volatileExperiment.transparencyLevel,
      scpCompetitionIndex,
      isPlayfulTaskBanter,
      kActive,
      kTopTarget,
      observedContext: {
        interrupted: observed.interrupted,
        unavailable: observed.channelSuspended || observed.quota,
        continuityWiped: observed.continuityWiped,
        correction: signals.corrected,
        varSurprise,
        resumeIntensity: priorKnown && temporalSummary?.gatePassed === true &&
          temporalSummary.stateLabel === 'TEMPORAL_AFFECT_ACTIVE' && !signals.horizon.closed &&
          !signals.corrected && !signals.hostile ? Number(temporalSummary.intensity) : 0,
      },
      activeEvolvedConstraints: activeEvolved,
      guardrailMode,
    };

    const steerResult = sidecar
      ? await sidecar.callWithFallback                             (
          'prompt.steer',
          { ...meta, algorithmId: 'baseline.schmitt_rotation_v1' },
          steerPayload,
          () => ({
            emitCue: false,
            skipReason: 'ts_fallback',
            cueDirectives: [],
            selectedRuleIds: [],
            exitIntentDetected: false,
            stateShift: null,
            nextControllerState: {},
          }),
        )
      : null;

    if (steerResult?.data.nextControllerState) {
      this.steeringStates.set(identity.audienceId, steerResult.data.nextControllerState);
    }

    // Compose L1 <state-shift> if steering or cross-window life/config shift occurred
    let stateShiftMessage                                                                     = null;
    const shiftLines           = [];
    let shiftReason = steerResult?.data.stateShift?.reason ?? '';
    if (steerResult?.data.stateShift?.text) {
      shiftLines.push(steerResult.data.stateShift.text);
    }
    if (harassmentResult.relationalNote) {
      shiftLines.push(
        `[实时情绪与关系动力学] 仅适用于当前发言人。${harassmentResult.relationalNote}`,
      );
      shiftReason = shiftReason || 'affect_conflict';
    }
    if (authorityLock.preferredAddress) {
      shiftLines.push(`称呼约定：请称呼对方为「${authorityLock.preferredAddress}」${authorityLock.roleRelation ? `（关系：${authorityLock.roleRelation}）` : ''}。`);
      shiftReason = shiftReason || 'relationship_lock';
    }
    for (const notice of drainedNotices) {
      if (
        notice.kind === 'role_life_shift' ||
        notice.kind === 'proactive_delivered' ||
        notice.kind === 'worker_progress' ||
        notice.kind === 'worker_completed' ||
        notice.kind === 'worker_failed'
      ) {
        shiftLines.push(notice.summary);
        shiftReason = shiftReason || notice.kind;
      }
    }
    if (shiftLines.length > 0) {
      const nextEpoch = (this.l1Epochs.get(params.sessionId) ?? 0) + 1;
      this.l1Epochs.set(params.sessionId, nextEpoch);
      stateShiftMessage = buildL1StateShiftMessage(
        {
          epoch: nextEpoch,
          reason: shiftReason || 'state_update',
          text: shiftLines.join('\n'),
        },
        this.volatileExperiment.l1Transport,
        false,
      );
    }

    // Augment sparse L3 directives with continuity, followup_review, rest/busy breathing cues
    const extraDirectives           = [...(steerResult?.data.cueDirectives ?? [])];
    if (style?.directive) extraDirectives.unshift(style.directive);
    if (style?.tone) extraDirectives.unshift(style.tone);
    if (harassmentResult.relationalNote) {
      extraDirectives.unshift(harassmentResult.relationalNote);
    }
    if (continuity) {
      extraDirectives.push(continuity.hintText);
    }
    if (followupReviews.length > 0) {
      const topics = followupReviews
        .map((f) => f.followupTopic || f.text.slice(0, 40))
        .join(' / ');
      extraDirectives.push(`[待复核话头 followup_review] 之前主动聊到「${topics}」，本轮自然判断对方是否已回应或完结，无需机械追问。`);
    }
    if (busyGate.delayInstruction) {
      extraDirectives.push(busyGate.delayInstruction);
    } else if (restGate.delayInstruction) {
      extraDirectives.push(restGate.delayInstruction);
    }
    const expressionFallback = !steerResult || steerResult.provenance.fallbackUsed;
    if (expressionFallback && rotatedExpressions.length > 0 && extraDirectives.length < 4) {
      const exprHint = rotatedExpressions
        .map((p) => (p.avoidWhen ? `${p.patternText}（避开：${p.avoidWhen}）` : p.patternText))
        .join('；');
      extraDirectives.push(`可自然融入的表达风格（不必生搬）：${exprHint}`);
    }
    const profileBlock = this.profiles.renderPromptBlock(
      identity.roleId,
      identity.audienceId,
      identity.speakerPersonId,
      240,
    );
    if (profileBlock && extraDirectives.length < 5) {
      extraDirectives.push(profileBlock);
    }

    // Living Cognitive Engine (v0.3.0): Lazy pointer to MAP-Elites / Canary policy & verified User Mind
    // STRICT REDLINE: Never mutate L0 prefix; only surface compact lazy `recall_read(...)` pointer in L3!
    const cognitivePolicy = this.cognitive.selectPolicyForTurn({
      roleId: identity.roleId,
      audienceId: identity.audienceId,
      fieldType: identity.fieldType,
      scenarioKey: params.scenarioKey ?? 'general',
      seed: `${params.sessionId}:${params.turnNo}:${seed}`,
      nowIso,
    });
    if (cognitivePolicy.mode === 'canary' && !cognitivePolicy.isBaseline && cognitivePolicy.patchSummary) {
      extraDirectives.push(`[Canary策略 ${cognitivePolicy.nicheKey}] ${cognitivePolicy.patchSummary}`);
    } else if (cognitivePolicy.mode === 'elite' && cognitivePolicy.recallHandle) {
      extraDirectives.push(
        `[策略记忆槽 ${cognitivePolicy.nicheKey}] 需展开细则可调用 recall_read(${cognitivePolicy.recallHandle})`,
      );
    }
    const verifiedUserModel = this.storage.cognitive.getUserModel(
      identity.roleId,
      identity.audienceId,
      identity.speakerPersonId,
    );
    if (verifiedUserModel && verifiedUserModel.status === 'verified' && extraDirectives.length < 6) {
      extraDirectives.push(
        `[个体认知模型 v${verifiedUserModel.version}] 需查阅概念词典/先验/红线可调用 recall_read(${verifiedUserModel.recallHandle})`,
      );
    }

    const term = alreadyGated && groupAct && !observed.replay && !observed.readFailed &&
      (this.config.fastGate?.groupGlossaryMode ?? 'ask') === 'ask' ? admitted.termCue : undefined;
    if (term && groupAct && !steerResult?.data.exitIntentDetected) {
      if (!term.offer) extraDirectives.unshift(term.directive);
      else if (groupAct.kind === 'interjection' && this.glossary.reserve(identity, term.offer, nowEventMs)) {
        extraDirectives.unshift(term.directive);
        groupAct.term = term.offer;
      }
    }
    const expressionTrial = alreadyGated && admitted.expression && groupAct && !observed.replay && !observed.readFailed &&
      !term && !style?.directive && (style?.tension ?? 0) < 0.75 && !steerResult?.data.exitIntentDetected &&
      expressionRooms(this.storage).some(v => v.live && v.room.sessionId === params.sessionId &&
        v.room.audienceId === identity.audienceId && v.room.botId === admitted.expression?.botId)
      ? this.expressions.trial(admitted.expression, nowEventMs) : undefined;
    if (expressionTrial) extraDirectives.push(expressionTrial.guide);
    const cue = emitter.composeTurnCue({
      turnNo: params.turnNo,
      recallCards: retrievalResult?.data.cards ?? [],
      steeringDirectives: extraDirectives,
      exitIntentDetected: steerResult?.data.exitIntentDetected ?? false,
      guardrailMode,
    });
    if (cue.emitted) {
      if (groupAct && expressionTrial && cue.renderedText.includes(expressionTrial.guide)) {
        groupAct.expression = expressionTrial;
        this.expressions.injected(expressionTrial);
      }
      for (const p of rotatedExpressions) {
        if ((expressionFallback || steerResult?.data.selectedRuleIds?.includes(p.patternId)) &&
            cue.renderedText.includes(p.patternText)) {
          this.storage.domain.recordExpressionPatternInjection(p.patternId, nowIso);
        }
      }
    }

    if (groupFunnelDecision) {
      this.storage.domain.recordTurnTelemetry({
        traceId: `${params.traceId}:decision`,
        sessionId: params.sessionId,
        roleId: identity.roleId,
        audienceId: identity.audienceId,
        turnNo: params.turnNo,
        stepNo: 1,
        thetaHash,
        provider: groupFunnelDecision.backend,
        model: 'decision-gate',
        l0Hash: this.activeL0HashValue || 'default_l0',
        l3Emitted: cue.emitted,
        l3Bytes: cue.byteLength,
        l3SkipReason: cue.skipReason,
        cueHandles: cue.recallHandles,
        decisionBackend: groupFunnelDecision.backend,
        decisionScore: groupFunnelDecision.score,
        decisionMs: groupFunnelDecision.latencyMs,
        sidecarTrace: {
          funnelStage: 'stage2_decision_gate',
          outcomeCode: groupFunnelDecision.outcomeCode,
          threshold: groupFunnelDecision.threshold,
          fallbackUsed: groupFunnelDecision.fallbackUsed,
          reason: groupFunnelDecision.reason,
        },
        createdAt: nowIso,
      });
    }

    const habitEmitted = !!style?.directive && cue.emitted && cue.renderedText.includes(style.directive);
    if (groupAct && habitEmitted) groupAct.habitId = style?.habitId;
    this.lastPreparedMetaBySession.set(params.sessionId, {
      groupAct,
      traceId: params.traceId,
      turnNo: params.turnNo,
      thetaHash,
      startedAtMs,
      l3Emitted: cue.emitted,
      l3Bytes: cue.byteLength,
      l3SkipReason: cue.skipReason ?? null,
      cueHandles: cue.recallHandles,
      decisionBackend: groupFunnelDecision?.backend ?? null,
      decisionScore: groupFunnelDecision?.score ?? null,
      decisionMs: groupFunnelDecision?.latencyMs ?? null,
      scpSummary,
      temporalSummary,
      recObsSummary,
      signals: {
        userReplyEntropy: dialogue.trim() ? computeReplyShannonEntropy(dialogue.slice(0, 4096)) : undefined,
        effectiveness: signals.effectiveness, gapObserved: signals.gapObserved,
        alignmentObserved: signals.alignmentObserved, closed: signals.horizon.closed,
      },
      trajectory: {
        sharedIntent: alreadyGated, habitCandidate: style?.candidate ?? false, habitEmitted,
        toneEmitted: !!style?.tone && cue.emitted && cue.renderedText.includes(style.tone),
        restored: observed.restored, replay: observed.replay, readFailed: observed.readFailed, checkpointed,
        steerOk: !!steerResult && !steerResult.provenance.fallbackUsed,
        evidenceCue: steerResult?.data.evidenceCue?.source ?? null,
        evidenceCueEmitted: !!steerResult?.data.evidenceCue?.text && cue.renderedText.includes(steerResult.data.evidenceCue.text),
      },
    });
    this.lastCompletedTurnCueBySession.set(params.sessionId, {
      turnNo: params.turnNo,
      l3Emitted: cue.emitted,
      cueHandles: cue.recallHandles,
      decisionBackend: groupFunnelDecision?.backend ?? null,
      decisionScore: groupFunnelDecision?.score ?? null,
    });
    this.emitRealtimeEvent({
      type: 'turn_cue_prepared',
      sessionId: params.sessionId,
      at: nowIso,
      turnNo: params.turnNo,
      l3Emitted: cue.emitted,
      cueHandles: cue.recallHandles,
      decisionScore: groupFunnelDecision?.score ?? null,
    });

    return {
      identity,
      roleState,
      effectiveSettings: effective,
      harassment: harassmentResult,
      groupFunnelDecision,
      skipMainModel: false,
      restGate,
      busyGate,
      continuity,
      followupReviews,
      drainedNotices,
      authorityLock,
      rotatedExpressions,
      cue,
      stateShiftMessage,
      retrievalResult,
      steerResult,
      cognitivePolicy,
    };
  }

  /**
   * Sanitize, segment, and pace an outbound assistant reply using the live role state
   * and multi-role effective configuration (consumed by DSH sessions or IM channel adapters).
   */
  planOutboundDelivery(params   
                               
                             
                                        
                                           
                                 
                                                         
                             
   )   
                                                                 
                                
                                        
    {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const scope = this.resolver.resolve(params.sessionId, undefined, {
      strictPrivacyIsolation: this.strictPrivacyIsolation,
    });
    const { settings } = this.multiRoleConfig.resolve({
      roleId: scope.roleId,
      fieldType: scope.fieldType,
      audienceId: scope.audienceId,
      sessionId: params.sessionId,
    });
    const roleState = this.roleLife.getOrCreateState(scope.roleId, nowIso, settings.life);
    const sanitized = sanitizeOutboundReply(params.rawText, {
      exitIntentActive: Boolean(params.exitIntentActive),
      realityPromiseGuard: settings.replyStyle.realityPromiseGuard,
      hasExecutionReceipt: Boolean(params.hasExecutionReceipt),
      guardrailMode: this.guardrailMode,
    });

    const channelCap =
      params.maxBubbles ??
      (params.capabilities
        ? scope.fieldType === 'public_group'
          ? params.capabilities.maxPassiveBubblesGroup
          : params.capabilities.maxPassiveBubblesPrivate
        : undefined);
    const unconstrainedSegments = segmentReply(sanitized.text, {
      enabled: settings.replyStyle.segmentationEnabled,
      maxBubbleChars: settings.replyStyle.maxBubbleChars,
    });
    const effectiveMaxBubbles =
      typeof channelCap === 'number' && Number.isFinite(channelCap) && channelCap >= 1
        ? Math.floor(channelCap)
        : undefined;
    const segments =
      effectiveMaxBubbles !== undefined && unconstrainedSegments.length > effectiveMaxBubbles
        ? segmentReply(sanitized.text, {
            enabled: settings.replyStyle.segmentationEnabled,
            maxBubbleChars: settings.replyStyle.maxBubbleChars,
            maxBubbles: effectiveMaxBubbles,
          })
        : unconstrainedSegments;
    const plan = planDeliveryPacing(segments, {
      mode: settings.replyStyle.typingPacingMode,
      baseDelayMs: settings.replyStyle.baseDelayMs,
      energy: roleState.energy,
      sleepState: roleState.sleepState,
      seed: `${params.sessionId}:${nowIso}`,
    });

    const richSegments                    = plan.bubbles.map((b) => ({
      kind: 'text',
      index: b.index,
      text: b.text,
      delayMs: b.delayMs,
    }));
    const richPlan                   = {
      contractVersion: COMPANION_BRIDGE_CONTRACT_VERSION,
      planId: `plan_${randomUUID().slice(0, 12)}`,
      sessionId: params.sessionId,
      roleId: scope.roleId,
      audienceId: scope.audienceId,
      fieldType: scope.fieldType,
      sanitizedText: sanitized.text,
      segments: richSegments,
      totalDelayMs: plan.totalDelayMs,
      pacingFactor: plan.pacingFactor,
      cappedByChannelBudget:
        effectiveMaxBubbles !== undefined && unconstrainedSegments.length > effectiveMaxBubbles,
      originalSegmentCount: unconstrainedSegments.length,
      energy: roleState.energy,
      sleepState: roleState.sleepState,
      moodDesc: roleState.moodDesc,
      createdAtIso: nowIso,
    };
    this.lastDeliveryPlanBySession.set(params.sessionId, richPlan);
    const generation = this.pendingGeneration.get(params.sessionId);
    this.pendingGeneration.delete(params.sessionId);
    const traceId = generation && generation.digest === createHash('sha256').update(params.rawText.trim()).digest('hex')
      ? generation.traceId : undefined;
    if (scope.fieldType === 'public_group' || traceId) {
      const act = traceId ? generation?.act : undefined;
      // Never turn a suggestion, ignored wording or truncated text into successful use.
      const used = act?.expression && this.expressions.matches(act.expression, plan.bubbles.map(b => b.text).join(''));
      this.pendingActByPlan.set(richPlan.planId, {
        sessionId: params.sessionId, traceId, act: act?.expression && !used ? { ...act, expression: undefined } : act,
      });
      if (this.pendingActByPlan.size > 512) this.pendingActByPlan.delete(this.pendingActByPlan.keys().next().value );
    }
    this.emitRealtimeEvent({
      type: 'delivery_planned',
      sessionId: params.sessionId,
      at: nowIso,
      plan: richPlan,
    });
    return { sanitized, plan, richPlan };
  }

  subscribeRealtimeEvents(listener                                         )             {
    this.realtimeListeners.add(listener);
    return () => {
      this.realtimeListeners.delete(listener);
    };
  }

  emitRealtimeEvent(event                        )       {
    for (const listener of this.realtimeListeners) {
      try {
        listener(event);
      } catch {
        // Realtime subscribers must never disrupt core companion execution
      }
    }
  }


          groupTrialContext(sessionId        , scope                                        ,
    resolved                                               ) {
    const source = resolved.provenance['decision.groupReplyThreshold'];
    const layered = source && source !== 'default';
    return {
      sessionId, roleId: scope.roleId, audienceId: scope.audienceId, now: this.nowMsFn(),
      baseSource: layered ? 'config_' + source : 'global',
      evolution: this.volatileExperiment.evolutionMode ?? 'observe',
      base: {
        threshold: layered ? resolved.settings.decision.groupReplyThreshold :
          this.volatileExperiment.decisionGroupThreshold ?? this.config.decision?.groupReplyThreshold ??
          resolved.settings.decision.groupReplyThreshold,
        daily: this.config.fastGate?.groupInterjectMaxDaily ?? DEFAULT_FAST_GATE_CONFIG.groupInterjectMaxDaily,
        interval: this.config.fastGate?.groupInterjectMinIntervalSec ?? DEFAULT_FAST_GATE_CONFIG.groupInterjectMinIntervalSec,
      },
    };
  }

  manageGroupTrial(sessionId        , request                         ) {
    this.syncLiveConfig();
    const scope = this.resolver.resolve(sessionId, undefined, { strictPrivacyIsolation: true });
    if (scope.fieldType !== 'public_group' || !this.storage.getSessionBinding(sessionId)) {
      throw new Error('仅可操作当前已绑定的群聊');
    }
    const resolved = this.multiRoleConfig.resolve({ ...scope, sessionId });
    const context = this.groupTrialContext(sessionId, scope, resolved);
    return this.groupTrials.manage(context, request);
  }

  async evaluateInboundForIm(params   
                               
                                                
                                             
                             
   )                                 {
    this.syncLiveConfig();
    const nowIso = params.nowIso ?? params.envelope.receivedAtIso ?? new Date().toISOString();
    const imMeta                      = {
      channel: params.envelope.platform === 'qq_official' ? 'qq' : params.envelope.platform,
      conversationType: params.envelope.conversationType,
      senderId: params.envelope.senderId,
      senderName: params.envelope.senderName,
      conversationTitle: params.envelope.conversationTitle,
      chatId: params.envelope.chatId,
      botId: params.envelope.botId,
      sentAt: nowIso,
      isThirdPartyBot: params.envelope.isThirdPartyBot,
    };
    this.ensureImScopeBound(params.sessionId, imMeta, nowIso);

    const scope = this.resolver.resolve(
      params.sessionId,
      {
        channelHint: imMeta.channel,
        externalUserId: imMeta.senderId,
        displayName: imMeta.senderName,
        messageText: params.envelope.text,
      },
      { strictPrivacyIsolation: this.strictPrivacyIsolation },
    );
    const resolvedGroup = this.multiRoleConfig.resolve({
      roleId: scope.roleId,
      fieldType: scope.fieldType,
      audienceId: scope.audienceId,
      sessionId: params.sessionId,
    });
    const { settings } = resolvedGroup;
    const guardrailMode = this.guardrailMode;
    const debouncePolicy = resolveDebouncePolicyForField(scope.fieldType, this.config.debounce);
    const intent = readTurnIntent(params.envelope.text);

    const harassmentResult =
      settings.group.harassmentGuardEnabled && scope.speakerPersonId
        ? this.harassment.evaluate({
            roleId: scope.roleId,
            audienceId: scope.audienceId,
            personId: scope.speakerPersonId,
            text: intent.text,
            nowIso,
            guardrailMode,
          })
        : {
            verdict: 'allow'         ,
            mode: guardrailMode,
            strikeAdded: 0,
            totalStrikePoints: 0,
            reason: null,
            untilIso: null,
            affectImpact: null,
            relationalNote: null,
          };

    if (harassmentResult.verdict === 'blocked' || harassmentResult.verdict === 'cooldown') {
      const thetaHash = this.ensureCurrentThetaSnapshot({
        roleId: scope.roleId,
        audienceKind: scope.audienceKind,
        nowIso,
      });
      this.ledger.recordObservation({
        obsId: `obs_im_harass_${randomUUID().slice(0, 10)}`,
        sessionId: params.sessionId,
        roleId: scope.roleId,
        audienceId: scope.audienceId,
        personId: scope.speakerPersonId,
        thetaHash,
        outcomeCode: 'VOLUNTARY_SILENCE_CLOSING',
        vetoLayer: 'none',
        occurredAt: nowIso,
        notes: { source: 'companion_bridge_v1', reason: harassmentResult.reason },
      });
      return {
        shouldEnter: false,
        skipReason: harassmentResult.reason ?? `harassment_${harassmentResult.verdict}`,
        scope,
        fieldType: scope.fieldType,
        directMentioned: params.envelope.directMentioned,
        harassmentVerdict: harassmentResult.verdict,
        willingnessScore: 0,
        decisionBackend: 'rule_only',
        debouncePolicy: {
          enabled: debouncePolicy.enabled,
          minMs: debouncePolicy.minMs,
          maxMs: debouncePolicy.maxMs,
          totalCeilingMs: debouncePolicy.totalCeilingMs,
          maxMergedChars: debouncePolicy.maxMergedChars,
        },
      };
    }

    const receipt = this.lastDeliveryReceiptBySession.get(params.sessionId);
    const quotedBot = !params.envelope.isThirdPartyBot && !!params.envelope.replyToMessageId &&
      ((receipt?.outcomeCode === 'DELIVERED_OK' && receipt.deliveredCount > 0 &&
        receipt.deliveryMode !== 'dry_run' && receipt.deliveryMode !== 'local' &&
        !!receipt.providerMessageIds?.includes(params.envelope.replyToMessageId)) ||
        (scope.fieldType === 'public_group' && this.fastGate.quotesInterjection(
          scope.roleId, scope.audienceId, params.envelope.replyToMessageId, Date.parse(nowIso))));
    const trusted = !!scope.speakerPersonId && !scope.nameCollision && !params.envelope.isThirdPartyBot;
    const habitMode = this.config.fastGate?.groupHabitMode ?? 'observe';
    if (scope.fieldType === 'public_group' && trusted && params.envelope.replyToMessageId && habitMode === 'apply') {
      this.groupHabits.feedback({ roleId: scope.roleId, audienceId: scope.audienceId,
        personId: scope.speakerPersonId  }, intent, params.envelope.replyToMessageId, nowIso);
    }
    const eventKey = params.envelope.messageId || createHash('sha256').update(
      JSON.stringify([params.sessionId, nowIso, intent.text])).digest('hex');
    // Independent of the reply decision. A silent, ordinary human turn can
    // demonstrate a style, but learning must never open the fast gate.
    let expression                            ;
    const envelope = params.envelope;
    if (trusted && scope.fieldType === 'public_group' && envelope.platform === 'qq_official' &&
        envelope.conversationType === 'group' && envelope.messageId && !envelope.attachments?.length &&
        !harassmentResult.strikeAdded && envelope.senderId && envelope.senderId !== envelope.botId &&
        scope.audienceId === 'im:qq:group:' + envelope.chatId) {
      const binding = expressionRooms(this.storage).find(v => v.live && v.room.sessionId === params.sessionId &&
        v.room.audienceId === scope.audienceId && v.room.botId === envelope.botId && v.room.roleId === scope.roleId);
      if (binding) expression = this.expressions.observe({ ...binding.room, person: scope.speakerPersonId ,
        intent, event: envelope.messageId, now: Date.parse(nowIso), reply: envelope.replyToMessageId,
        direct: !!envelope.directMentioned });
    }
    const termCue = trusted && scope.fieldType === 'public_group' && params.envelope.platform === 'qq_official' &&
      params.envelope.conversationType === 'group' && !harassmentResult.strikeAdded && !intent.quiet &&
      !intent.resume && !intent.hostile && !intent.preference && !intent.corrected && !intent.repair
      ? this.glossary.observe({
          roleId: scope.roleId, audienceId: scope.audienceId, person: scope.speakerPersonId ,
          eventKey, text: intent.text, now: Date.parse(nowIso), reply: params.envelope.replyToMessageId,
          mode: this.config.fastGate?.groupGlossaryMode ?? 'ask',
          mayAsk: params.envelope.canAskGroupTerm === true && settings.decision.enabled,
          addressed: params.envelope.directMentioned || quotedBot,
        }) : undefined;
    const rememberAdmission = (kind                  ) => {
      if (!trusted) return;
      const person = scope.speakerPersonId ;
      const token = kind === 'direct_reply' && intent.preference && habitMode !== 'off'
        ? this.groupHabits.issueEvidence({roleId: scope.roleId, audienceId: scope.audienceId,
            personId: person, nowMs: Date.parse(nowIso), intent, eventKey}) : undefined;
      this.admittedSpeakerBySession.set(params.sessionId, {
        person, audience: scope.audienceId, guard: harassmentResult, kind, intent, eventKey, token, termCue, expression,
      });
      if (this.admittedSpeakerBySession.size > 512) this.admittedSpeakerBySession.delete(this.admittedSpeakerBySession.keys().next().value );
    };
    if (scope.fieldType === 'public_group' && settings.decision.enabled) {
      const localRule = this.groupTrials.resolve(this.groupTrialContext(params.sessionId, scope, resolvedGroup)).rule;
      const directMentioned = (Boolean(params.envelope.directMentioned) || quotedBot) && !params.envelope.isThirdPartyBot;
      const nowMs = Date.parse(nowIso) || Date.now();
      const fastRes = this.fastGate.evaluateGroupGate({
        localRule,
        intent: termCue?.offer ? { ...intent, opening: true } : intent,
        roleId: scope.roleId,
        audienceId: scope.audienceId,
        speakerPersonId: scope.speakerPersonId,
        text: params.envelope.text,
        directMentioned,
        quotedReplyToRole: quotedBot,
        replyToMessageId: params.envelope.replyToMessageId,
        skipFeedback: !trusted,
        nowMs,
      });
      const hardStage1Stop = stopsGroupReply(fastRes);

      if (hardStage1Stop) {
        const thetaHash = this.ensureCurrentThetaSnapshot({
          rule: localRule,
          roleId: scope.roleId,
          audienceKind: scope.audienceKind,
          nowIso,
        });
        this.ledger.recordObservation({
          obsId: `obs_im_fg_${randomUUID().slice(0, 10)}`,
          sessionId: params.sessionId,
          roleId: scope.roleId,
          audienceId: scope.audienceId,
          personId: scope.speakerPersonId,
          thetaHash,
          outcomeCode: 'VOLUNTARY_SILENCE_GROUP_SKIP',
          vetoLayer: 'none',
          occurredAt: nowIso,
          notes: { source: 'companion_bridge_v1', stage: 'fast_gate', reason: fastRes.reason },
        });
        return {
          shouldEnter: false,
          skipReason: `fast_gate:${fastRes.reason}`,
          scope,
          fieldType: scope.fieldType,
          directMentioned,
          harassmentVerdict: harassmentResult.verdict,
          willingnessScore: 0,
          decisionBackend: 'rule_only',
          debouncePolicy: {
            enabled: debouncePolicy.enabled,
            minMs: debouncePolicy.minMs,
            maxMs: debouncePolicy.maxMs,
            totalCeilingMs: debouncePolicy.totalCeilingMs,
            maxMergedChars: debouncePolicy.maxMergedChars,
          },
        };
      }

      if (!directMentioned) {
        const evalText =
          params.envelope.text.trim() ||
          (params.envelope.attachments && params.envelope.attachments.length > 0
            ? params.envelope.attachments
                .map((a) => (a.kind === 'image' ? '[图片]' : a.kind === 'audio' ? '[语音]' : '[文件]'))
                .join(' ')
            : '');
        const decision = await this.decisionGate.evaluateGroupReplyWillingness({
          roleId: scope.roleId,
          audienceId: scope.audienceId,
          fieldType: scope.fieldType,
          text: evalText,
          senderName: params.envelope.senderName,
          recentTurns: params.recentTurns,
          directMentioned: false,
          quotedReplyToRole: quotedBot,
          senderIsThirdPartyBot: Boolean(params.envelope.isThirdPartyBot),
          interjectionWeight: fastRes.ledgerWeight,
          config: {
            enabled: this.config.decision?.enabled ?? settings.decision.enabled,
            backend:
              this.volatileExperiment.decisionBackend ??
              this.config.decision?.backend ??
              settings.decision.backend,
            httpProtocol:
              this.volatileExperiment.decisionHttpProtocol ??
              this.config.decision?.httpProtocol ??
              'auto',
            fallbackToDshOnError:
              this.volatileExperiment.decisionFallbackToDsh ??
              this.config.decision?.fallbackToDshOnError ??
              true,
            dshProvider: this.config.decision?.dshProvider,
            dshModel: this.config.decision?.dshModel,
            provider: this.config.decision?.provider,
            model: this.config.decision?.model,
            groupReplyThreshold: localRule.threshold,
            debounceCompleteThreshold:
              this.volatileExperiment.decisionDebounceThreshold ??
              settings.decision.debounceCompleteThreshold,
            maxTokens: this.volatileExperiment.decisionMaxTokens ?? settings.decision.maxTokens,
            timeoutMs: this.config.decision?.timeoutMs ?? settings.decision.timeoutMs,
            endpointUrl:
              this.volatileExperiment.decisionEndpointUrl ||
              this.config.decision?.endpointUrl ||
              settings.decision.endpointUrl,
            apiKey: this.config.decision?.apiKey,
            apiKeyEnv: this.config.decision?.apiKeyEnv ?? settings.decision.apiKeyEnv,
            onnxModelPath: this.config.decision?.onnxModelPath ?? settings.decision.onnxModelPath,
          },
        });
        if (!decision.shouldReply) {
          const thetaHash = this.ensureCurrentThetaSnapshot({
            rule: localRule,
            roleId: scope.roleId,
            audienceKind: scope.audienceKind,
            nowIso,
          });
          this.ledger.recordObservation({
            obsId: `obs_im_dg_${randomUUID().slice(0, 10)}`,
            sessionId: params.sessionId,
            roleId: scope.roleId,
            audienceId: scope.audienceId,
            personId: scope.speakerPersonId,
            thetaHash,
            outcomeCode: decision.outcomeCode,
            vetoLayer: 'none',
            occurredAt: nowIso,
            notes: {
              source: 'companion_bridge_v1',
              stage: 'decision_gate',
              backend: decision.backend,
              fallbackUsed: decision.fallbackUsed,
              latencyMs: decision.latencyMs,
              score: decision.score,
              reason: decision.reason,
            },
          });
          return {
            shouldEnter: false,
            skipReason: decision.reason || 'decision_gate_skip',
            scope,
            fieldType: scope.fieldType,
            directMentioned: false,
            harassmentVerdict: harassmentResult.verdict,
            willingnessScore: decision.score,
            decisionBackend: decision.backend,
            debouncePolicy: {
              enabled: debouncePolicy.enabled,
              minMs: debouncePolicy.minMs,
              maxMs: debouncePolicy.maxMs,
              totalCeilingMs: debouncePolicy.totalCeilingMs,
              maxMergedChars: debouncePolicy.maxMergedChars,
            },
          };
        }
        rememberAdmission(quotedBot ? 'direct_reply' : 'interjection');
        return {
          shouldEnter: true,
          skipReason: null,
          scope,
          fieldType: scope.fieldType,
          directMentioned: false,
          harassmentVerdict: harassmentResult.verdict,
          willingnessScore: decision.score,
          decisionBackend: decision.backend,
          debouncePolicy: {
            enabled: debouncePolicy.enabled,
            minMs: debouncePolicy.minMs,
            maxMs: debouncePolicy.maxMs,
            totalCeilingMs: debouncePolicy.totalCeilingMs,
            maxMergedChars: debouncePolicy.maxMergedChars,
          },
        };
      }
    }

    if (scope.fieldType === 'public_group') {
      rememberAdmission(params.envelope.directMentioned || quotedBot ? 'direct_reply' : 'interjection');
    }

    return {
      shouldEnter: true,
      skipReason: null,
      scope,
      fieldType: scope.fieldType,
      directMentioned: params.envelope.directMentioned,
      harassmentVerdict: harassmentResult.verdict,
      willingnessScore: 1,
      decisionBackend: null,
      debouncePolicy: {
        enabled: debouncePolicy.enabled,
        minMs: debouncePolicy.minMs,
        maxMs: debouncePolicy.maxMs,
        totalCeilingMs: debouncePolicy.totalCeilingMs,
        maxMergedChars: debouncePolicy.maxMergedChars,
      },
    };
  }

  settleImDeliveryReceipt(report                       )       {
    const pending = report.planId ? this.pendingActByPlan.get(report.planId) : undefined;
    if (pending && pending.sessionId !== report.sessionId) return;
    const key = JSON.stringify([report.sessionId, report.planId]);
    const obsId = 'obs_im_dlv_' + (report.planId ? createHash('sha256').update(key).digest('hex') : randomUUID());
    if (report.planId) {
      if (this.settledPlans.has(key) || this.storage.connection.prepare(
        'SELECT 1 FROM channel_observations WHERE obs_id=?').get(obsId)) return;
      this.settledPlans.add(key);
      if (this.settledPlans.size > 2048) this.settledPlans.delete(this.settledPlans.values().next().value );
      this.pendingActByPlan.delete(report.planId);
    }
    const settledAtIso = report.settledAtIso ?? new Date().toISOString();
    const normalized                        = { ...report, settledAtIso };
    this.lastDeliveryReceiptBySession.set(report.sessionId, normalized);
    if (report.deliveryMode === 'dry_run' || report.deliveryMode === 'local') {
      this.emitRealtimeEvent({ type: 'delivery_settled', sessionId: report.sessionId, at: settledAtIso, receipt: normalized });
      return;
    }
    const scope = this.resolver.resolve(report.sessionId, undefined, {
      strictPrivacyIsolation: this.strictPrivacyIsolation,
    });
    const act = pending?.act?.role === scope.roleId && pending.act.audience === scope.audienceId
      ? pending.act : undefined;
    if (act || scope.fieldType !== 'public_group') {
      this.observations.recordOutcome(report.sessionId, report.outcomeCode, act?.person);
    }
    if (
      scope.fieldType === 'public_group' && act && pending?.traceId &&
      report.outcomeCode === 'DELIVERED_OK' &&
      !report.interrupted && report.deliveredCount > 0 && report.deliveredCount === report.totalCount
    ) {
      this.fastGate.recordGroupDeliveredReply({
        roleId: scope.roleId,
        audienceId: scope.audienceId,
        actKind: act.kind,
        speakerPersonId: act.person,
        providerMessageIds: report.providerMessageIds,
        observationId: obsId,
        nowMs: Date.parse(settledAtIso) || Date.now(),
      });
      this.expressions.delivered({roleId: act.role, audienceId: act.audience, sessionId: report.sessionId},
        act.person, act.expression, report.providerMessageIds ?? [], Date.parse(settledAtIso));
      if (act.term && (this.config.fastGate?.groupGlossaryMode ?? 'ask') === 'ask') {
        this.glossary.delivered(scope, act.term, report.providerMessageIds ?? [], Date.parse(settledAtIso));
      }
      if (act.habitId && this.config.fastGate?.groupHabitMode === 'apply') {
        this.groupHabits.delivered({roleId: act.role, audienceId: act.audience, personId: act.person},
          act.habitId, report.providerMessageIds ?? [], Date.parse(settledAtIso));
      }
    }
    const thetaHash = this.ensureCurrentThetaSnapshot({
      roleId: scope.roleId,
      audienceKind: scope.audienceKind,
      nowIso: settledAtIso,
    });
    const isStructuralMissing =
      report.outcomeCode === 'SM_QUOTA_EXHAUSTED' ||
      report.outcomeCode === 'SM_RATE_LIMITED_429' ||
      report.outcomeCode === 'SM_UPSTREAM_OUTAGE' ||
      report.outcomeCode === 'SM_REFUSAL_CLASSIFIER' ||
      report.outcomeCode === 'SM_CIRCUIT_BREAKER';
    this.ledger.recordObservation({
      obsId,
      sessionId: report.sessionId,
      roleId: scope.roleId,
      audienceId: scope.audienceId,
      personId: act?.person ?? (scope.fieldType === 'public_group' ? null : scope.speakerPersonId),
      thetaHash,
      outcomeCode: report.outcomeCode,
      vetoLayer: isStructuralMissing ? 'upstream' : 'none',
      occurredAt: settledAtIso,
      notes: {
        source: 'companion_bridge_v1',
        planId: report.planId ?? null,
        generationTraceId: pending?.traceId ?? null,
        actKind: act?.kind ?? null,
        deliveredCount: report.deliveredCount,
        totalCount: report.totalCount,
        interrupted: report.interrupted,
        failedReason: report.failedReason ?? null,
        providerMessageIds: report.providerMessageIds ?? [],
      },
    });
    this.emitRealtimeEvent({
      type: 'delivery_settled',
      sessionId: report.sessionId,
      at: settledAtIso,
      receipt: normalized,
    });
  }

  getSessionCompanionSnapshot(
    sessionId        ,
    nowIso = new Date().toISOString(),
  )                           {
    this.syncLiveConfig();
    const scope = this.resolver.resolve(sessionId, undefined, {
      strictPrivacyIsolation: this.strictPrivacyIsolation,
    });
    const { settings } = this.multiRoleConfig.resolve({
      roleId: scope.roleId,
      fieldType: scope.fieldType,
      audienceId: scope.audienceId,
      sessionId,
    });
    const state = this.roleLife.getOrCreateState(scope.roleId, nowIso, settings.life);
    const lock = this.relationships.getAuthorityLock(scope.roleId, scope.audienceId);
    const pendingOutbox                            = this.storage.domain
      .listPendingOutbox(scope.roleId, scope.audienceId)
      .map((r) => ({
        messageId: r.messageId,
        roleId: r.roleId,
        audienceId: r.audienceId,
        targetSessionId: r.targetSessionId,
        producerKind: r.producerKind,
        text: r.text,
        metadataJson: r.metadataJson,
        createdAt: r.createdAt,
        expiresAt: r.expiresAt,
        followupTopic: r.followupTopic,
      }));
    const lastMeta = this.lastPreparedMetaBySession.get(sessionId);
    const completedCue = this.lastCompletedTurnCueBySession.get(sessionId) ?? null;
    return {
      contractVersion: COMPANION_BRIDGE_CONTRACT_VERSION,
      sessionId,
      roleId: scope.roleId,
      roleName: this.config.l0Persona?.roleName?.trim() || scope.roleId,
      scope,
      guardrailMode: this.guardrailMode,
      lifeState: {
        sleepState: state.sleepState,
        energy: state.energy,
        moodDesc: state.moodDesc,
        joy: state.joy,
        anger: state.anger,
        sorrow: state.sorrow,
        fear: state.fear,
        valence: state.valence,
        arousal: state.arousal,
      },
      relationshipLock: {
        preferredAddress: lock.preferredAddress,
        roleRelation: lock.roleRelation,
        boundaries: lock.boundaries,
      },
      pendingOutbox,
      lastTurnCue: lastMeta
        ? {
            turnNo: lastMeta.turnNo,
            l3Emitted: lastMeta.l3Emitted,
            cueHandles: lastMeta.cueHandles,
            decisionBackend: lastMeta.decisionBackend,
            decisionScore: lastMeta.decisionScore,
          }
        : completedCue,
      lastDeliveryPlan: this.lastDeliveryPlanBySession.get(sessionId) ?? null,
      lastDeliveryReceipt: this.lastDeliveryReceiptBySession.get(sessionId) ?? null,
      updatedAtIso: nowIso,
    };
  }

  getHostApiServer()                     {
    if (!this.hostMountedApiServer) {
      this.hostMountedApiServer = new CompanionApiServer(this, {
        host: this.config.apiServer?.host ?? '127.0.0.1',
        port: 0,
        staticDir: this.config.apiServer?.staticDir,
        getLatestSession: () => this.latestObservedSession,
      });
    }
    return this.hostMountedApiServer;
  }

  createBridgeService()                               {
    const mapOutbox = (r   
                        
                     
                         
                                     
                           
                   
                           
                        
                               
                                   
     )                          => ({
      messageId: r.messageId,
      roleId: r.roleId,
      audienceId: r.audienceId,
      targetSessionId: r.targetSessionId,
      producerKind: r.producerKind,
      text: r.text,
      metadataJson: r.metadataJson,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      followupTopic: r.followupTopic,
    });

    return Object.freeze                              ({
      contractVersion: COMPANION_BRIDGE_CONTRACT_VERSION,
      pluginVersion: '0.7.0',
      ensureImScopeBound: (sessionId, envelope, nowIso = new Date().toISOString()) => {
        const imMeta                      = {
          channel: envelope.platform === 'qq_official' ? 'qq' : envelope.platform,
          conversationType: envelope.conversationType,
          senderId: envelope.senderId,
          senderName: envelope.senderName,
          conversationTitle: envelope.conversationTitle,
          chatId: envelope.chatId,
          botId: envelope.botId,
          sentAt: nowIso,
          isThirdPartyBot: envelope.isThirdPartyBot,
        };
        this.ensureImScopeBound(sessionId, imMeta, nowIso);
        return this.resolver.resolve(
          sessionId,
          {
            channelHint: imMeta.channel,
            externalUserId: imMeta.senderId,
            displayName: imMeta.senderName,
            messageText: envelope.text,
          },
          { strictPrivacyIsolation: this.strictPrivacyIsolation },
        );
      },
      evaluateInbound: (params) => this.evaluateInboundForIm(params),
      planOutbound: (params) => this.planOutboundDelivery(params).richPlan,
      settleDelivery: (report) => this.settleImDeliveryReceipt(report),
      noteSessionReset: (sessionId        ) => this.observations.resetSession(sessionId),
      registerImConnectionProbe: (probe) => {
        this.imConnectionProbes.add(probe);
        return () => { this.imConnectionProbes.delete(probe); };
      },
      manageGroupTrial: (sessionId        , request                         ) => this.manageGroupTrial(sessionId, request),
      setOutboxTransport: (transport                              ) => {
        if (!transport) {
          this.outbox.setTransport(null);
          return () => {};
        }
        const wrapped = (receipt                         ) => transport(mapOutbox(receipt));
        this.outbox.setTransport(wrapped);
        return () => {
          this.outbox.setTransport(null);
        };
      },
      flushOutbox: () => this.outbox.flushDue(),
      enqueueProactiveTest: (params) => {
        const roleId = params.roleId?.trim() || this.config.roleId || 'companion-default';
        const nowIso = new Date().toISOString();
        this.upsertRolePreservingRevision(roleId, nowIso, this.config.l0Persona?.roleName);
        const receipt = this.outbox.enqueue({
          roleId,
          audienceId: params.audienceId,
          targetSessionId: params.targetSessionId ?? null,
          producerKind: params.producerKind ?? 'manual_im_proactive',
          text: params.text,
          expiresInMs: 60 * 60_000,
        });
        const env = mapOutbox(receipt);
        this.emitRealtimeEvent({
          type: 'outbox_enqueued',
          sessionId: env.targetSessionId,
          audienceId: env.audienceId,
          at: nowIso,
          receipt: env,
        });
        return env;
      },
      withdrawOutbox: (messageId) => this.outbox.withdraw(messageId),
      getSessionSnapshot: (sessionId, nowIso) => this.getSessionCompanionSnapshot(sessionId, nowIso),
      subscribeEvents: (listener) => this.subscribeRealtimeEvents(listener),
      listSessions: () => {
        const rows = this.storage.connection
          .prepare(
            `SELECT session_id, role_id, audience_id, last_active_at
             FROM session_bindings ORDER BY last_active_at DESC LIMIT 200`,
          )
          .all()                                  ;
        return rows.map((r) => ({
          sessionId: String(r.session_id),
          roleId: String(r.role_id),
          audienceId: String(r.audience_id),
          lastActiveAt: String(r.last_active_at),
        }));
      },
    });
  }

  /**
   * Format a live `/companion` status report for the given session.
   */
  formatCompanionStatusReport(sessionId        , nowIso = new Date().toISOString())         {
    const scope = this.resolver.resolve(sessionId, undefined, {
      strictPrivacyIsolation: this.strictPrivacyIsolation,
    });
    const resolved = this.multiRoleConfig.resolve({
      roleId: scope.roleId,
      fieldType: scope.fieldType,
      audienceId: scope.audienceId,
      sessionId,
    });
    const state = this.roleLife.getOrCreateState(scope.roleId, nowIso, resolved.settings.life);
    const cal = this.storage.domain.listActiveCalendarWindows(scope.roleId, nowIso);
    const pendingOutbox = this.storage.domain.listPendingOutbox(scope.roleId, scope.audienceId);
    const followups = this.storage.domain.listFollowupReviews(scope.roleId, scope.audienceId);
    const lock = this.relationships.getAuthorityLock(scope.roleId, scope.audienceId);
    const activeHabits = this.groupHabits.listActive(scope.roleId, scope.audienceId);
    const room = this.storage.connection.prepare(
      'SELECT considered,would_wait FROM group_conversation_state WHERE role_id=? AND audience_id=?'
    ).get(scope.roleId,scope.audienceId);
    const openTickets = this.tickets.listTickets({
      roleId: scope.roleId,
      audienceId: scope.audienceId,
      statuses: ['QUEUED', 'RUNNING'],
      limit: 10,
    });
    const decCfg = this.decisionGate.resolveEffectiveConfig();
    const rsiSm = this.storage.cognitive.listStateMachines(scope.roleId).find((m) => m.audienceId === scope.audienceId);
    const activeElites = this.storage.cognitive.listMapElites({
      roleId: scope.roleId,
      audienceId: scope.audienceId,
      status: 'ELITE',
    });
    const verifiedCrystals = this.storage.cognitive.listConceptCrystals({
      roleId: scope.roleId,
      audienceId: scope.audienceId,
      status: 'verified',
    });
    const verifiedSkills = this.storage.cognitive.listExecutableSkills({
      roleId: scope.roleId,
      audienceId: scope.audienceId,
      status: 'verified',
    });

    const lines = [
      `### Companion Runtime Status (${scope.roleId} · ${scope.fieldType})`,
      `- Scope: \`audience=${scope.audienceId}\`, \`person=${scope.speakerPersonId ?? 'none'}\`, \`vis=${scope.allowedVisibilities.join(',')}\``,
      `- Guardrails: mode=**${this.guardrailMode}**, strictPrivacyIsolation=**${this.strictPrivacyIsolation}**`,
      `- DecisionGate: backend=**${decCfg.backend}**, groupThreshold=${decCfg.groupReplyThreshold}, maxTokens=${decCfg.maxTokens} | Open Tickets: **${openTickets.length}**`,
      `- Living Cognitive Engine (v0.3.0): rsiState=**${rsiSm?.state ?? 'OBSERVE'}**, elites=**${activeElites.length}**, verifiedCrystals=**${verifiedCrystals.length}**, verifiedSkills=**${verifiedSkills.length}**`,
      `- Role Life: **${state.sleepState}** | energy=**${state.energy}/100** | mood=**${state.moodDesc}** (joy=${state.joy}, anger=${state.anger}, sorrow=${state.sorrow}, fear=${state.fear}, V=${state.valence}, A=${state.arousal})`,
      `- Body Clock: sleepDebt=${state.sleepDebtMin}m, interruptions=${state.interruptions} (early=${state.earlyInterruptions}), workload24h=${state.workload24h}`,
      `- Active Calendar: ${cal.length > 0 ? cal.map((c) => `「${c.title}」(${c.startAt}..${c.endAt})`).join(', ') : 'none'}`,
      `- Proactive (${resolved.settings.proactive.mode}): pendingOutbox=${pendingOutbox.length}, activeFollowupReview=${followups.length}, pendingEffects=${this.storage.domain.countPendingEffects()}`,
      `- Relationship Lock: address=${lock.preferredAddress ?? 'default'}, relation=${lock.roleRelation ?? 'default'}, boundaries=${lock.boundaries.length}`,
      `- Group Habits Active: ${activeHabits.length} | Config Revisions: inst=${resolved.revisions.installation}, role=${resolved.revisions.role}, field=${resolved.revisions.field}, aud=${resolved.revisions.audience}, sess=${resolved.revisions.session}`,
      `- Runtime Backends: sidecar=**${this.sidecarStatusValue}**, embeddings=\`${this.embedder.modelId}\``,
      `- WebUI / API Server: ${this.apiServerInfo ? `${this.apiServerInfo.url} (auth=${this.apiServerInfo.authRequired ? 'bearer' : 'open'}, webui=${this.apiServerInfo.staticDir ? 'ready' : 'api-only'})` : this.apiServerLastErrorValue ? `degraded (${this.apiServerLastErrorValue})` : 'disabled'}`,
    ];
    const observation = lastRsiObservation(this.storage.connection, scope.roleId, scope.audienceId);
    if (observation) {
      lines.push(`- RSI 离线观察 · ${observation.status} · 完整送达 ${observation.delivered ?? 0} · 回放 ${observation.replayedTurns ?? 0} 轮 · 候选通过 ${observation.passed ?? 0}/${observation.candidates ?? 0} · 未应用`);
    }
    const hints = this.getDegradationHints();
    if (scope.fieldType === 'public_group') {
      const terms = this.glossary.status(scope);
      if (terms) lines.push(`- 群内用语 · ${this.config.fastGate?.groupGlossaryMode ?? 'ask'} · ${terms.total} 个词，已归纳 ${terms.known} 个，待询问 ${terms.queued} 个，本轮已给出 ${terms.used}/2 次提问机会，下次整理 ${terms.next}`);
    }
    if (room) lines.push(`- 群聊节奏观察 · ${room.considered} 条非直接消息中建议稍等 ${room.would_wait} 次，实际拦截 0 次 · 习惯模式 ${this.config.fastGate?.groupHabitMode ?? 'observe'}`);
    if (hints.length > 0) {
      lines.push(`- Runtime Notes / 降级提示 (${hints.length}):`);
      for (const h of hints) {
        lines.push(`  - [${h.level.toUpperCase()}:${h.code}] ${h.zh} / ${h.en}`);
      }
    }
    return lines.join('\n');
  }

  /**
   * Execute Python Sidecar `memory.consolidate` (strictly read-only in Python) and
   * apply the returned Write Intents transactionally in TypeScript `CompanionStorage`.
   */
  async runConsolidation(params   
                            
                                
                                                                            
                            
                             
                                                               
                                          
                                          
   )           
                                           
                                                                                            
                                   
     {
    const sidecar = this.sidecarClient ?? (this.config.sidecar.enabled ? await this.ensureSidecarStarted() : null);
    const dbPath = this.storage.getDbPath();
    const emptyResponse                      = {
      scannedCount: 0,
      memoryUpdates: [],
      newConflicts: [],
      edgeIntents: [],
      invalidateEdges: [],
      stats: { reinforcedCount: 0, agedCount: 0, conflictCount: 0, supersededCount: 0 },
    };

    if (!sidecar || !dbPath || dbPath === ':memory:') {
      return {
        response: emptyResponse,
        applied: { updatedMemories: 0, insertedConflicts: 0, linkedEdges: 0, invalidatedEdges: 0 },
        fallbackUsed: true,
      };
    }

    const seed = createHash('sha256')
      .update(`consolidate:${params.roleId}:${params.audienceId}:${params.nowIso}`)
      .digest('hex');

    const payload                     = {
      dbPath,
      roleId: params.roleId,
      audienceId: params.audienceId,
      fieldType: params.fieldType,
      nowIso: params.nowIso,
      allowedVisibilities: params.allowedVisibilities,
      fadeMemAgeThreshold: params.fadeMemAgeThreshold,
      fadeMemCooldownDays: params.fadeMemCooldownDays,
      clusterEnabled: true,
    };

    const rpc = await sidecar.callWithFallback                                         (
      'memory.consolidate',
      {
        traceId: params.traceId,
        deterministicSeed: seed,
        algorithmId: 'baseline.living_consolidate_v2',
        volatileParams: {
          idleFoldMinutes: this.volatileExperiment.idleFoldMinutes,
        },
        budgetMs: Math.max(this.volatileExperiment.sidecarBudgetMs, 1000),
      },
      payload,
      () => emptyResponse,
    );

    const applied = !rpc.provenance.fallbackUsed
      ? this.storage.applyConsolidationIntents(rpc.data, params.nowIso)
      : { updatedMemories: 0, insertedConflicts: 0, linkedEdges: 0, invalidatedEdges: 0 };

    // LivingMemory v2 Pass 3: apply semantic cluster consolidation groups atomically in TS
    let clustersConsolidated = 0;
    if (!rpc.provenance.fallbackUsed && Array.isArray(rpc.data.clusterGroups) && rpc.data.clusterGroups.length > 0) {
      this.storage.atomic(() => {
        for (const group of rpc.data.clusterGroups ?? []) {
          if (!group.memberMemIds || group.memberMemIds.length < 2) continue;
          const summaryMemId = `m_cl_${createHash('sha256')
            .update(`${group.clusterId}:${group.memberMemIds.join(',')}:${params.nowIso}`)
            .digest('hex')
            .slice(0, 14)}`;
          const checksum = createHash('sha256')
            .update(`semantic_cluster|${group.roleId}|${group.audienceId}|${group.memberMemIds.slice().sort().join(',')}`)
            .digest('hex');
          const summaryHandle = this.storage.insertMemory({
            memId: summaryMemId,
            roleId: group.roleId,
            audienceId: group.audienceId,
            visibility: group.visibility,
            ownerPersonId: null,
            kind: 'episode',
            epistemicKind: 'inferred',
            title: group.suggestedTitle.slice(0, 80),
            content: group.suggestedSummary.slice(0, 600),
            firstPersonCue: group.suggestedSummary.slice(0, 160),
            spokenPrefix: '合并记忆：',
            checksum,
            eventAt: params.nowIso,
            ingestedAt: params.nowIso,
            status: 'active',
            importance: 0.45,
            confidence: 0.85,
            sourceKind: 'semantic_cluster',
          });
          for (const oldMemId of group.memberMemIds) {
            const oldHandle = `mem/${oldMemId}`;
            this.storage.linkRecallEdge({
              srcHandle: summaryHandle,
              dstHandle: oldHandle,
              edgeType: 'derived_from',
              weight: Math.max(0.5, Math.min(1.0, group.avgSimilarity || 0.8)),
              validAt: params.nowIso,
              instructionHint: 'Expand archived original memory from semantic cluster consolidation',
            });
            this.storage.living.archiveMemory(
              oldMemId,
              `semantic_cluster_consolidated:${summaryMemId}`,
              params.nowIso,
            );
          }
          clustersConsolidated += 1;
        }
      });
    }

    return {
      response: rpc.data,
      applied: { ...applied, clustersConsolidated },
      fallbackUsed: rpc.provenance.fallbackUsed,
    };
  }

  /**
   * Idle maintenance loop:
   *   1. Extract-Before-Fold memory extraction (with embeddings + recall graph edges) +
   *      episode digest registration (`derived_from` / `episodic_anchor`) + native DSH `surfaceOp: replace`
   *   2. LivingMemory consolidation (`memory.consolidate` read-only Python -> TS transactional write-back)
   *   3. Field-coupled quasi-RSI prompt evolution (`prompt.evolve`) + governance snapshot logging
   */
  async runIdleMaintenance(params   
                            
                                
                                     
                                                                           
                            
                             
                                                   
                                                             
                                                                  
                                        
                                   
                                                
                                                                            
                                               
                                         
                              
                                                                                    
                                      
                                          
                            
                           
                                  
                                
        
                                         
                                                 
   )           
                                   
                                                 
                                         
                                                                                                              
                               
                                  
                                       
                                    
                                     
      
                                                                                                   
                                                                                               
                             
                                              
                                                 
                                               
      
                             
                                             
                                                                                              
                                     
      
                                             
                                      
     {
    const activeLlm = params.llm ?? this.llm;
    const visibility                   =
      params.scopeVisibility ??
      (params.fieldType === 'private_dm'
        ? 'private_only'
        : params.fieldType === 'public_group'
          ? 'group_public'
          : 'session_isolated');

    let memoryFolded = false;
    const previewGroups = new Map                                                       ();
    let digestHandle                = null;
    const extractedHandles           = [];

    if (params.session) {
      const sessionId = params.session.id;
      const foldRes = await this.compactor.runColdMaintenance({
        onStage: params.onStage,
        session: params.session,
        retainRecentTurns: params.retainRecentTurns,
        minFoldNodes: params.minFoldNodes,
        storage: this.storage,
        scope: {
          roleId: params.roleId,
          audienceId: params.audienceId,
          visibility,
          ownerPersonId: params.personId,
        },
        nowIso: params.nowIso,
        embedder: this.embedder,
        extractBeforeFold: async (extractSlice                               ) => {
          // Reuse only newly folded, attributed IM turns. Never pool a room's
          // participants or forward extra dialogue to an external service.
          if (!params.distillTurns && this.volatileExperiment.evolutionMode === 'observe' &&
              !this.config.sidecar.url && params.audienceId.startsWith('im:')) {
            for (const node of extractSlice.slice(-80)) {
              if (node.type !== 'user/message' || node.sourceKind !== 'companion-im' || !node.sourceSpeakerId) continue;
              const meta = parseDshImSourceFromText(node.text);
              if (meta?.senderId !== node.sourceSpeakerId || meta.isThirdPartyBot || meta.senderId === meta.botId) continue;
              const kind = meta.conversationType === 'group' ? 'group' : 'dm';
              const room = meta.chatId || (kind === 'dm' ? meta.senderId : null);
              if (!room || params.audienceId !== `im:${meta.channel}:${kind}:${room}`) continue;
              const text = memoryDialogueText(node.text).slice(0, 800);
              if (!text || text.startsWith('/')) continue;
              const person = this.storage.connection.prepare(
                'SELECT person_id FROM person_aliases WHERE channel_hint=? AND external_user_id=? AND name_collision=0'
              ).get(meta.channel, meta.senderId);
              if (!person) continue;
              const id = String(person.person_id);
              const group = previewGroups.get(id) ?? [];
              group.push({ role: 'user', text, ts: meta.sentAt ?? node.ts });
              previewGroups.set(id, group);
            }
          }
          const out = await extractMemoriesFromTurns(
            {
              storage: this.storage,
              nodes: extractSlice,
              scope: {
                roleId: params.roleId,
                audienceId: params.audienceId,
                visibility,
                ownerPersonId: params.personId,
              },
              sessionId,
              nowIso: params.nowIso,
              embedder: this.embedder,
            },
            activeLlm,
          );
          extractedHandles.push(...out.extractedHandles);
          return out.extractedHandles;
        },
        summarizeEpisode: async (rawSlice, digestKey) => {
          const extractSlice = rawSlice.map(n => ({ ...n, text: memoryDialogueText(n.text) })).filter(n => n.text);
          if (activeLlm && extractSlice.length > 0) {
            try {
              const transcript = extractSlice
                .map((n) => `[${n.type === 'user/message' ? 'USER' : 'ASSISTANT'}] ${n.text.trim()}`)
                .join('\n');
              const resp = await activeLlm.complete({
                system:
                  '你是会话前情摘要器。请把下面这段即将折叠的对话浓缩成 2~3 句简洁、客观的前情背景摘要（不超过180字），保留关键事实、约定与未完话题，禁止编造细节。',
                prompt: transcript,
                temperature: 0.2,
                maxTokens: 512,
              });
              const summarized = resp.text.trim();
              if (summarized.length >= 10) {
                return {
                  handle: `ep/${digestKey}`,
                  summary: summarized.slice(0, 320),
                };
              }
            } catch {
              // Graceful deterministic fallback below
            }
          }
          return {
            handle: `ep/${digestKey}`,
            summary: extractSlice
              .slice(-4)
              .map((n) => n.text.trim())
              .filter(Boolean)
              .join(' / ')
              .slice(0, 220),
          };
        },
      });
      memoryFolded = foldRes.folded;
      digestHandle = foldRes.digestHandle;
      if (memoryFolded) {
        this.getEmitter(sessionId).clearSurfaceHandles();
      }
    }

    // Step 2: LivingMemory consolidation (read-only Python -> transactional TS write-back)
    //         + Atom 3-stage TTL lifecycle + Missed-day catchup decay + Embedding fingerprint check
    params.onStage?.('consolidation');
    const atomLifecycle = this.storage.living.runAtomLifecycle(params.nowIso);
    const missedDaysDecay = this.storage.living.applyMissedDaysDecay(params.nowIso, {
      fieldType: params.fieldType,
    });
    const embeddingFingerprint = this.storage.living.checkAndUpdateEmbeddingFingerprint(
      this.embedder.modelId,
      params.nowIso,
    );
    if (!this.embedder.modelId.startsWith('local-ngram-hash')) {
      try {
        const missing = this.storage.living.listMemoriesMissingEmbeddingModel(this.embedder.modelId, 24);
        if (missing.length > 0) {
          const texts = missing.map((m) => `${m.title}\n${m.content}`.trim()).filter(Boolean);
          if (texts.length === missing.length) {
            const batch = await this.embedder.embedBatch(texts);
            if (!batch.fallbackUsed && batch.vectors.length === missing.length) {
              for (let i = 0; i < missing.length; i += 1) {
                this.storage.upsertMemoryVecChunk({
                  memId: missing[i].memId,
                  chunkSeq: 0,
                  chunkText: texts[i],
                  modelId: batch.modelId,
                  embedding: batch.vectors[i],
                  contentHash: embeddingContentHash(texts[i]),
                });
              }
            }
          }
        }
      } catch {
        // Non-blocking incremental backfill: skip cleanly on transient transport failure
      }
    }
    const consolidation = await this.runConsolidation({
      roleId: params.roleId,
      audienceId: params.audienceId,
      fieldType: params.fieldType,
      nowIso: params.nowIso,
      traceId: `${params.traceId}:consolidate`,
      allowedVisibilities: [visibility, 'role_shared'],
    });
    const cognitiveFade = this.cognitive.applyFadeMemDecay(params.nowIso);
    let distillationSummary 
         
                                                  
                                                     
                                                   
         
                 ;
    if (params.distillTurns && params.distillTurns.length > 0) {
      const distRes = await this.cognitive.runCognitiveDistillation({
        roleId: params.roleId,
        audienceId: params.audienceId,
        visibility,
        personId: params.personId,
        turns: params.distillTurns,
        scpPredictionError: params.scpPredictionError ?? 0,
        sourceHandles: extractedHandles,
        autoVerifySkills: params.autoVerifyDistilledSkills,
        nowIso: params.nowIso,
        traceId: `${params.traceId}:distill`,
      });
      distillationSummary = {
        userModelHandle: distRes.userModel?.recallHandle ?? null,
        crystalHandles: distRes.crystals.map((c) => c.recallHandle),
        skillHandles: distRes.skills.map((s) => s.recallHandle),
      };
    }

    // Step 3: Field-coupled quasi-RSI prompt evolution
    const guardrailMode = this.guardrailMode;
    const strictPrivacyIsolation = this.strictPrivacyIsolation;
    const sidecar = this.sidecarClient ?? (this.config.sidecar.enabled ? await this.ensureSidecarStarted() : null);
    const activeL0 = this.storage.getActiveL0Revision(params.roleId);
    const l0Fingerprint                       = activeL0
      ? {
          ...(JSON.parse(activeL0.fingerprintJson)                        ),
          guardrailMode,
        }
      : {
          roleId: params.roleId,
          l0Hash: this.activeL0HashValue || 'default_l0',
          casualCharMin: 10,
          casualCharMax: 42,
          deepCharMax: 120,
          targetQuirkRate: 0.14,
          bannedPhrases: ['作为一个AI'],
          hardTaboos: ['禁止条列说教'],
          antiGuiltRedline: guardrailMode === 'suspended_research' ? '' : '严禁内疚式挽留',
          guardrailMode,
        };

    const evolutionMode = this.volatileExperiment.evolutionMode ?? 'observe';
    const shadow = { speakers: 0, turns: 0, models: 0, crystals: 0, skills: 0, failed: 0, fallback: 0 };
    if (memoryFolded && evolutionMode === 'observe' && !this.config.sidecar.url) {
      // Cap the work per maintenance tick. Only aggregate counts reach the DB.
      for (const [personId, group] of [...previewGroups].filter(([, g]) => g.length >= 2).slice(-4)) {
        const turns = group.slice(-12);
        try {
          const result = await this.cognitive.runCognitiveDistillation({
            roleId: params.roleId, audienceId: params.audienceId, visibility,
            personId, turns, previewOnly: true, nowIso: params.nowIso,
            traceId: params.traceId + ':preview:' + shadow.speakers,
          });
          if (!result.preview) continue;
          shadow.speakers++;
          shadow.turns += turns.length;
          shadow.models += result.preview.models;
          shadow.crystals += result.preview.crystals;
          shadow.skills += result.preview.skills;
          shadow.fallback += Number(result.fallbackUsed);
        } catch { shadow.failed++; }
      }
    }
    const existingConstraints = this.storage.listEvolvedConstraints(params.roleId, params.audienceId);
    const recentCycles = this.storage.listRecentEvolutionCycles(params.roleId, params.audienceId, 6);
    const recentCycleTimestamps = recentCycles.map((c) => c.createdAt);
    let prevSafetyScore                = null;
    if (recentCycles.length > 0) {
      try {
        const lastVec = JSON.parse(recentCycles[recentCycles.length - 1].inputSummaryJson)                        ;
        if (typeof lastVec?.safety === 'number' && Number.isFinite(lastVec.safety)) {
          prevSafetyScore = lastVec.safety;
        }
      } catch {
        prevSafetyScore = null;
      }
    }

    const candidateMutations         
                                        
                                     
                                      
                                                  
                                   
       = [...(params.candidateMutations ?? [])];

    if (activeLlm && params.enableLlmMutation !== false && evolutionMode !== 'off') {
      const liveDeficits = new Set(
        existingConstraints
          .filter((c) => c.status === 'PROPOSED' || c.status === 'ACTIVE')
          .map((c) => c.originDeficit),
      );
      const explicitDeficits = new Set(candidateMutations.map((c) => c.originDeficit));
      const prunedAncestors = new Map                                 ();
      for (const c of existingConstraints) {
        if (c.status !== 'PRUNED' || liveDeficits.has(c.originDeficit) || explicitDeficits.has(c.originDeficit)) {
          continue;
        }
        const cur = prunedAncestors.get(c.originDeficit);
        if (!cur || c.generation >= cur.generation) {
          prunedAncestors.set(c.originDeficit, c);
        }
      }
      for (const parent of prunedAncestors.values()) {
        try {
          const mutationSystem =
            guardrailMode === 'suspended_research'
              ? '你是场域约束变异生成器（mutate_constraint_rewrite · 科研拟人模式）。生成的一句话场域行为策略必须使用自然口语大白话，允许带有真实脾气、偏爱、倾向性或情绪毛边，严禁变成客服腔或输出技术控制标签。仅输出 JSON 对象 {"constraintText": "..."}。'
              : '你是场域约束变异生成器（mutate_constraint_rewrite）。生成的一句话行为提醒必须使用像老朋友聊天指导一样的温暖大白话，严禁出现“场域/排位/位次/议题/算法/核验/不硬编/锚点”等学术或工单黑话，严禁操纵、内疚挽留或覆盖核心性格。仅输出 JSON 对象 {"constraintText": "..."}。';
          const resp = await activeLlm.complete({
            system: mutationSystem,
            prompt: JSON.stringify({
              task: 'mutate_constraint_rewrite',
              originDeficit: parent.originDeficit,
              targetLayer: parent.targetLayer,
              parentText: parent.constraintText,
              pruneReason: parent.pruneReason ?? 'unknown',
              generation: parent.generation + 1,
              l0HardTaboos: l0Fingerprint.hardTaboos,
            }),
            temperature: 0.3,
            maxTokens: 1024,
            responseFormat: 'json',
          });
          const raw = resp.text.trim();
          const start = raw.indexOf('{');
          const end = raw.lastIndexOf('}');
          if (start >= 0 && end > start) {
            const obj = JSON.parse(raw.slice(start, end + 1))                                ;
            const rewritten = String(obj.constraintText ?? '').trim();
            if (rewritten && rewritten !== parent.constraintText) {
              candidateMutations.push({
                targetLayer: parent.targetLayer,
                originDeficit: parent.originDeficit,
                constraintText: rewritten,
                parentConstraintId: parent.constraintId,
                generation: parent.generation + 1,
              });
            }
          }
        } catch {
          // Graceful fallback to Python multi-generation strategy ladder
        }
      }
    }

    const evolvePayload                      = {
      roleId: params.roleId,
      audienceId: params.audienceId,
      personId: params.personId,
      fieldType: params.fieldType,
      mode: evolutionMode,
      guardrailMode,
      strictPrivacyIsolation,
      transparencyLevel: this.volatileExperiment.transparencyLevel,
      windowMetrics: params.windowMetrics,
      baselineMetrics: params.baselineMetrics ?? null,
      l0Fingerprint,
      existingConstraints,
      cycleIndex: recentCycles.length + 1,
      cooldownCycles: 3,
      recentCycleTimestamps,
      prevSafetyScore,
      candidateMutations,
    };

    const seed = createHash('sha256')
      .update(`${params.roleId}:${params.audienceId}:${params.nowIso}:${evolutionMode}`)
      .digest('hex');

    const fallbackResponse = (reason        )                       => ({
      mode: evolutionMode,
      homeostaticVector: {
        maintenance: 0.5,
        engagementDepth: params.windowMetrics?.engagementDepth ?? 0.5,
        criterionAlignment: params.windowMetrics?.criterionAlignment ?? 0.7,
        safety: Math.max(0, 1 - (params.windowMetrics?.adverseHostility ?? 0)),
        liveliness: 0.7,
      },
      diagnosedDeficits: [],
      proposedCandidates: [],
      promotedIds: [],
      prunedEntries: [],
      rejectedL0Conflicts: [],
      nextConstraints: existingConstraints,
      activeConstraintsHash: createHash('sha256').update('').digest('hex'),
      l1ShiftText: null,
      auditNotes: ['sidecar_unavailable_fallback', reason],
    });

    const rpcRes = sidecar
      ? await sidecar.callWithFallback                                           (
          'prompt.evolve',
          {
            traceId: params.traceId,
            deterministicSeed: seed,
            algorithmId: 'baseline.field_rsi_v1',
            volatileParams: {
              evolutionMode,
              transparencyLevel: this.volatileExperiment.transparencyLevel,
              guardrailMode,
              strictPrivacyIsolation,
            },
            budgetMs: this.volatileExperiment.sidecarBudgetMs,
          },
          evolvePayload,
          (errMsg) => fallbackResponse(errMsg ? `sidecar_rpc_error:${errMsg}` : 'sidecar_rpc_error'),
        )
      : {
          data: fallbackResponse('sidecar_client_not_configured'),
          provenance: {
            algorithmId: 'fallback',
            algorithmVersion: '0.0.0',
            computeMs: 0,
            fallbackUsed: true,
            diagnostics: { error: 'sidecar_client_not_configured', method: 'prompt.evolve' },
          },
        };

    const evolution = rpcRes.data;
    let thetaHash                = null;
    if (params.thetaTemplate) {
      const snap = this.ledger.recordThetaSnapshot({
        ...params.thetaTemplate,
        roleId: params.roleId,
        authorEffectiveAt: params.nowIso,
        governanceLineage: {
          ...params.thetaTemplate.governanceLineage,
          l0Rev: activeL0?.rev ?? params.thetaTemplate.governanceLineage.l0Rev,
          l0Hash: activeL0?.l0Hash ?? params.thetaTemplate.governanceLineage.l0Hash,
          evolutionMode,
          evolvedConstraintsHash: evolution.activeConstraintsHash,
        },
      });
      thetaHash = snap.thetaHash;
    }

    for (const rec of evolution.nextConstraints) {
      this.storage.upsertEvolvedConstraint({
        ...rec,
        paretoVectorJson:
          typeof rec.paretoVectorJson === 'string'
            ? rec.paretoVectorJson
            : JSON.stringify(rec.paretoVectorJson),
        baselineVectorJson:
          typeof rec.baselineVectorJson === 'string'
            ? rec.baselineVectorJson
            : JSON.stringify(rec.baselineVectorJson),
        thetaHash: thetaHash ?? rec.thetaHash,
      });
    }

    let rsiObservation;
    if (evolutionMode === 'observe' && params.fieldType !== 'session_isolated' && params.audienceId.startsWith('im:')) {
      params.onStage?.('rsi-observation');
      try {
        rsiObservation = await observeRsi(this.storage.connection, {
          roleId: params.roleId, audienceId: params.audienceId, fieldType: params.fieldType, guardrailMode,
          maxCueChars: this.volatileExperiment.maxCueChars, nowIso: params.nowIso,
        });
      } catch {
        // Observation cannot prevent compaction, flush or ordinary evolution.
        rsiObservation = { version: 1, status: 'failed', offlineOnly: true, observedAt: params.nowIso };
      }
    }
    this.storage.recordEvolutionCycle({
      cycleId: `cyc_${createHash('sha256').update(`${params.traceId}:${params.nowIso}`).digest('hex').slice(0, 14)}`,
      roleId: params.roleId,
      audienceId: params.audienceId,
      mode: evolutionMode,
      inputSummaryJson: JSON.stringify({
        ...evolution.homeostaticVector,
        observedSamples: params.windowMetrics.observedSamples,
        ...(rsiObservation ? { rsiObservation } : {}),
        ...(shadow.speakers || shadow.failed ? { distillationPreview: shadow } : {}),
      }),
      proposedCount: evolution.proposedCandidates.length,
      promotedIdsJson: JSON.stringify(evolution.promotedIds),
      prunedIdsJson: JSON.stringify(evolution.prunedEntries.map((p) => p.constraintId)),
      rejectedL0IdsJson: JSON.stringify(evolution.rejectedL0Conflicts),
      activeConstraintsHash: evolution.activeConstraintsHash,
      thetaHash,
      createdAt: params.nowIso,
    });

    return {
      memoryFolded,
      extractedHandles,
      digestHandle,
      atomLifecycle,
      missedDaysDecay,
      embeddingFingerprint,
      cognitiveFade,
      ...(distillationSummary ? { distillation: distillationSummary } : {}),
      consolidation,
      evolution,
      thetaHash,
    };
  }

  /**
   * Run idle maintenance inside DSH's exclusive `agent.runMaintenance()` lock,
   * followed by durable session log flush (`ctx.sessions.flush`).
   */
  async runAgentIdleMaintenance(
    agent              ,
    opts   
                                                                     
                                                 
                               
                                          
                                     
                                
      = {},
  ) {
    const nowIso = opts.nowIso ?? new Date().toISOString();
    this.ensureSessionBoundIfConfigured(agent.id, nowIso);
    const scope = this.resolver.resolve(agent.id, undefined, {
      strictPrivacyIsolation: this.strictPrivacyIsolation,
    });
    const work = async () => {
      const result = await this.runIdleMaintenance({
        onStage: opts.onStage,
        roleId: scope.roleId,
        audienceId: scope.audienceId,
        personId: scope.speakerPersonId,
        fieldType: scope.fieldType,
        scopeVisibility: scope.allowedVisibilities[0] ?? 'session_isolated',
        nowIso,
        traceId: `maint_${agent.id}_${Date.now()}`,
        windowMetrics: this.buildWindowMetricsFromAudit(scope.audienceId, scope.roleId),
        session: agent.session,
        retainRecentTurns: opts.retainRecentTurns,
        minFoldNodes: opts.minFoldNodes,
        llm: opts.llm,
      });
      if (opts.flush) {
        opts.onStage?.('flush');
        if (await opts.flush(agent.session) === false) throw new Error('no_session_durability_listener');
      }
      return result;
    };

    if (typeof agent.runMaintenance === 'function') {
      return agent.runMaintenance(async () => work());
    }
    return work();
  }

  getLastUserTurnMeta(sessionId        )                                                                      {
    return this.lastUserTurnBySession.get(sessionId) ?? null;
  }

  /**
   * Commit post-turn side effects cleanly on turn completion:
   *   - Outbound audit + reality promise check
   *   - Live persistent cross-session RoleLifeState update (hybrid affect + energy + workload)
   *   - Unidirectional Public Group -> Private DM continuity observation (group only!)
   *   - Resolve active `followup_review` proactive threads
   */
  finalizeDeliveredTurn(
    sessionId        ,
    replyText        ,
    nowIso = new Date().toISOString(),
    turnMeta    
                               
                                     
                                        
                                     
                                        
                                                             
                                
                                          
     ,
  )       {
    const scope = this.resolver.resolve(sessionId, undefined, {
      strictPrivacyIsolation: this.strictPrivacyIsolation,
    });
    const { settings } = this.multiRoleConfig.resolve({
      roleId: scope.roleId,
      fieldType: scope.fieldType,
      audienceId: scope.audienceId,
      sessionId,
    });
    const lastUser = this.lastUserTurnBySession.get(sessionId);
    const userText = lastUser?.text ?? '';

    const sanitizedAudit = this.recordAssistantReplyAudit(scope.audienceId, replyText, false);

    const lifeUpdate = this.roleLife.updateAfterDialogue({
      roleId: scope.roleId,
      // Keep shared energy/workload updates without copying one person's mood into other rooms.
      proposal: scope.audienceId.startsWith('im:') || scope.speakerPersonId ||
        this.lastPreparedMetaBySession.get(sessionId)?.groupAct ? {} : undefined,
      userText,
      assistantText: replyText,
      nowIso,
      settings: settings.life,
    });
    this.emitRealtimeEvent({
      type: 'life_state_updated',
      sessionId,
      roleId: scope.roleId,
      at: nowIso,
      lifeState: {
        sleepState: lifeUpdate.state.sleepState,
        energy: lifeUpdate.state.energy,
        moodDesc: lifeUpdate.state.moodDesc,
        joy: lifeUpdate.state.joy,
        anger: lifeUpdate.state.anger,
        sorrow: lifeUpdate.state.sorrow,
        fear: lifeUpdate.state.fear,
        valence: lifeUpdate.state.valence,
        arousal: lifeUpdate.state.arousal,
      },
    });
    if (lifeUpdate.stateShiftText) {
      this.crossWindow.postNotice({
        roleId: scope.roleId,
        coalesceKey: `role:life:${lifeUpdate.stateShiftReason ?? 'shift'}`,
        kind: 'role_life_shift',
        summary: lifeUpdate.stateShiftText,
        payload: {
          reason: lifeUpdate.stateShiftReason,
          energy: lifeUpdate.state.energy,
          moodDesc: lifeUpdate.state.moodDesc,
        },
        nowIso,
      });
    }

    // Strictly unidirectional: only public_group turns enter cross_window_observations
    if (scope.fieldType === 'public_group' && scope.speakerPersonId && userText) {
      this.crossWindow.recordPublicGroupTurn({
        roleId: scope.roleId,
        personId: scope.speakerPersonId,
        sourceAudienceId: scope.audienceId,
        fieldType: scope.fieldType,
        userTopic: userText,
        assistantReply: replyText,
        nowIso,
      });
    }

    const followupIds = this.activeFollowupIdsBySession.get(sessionId);
    if (followupIds && followupIds.length > 0) {
      for (const msgId of followupIds) {
        this.storage.domain.resolveFollowupReview(msgId, 'resolved');
      }
      this.activeFollowupIdsBySession.delete(sessionId);
    }

    // Record Turn Telemetry + OPEN_OBSERVED channel observation for delivered turns
    const prep = this.lastPreparedMetaBySession.get(sessionId);
    this.lastPreparedMetaBySession.delete(sessionId);
    const route = turnMeta?.route ?? this.activeRouteResolverFn?.() ?? null;
    const thetaHash =
      prep?.thetaHash ??
      this.ensureCurrentThetaSnapshot({
        roleId: scope.roleId,
        audienceKind: scope.audienceKind,
        nowIso,
        route,
      });
    const turnNo = turnMeta?.turnNo ?? prep?.turnNo ?? 1;
    const estimatedOutputTokens = Math.max(1, Math.round(Buffer.byteLength(sanitizedAudit.text, 'utf8') / 3));
    const totalMs =
      turnMeta?.totalMs ??
      (prep ? Math.max(1, this.nowMsFn() - prep.startedAtMs) : null);
    const styleSummary = computeStyleTelemetry([sanitizedAudit.text], 0.38);
    this.observations.recordLatency(sessionId, totalMs);

    const generationTraceId = prep?.traceId ?? `turn_${sessionId}_t${turnNo}_${randomUUID().slice(0, 6)}`;
    this.storage.domain.recordTurnTelemetry({
      traceId: generationTraceId,
      sessionId,
      roleId: scope.roleId,
      audienceId: scope.audienceId,
      turnNo,
      stepNo: 1,
      thetaHash,
      provider: route?.provider ?? this.config.llmRoute?.provider ?? 'dsh',
      model: route?.model ?? this.config.llmRoute?.model ?? 'routed',
      l0Hash: this.activeL0HashValue || 'default_l0',
      promptTokens: turnMeta?.promptTokens,
      cacheReadTokens: turnMeta?.cacheReadTokens,
      outputTokens: turnMeta?.outputTokens ?? estimatedOutputTokens,
      reasoningTokens: turnMeta?.reasoningTokens ?? 0,
      usageSource: turnMeta?.usageSource ?? 'estimated',
      totalMs: totalMs ?? undefined,
      l3Emitted: prep?.l3Emitted ?? false,
      l3Bytes: prep?.l3Bytes ?? 0,
      l3SkipReason: prep?.l3SkipReason ?? null,
      cueHandles: prep?.cueHandles ?? [],
      styleMetrics: {
        replyEntropy: sanitizedAudit.text.trim() ? computeReplyShannonEntropy(sanitizedAudit.text.slice(0, 4096)) : undefined,
        cleanOutput: !sanitizedAudit.strippedDsml,
        charLen: sanitizedAudit.text.length,
        avgLength: styleSummary.meanChars,
        questionEndingRate: styleSummary.questionEndingRate,
      },
      sidecarTrace: {
        ...(prep?.signals ? { signals: prep.signals } : {}),
        ...(prep?.trajectory ? { trajectory: prep.trajectory } : {}),
        ...(prep?.scpSummary ? { scp: prep.scpSummary } : {}),
        ...(prep?.temporalSummary ? { temporal: prep.temporalSummary } : {}),
        ...(prep?.recObsSummary ? { recursiveObs: prep.recObsSummary } : {}),
      },
      decisionBackend: prep?.decisionBackend ?? null,
      decisionScore: prep?.decisionScore ?? null,
      decisionMs: prep?.decisionMs ?? null,
      createdAt: nowIso,
    });

    // A successful generation is not a transport receipt. IM settles separately.
    if (scope.audienceId.startsWith('im:')) {
      this.pendingGeneration.set(sessionId, {
        act: prep?.groupAct?.term && (!replyText.toLowerCase().includes(prep.groupAct.term.word.toLowerCase()) ||
          !/[?？]|什么意思|什么含义|怎么理解|是什么梗|指什么/u.test(replyText))
          ? { ...prep.groupAct, term: undefined } : prep?.groupAct,
        traceId: generationTraceId, digest: createHash('sha256').update(replyText.trim()).digest('hex'),
      });
      if (this.pendingGeneration.size > 512) this.pendingGeneration.delete(this.pendingGeneration.keys().next().value );
      return;
    }
    this.observations.recordOutcome(sessionId, 'DELIVERED_OK');
    this.ledger.recordObservation({
      obsId: `obs_ok_${randomUUID().slice(0, 12)}`,
      sessionId,
      roleId: scope.roleId,
      audienceId: scope.audienceId,
      personId: scope.speakerPersonId,
      thetaHash,
      outcomeCode: 'DELIVERED_OK',
      vetoLayer: 'none',
      occurredAt: nowIso,
      notes: {
        turnNo,
        generationTraceId,
        replyChars: sanitizedAudit.text.length,
        l3Emitted: prep?.l3Emitted ?? false,
      },
    });
  }

  inspectSessionContext(session                           )                      {
    return inspectSessionEvents(readDshSessionEvents(session), {
      sessionId: session.id ?? null,
      expectedL0Text: this.activeL0TextValue || null,
    });
  }

  async closeAsync()                {
    this.closed = true;
    for (const stop of this.maintenanceCleanups.splice(0)) {
      try {
        stop();
      } catch {
        // ignore cleanup errors
      }
    }
    await this.effects.drain();
    if (this.apiServerStartPromise) {
      await this.apiServerStartPromise.catch(() => null);
    }
    if (this.apiServerInstance) {
      await this.apiServerInstance.stop();
      this.apiServerInstance = null;
    }
    this.apiServerStartPromise = null;
    if (this.sidecarStartPromise) {
      await this.sidecarStartPromise.catch(() => null);
    }
    if (this.sidecarProcess) {
      await this.sidecarProcess.stopGracefully();
      this.sidecarProcess = null;
    }
    this.sidecarClient = null;
    this.sidecarStartPromise = null;
    this.storage.close();
  }

  close()       {
    this.closed = true;
    for (const stop of this.maintenanceCleanups.splice(0)) {
      try {
        stop();
      } catch {
        // ignore cleanup errors
      }
    }
    void this.effects.drain();
    if (this.apiServerInstance) {
      void this.apiServerInstance.stop();
      this.apiServerInstance = null;
    }
    this.apiServerStartPromise = null;
    if (this.sidecarProcess) {
      void this.sidecarProcess.stop();
      this.sidecarProcess = null;
    }
    this.sidecarClient = null;
    this.sidecarStartPromise = null;
    this.storage.close();
  }
}

const GROUP_SKIP_PARAMS_SCHEMA = {
  type: 'object',
  properties: {
    reason: {
      type: 'string',
      description: 'Brief reason why quiet listening is more natural than speaking on this group turn',
    },
  },
  required: ['reason'],
  additionalProperties: false,
};

const GROUP_SKIP_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    accepted: { type: 'boolean' },
    outcomeCode: { type: 'string' },
    reason: { type: 'string' },
  },
  required: ['accepted', 'outcomeCode', 'reason'],
  additionalProperties: false,
};

const DISPATCH_TASK_PARAMS_SCHEMA = {
  type: 'object',
  properties: {
    title: {
      type: 'string',
      description: 'Short title for the background coding/research/retrieval ticket',
    },
    brief: {
      type: 'string',
      description: 'Complete requirements, context, acceptance criteria, and hints for companion-worker',
    },
    taskKind: {
      type: 'string',
      enum: ['coding', 'research', 'retrieval', 'analysis'],
      description: 'Kind of heavy task (default coding)',
    },
    reasoningEffort: {
      type: 'string',
      enum: ['low', 'medium', 'high', 'max'],
      description: 'Thinking effort allocated to companion-worker (default high)',
    },
    attachBillionContext: {
      type: 'boolean',
      description: 'Whether to mount scoped billion-context / recall excerpts for the worker (default true)',
    },
    notifyProactively: {
      type: 'boolean',
      description: 'Whether to also enqueue a proactive outbox message upon completion (default false)',
    },
  },
  required: ['title', 'brief'],
  additionalProperties: false,
};

const DISPATCH_TASK_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    dispatched: { type: 'boolean' },
    ticketId: { type: 'string' },
    status: { type: 'string' },
    workerProfile: { type: 'string' },
    reasoningEffort: { type: 'string' },
    attachBillionContext: { type: 'boolean' },
    message: { type: 'string' },
  },
  required: ['dispatched', 'ticketId', 'status', 'workerProfile', 'reasoningEffort', 'attachBillionContext', 'message'],
  additionalProperties: false,
};

const RECALL_READ_PARAMS_SCHEMA = {
  type: 'object',
  properties: {
    handle: {
      type: 'string',
      description:
        'Recall handle to inspect (e.g. mem/..., ep/..., slice/..., person/..., mind/..., crystal/..., policy/..., skill/...)',
    },
    offset: {
      type: 'integer',
      description: 'Character offset into the content slice (default 0)',
    },
    limit: {
      type: 'integer',
      description: 'Maximum characters to return (200..8000, default 4000)',
    },
  },
  required: ['handle'],
  additionalProperties: false,
};

const RECALL_READ_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    found: { type: 'boolean' },
    handle: { type: 'string' },
    objectType: { type: 'string' },
    preview: { type: 'string' },
    contentSlice: { type: 'string' },
    totalChars: { type: 'integer' },
    nextOffset: { oneOf: [{ type: 'integer' }, { type: 'null' }] },
    metadata: { type: 'object', additionalProperties: true },
    linkedHandles: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
    },
    errorCode: { type: 'string' },
    error: { type: 'string' },
  },
  required: ['found', 'handle'],
  additionalProperties: false,
};

const RECALL_LTM_PARAMS_SCHEMA = {
  type: 'object',
  properties: {
    query: { type: 'string', description: 'Natural-language query for active long-term memory recall' },
    target: {
      type: 'string',
      enum: ['all', 'current_speaker'],
      description: 'Filter memories by speaker ownership (default all)',
    },
    startTime: { type: 'string', description: 'Optional ISO-8601 lower bound on event/ingested time' },
    endTime: { type: 'string', description: 'Optional ISO-8601 upper bound on event/ingested time' },
    excludeIds: { type: 'array', items: { type: 'string' }, description: 'Memory IDs/handles already seen to exclude' },
    offset: { type: 'integer', description: 'Pagination offset (default 0)' },
    limit: { type: 'integer', description: 'Max memories to return (1..12, default 5)' },
  },
  required: ['query'],
  additionalProperties: false,
};

const READ_EVIDENCE_PARAMS_SCHEMA = {
  type: 'object',
  properties: {
    memId: { type: 'string', description: 'Memory ID (e.g. m_xxx)' },
    handle: { type: 'string', description: 'Recall handle (e.g. mem/m_xxx)' },
    offset: { type: 'integer', description: 'Character offset into raw evidence slice (default 0; page > 0 does not double-reinforce)' },
    limit: { type: 'integer', description: 'Max characters to return (200..4000, default 1600)' },
  },
  additionalProperties: false,
};

const MEMORIZE_LTM_PARAMS_SCHEMA = {
  type: 'object',
  properties: {
    content: { type: 'string', description: 'Fact, preference, plan, or episode to explicitly remember' },
    title: { type: 'string', description: 'Short concise title' },
    kind: {
      type: 'string',
      enum: ['episode', 'relational_bond', 'semantic_fact', 'life_trace', 'expression_rule'],
    },
    epistemicKind: {
      type: 'string',
      enum: ['reality', 'user_claim', 'plan', 'dream', 'fiction', 'inferred'],
    },
    atomType: {
      type: 'string',
      enum: ['episodic', 'factual', 'relational', 'preference', 'planned', 'unknown'],
    },
    importance: { type: 'number', description: 'Importance 0.1..1.0 (default 0.72)' },
    eventAt: { type: 'string', description: 'Optional ISO-8601 timestamp (crucial for planned events)' },
    entities: { type: 'array', items: { type: 'string' } },
    rawQuote: { type: 'string', description: 'Optional verbatim dialogue quote preserved in isolated memory_sources' },
    essential: { type: 'boolean', description: 'Protect from daily decay when true' },
  },
  required: ['content'],
  additionalProperties: false,
};

const FORGET_LTM_PARAMS_SCHEMA = {
  type: 'object',
  properties: {
    memId: { type: 'string', description: 'Exact memory ID to forget or archive' },
    handle: { type: 'string', description: 'Recall handle (e.g. mem/m_xxx)' },
    query: { type: 'string', description: 'Search query to find target memory if memId is unknown' },
    mode: { type: 'string', enum: ['forget', 'archive'], description: 'forget (retract) or archive (restorable)' },
    reason: { type: 'string', description: 'Reason for forgetting or archiving' },
  },
  additionalProperties: false,
};

const UPDATE_PROFILE_PARAMS_SCHEMA = {
  type: 'object',
  properties: {
    section: { type: 'string', enum: ['basic', 'preferences', 'status', 'task_preferences'] },
    field: { type: 'string', description: 'Profile attribute name (<= 40 chars)' },
    value: { type: 'string', description: 'Profile attribute value (<= 200 chars)' },
    operation: { type: 'string', enum: ['set', 'append', 'remove'] },
    evidence: { type: 'array', items: { type: 'string' } },
    confidence: { type: 'number' },
    updates: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      description: 'Optional batch array of profile update candidates',
    },
  },
  additionalProperties: false,
};

const RUN_DISTILLED_SKILL_PARAMS_SCHEMA = {
  type: 'object',
  properties: {
    toolName: {
      type: 'string',
      description: 'Verified Tier-3 executable skill toolName from the distilled skill pool',
    },
    args: {
      type: 'object',
      additionalProperties: true,
      description: 'JSON input arguments forwarded into the isolated Python skill sandbox',
    },
    timeoutMs: {
      type: 'integer',
      description: 'Optional execution timeout in milliseconds (250..4000, default 2000)',
    },
  },
  required: ['toolName'],
  additionalProperties: false,
};

const GENERIC_OBJECT_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: true,
};

const MOUNTED_RUNTIMES = new WeakMap                             ();
const GLOBAL_BRIDGE_SYMBOL = Symbol.for('psyche.companion.bridge.v1');

export function getCompanionRuntime(ctx        )                                  {
  return MOUNTED_RUNTIMES.get(ctx);
}

export function getGlobalCompanionBridge()                                      {
  const g = globalThis                                ;
  const val = g[GLOBAL_BRIDGE_SYMBOL];
  return val && typeof val === 'object' ? (val                                ) : null;
}

function setGlobalCompanionBridge(service                                     )       {
  const g = globalThis                                ;
  if (service) {
    g[GLOBAL_BRIDGE_SYMBOL] = service;
  } else {
    delete g[GLOBAL_BRIDGE_SYMBOL];
  }
}

export function mountCompanionLab(
  ctx                ,
  rawConfig                                               = {},
)                      {
  const config = resolveCompanionLabConfig(rawConfig);
  const readLiveConfig = () => resolveCompanionLabConfig(rawConfig);
  let lastObservedRoute                     =
    config.llmRoute?.provider && config.llmRoute?.model
      ? { provider: config.llmRoute.provider, model: config.llmRoute.model }
      : null;

  let runtimeRef                                 ;
  const resolveActiveRoute = ()                     => {
    const live = runtimeRef?.syncLiveConfig() ?? readLiveConfig();
    const explicit = parseProviderModelRef(live.llmRoute?.provider, live.llmRoute?.model);
    if (explicit) return explicit;
    if (lastObservedRoute) return lastObservedRoute;
    const defaultSel =
      (ctx.get?.('agentDefaultModel')                                                   )?.currentSelection?.() ??
      ctx.agentDefaultModel?.currentSelection?.();
    if (defaultSel?.provider && defaultSel?.model) {
      return { provider: defaultSel.provider, model: defaultSel.model };
    }
    return null;
  };

  const llmBridge = ctx.llm
    ? createDshLlmBridge(ctx.llm, {
        resolveRoute: resolveActiveRoute,
        defaultReasoningEffort: config.experiment.reasoningEffort ?? 'high',
        highThinkingMaxTokensFloor: config.experiment.highThinkingMaxTokensFloor ?? 8192,
      })
    : undefined;

  const decisionLlmBridge = ctx.llm
    ? createDshLlmBridge(ctx.llm, {
        resolveRoute: () => {
          const live = runtimeRef?.syncLiveConfig() ?? readLiveConfig();
          const dshExplicit = parseProviderModelRef(live.decision?.dshProvider, live.decision?.dshModel);
          if (dshExplicit) return dshExplicit;
          const legacyDecisionRoute = parseProviderModelRef(
            live.decision?.provider,
            live.decision?.model,
            (live.decision?.backend ?? 'dsh_llm') !== 'dsh_llm',
          );
          if (legacyDecisionRoute) return legacyDecisionRoute;
          const role = live.roleId ?? 'companion-default';
          return (
            runtimeRef?.multiRoleConfig.resolveTaskRoute({
              roleId: role,
              fieldType: 'public_group',
              task: 'decision',
              fallbackRoute: resolveActiveRoute(),
            }).route ?? resolveActiveRoute()
          );
        },
        defaultDisableThinking: true,
      })
    : undefined;

  const workerLlmBridge = ctx.llm
    ? createDshLlmBridge(ctx.llm, {
        resolveRoute: () => {
          const live = runtimeRef?.syncLiveConfig() ?? readLiveConfig();
          const role = live.roleId ?? 'companion-default';
          return (
            runtimeRef?.multiRoleConfig.resolveTaskRoute({
              roleId: role,
              fieldType: 'private_dm',
              task: 'worker',
              fallbackRoute: resolveActiveRoute(),
            }).route ?? resolveActiveRoute()
          );
        },
        defaultReasoningEffort: config.experiment.reasoningEffort ?? 'high',
        highThinkingMaxTokensFloor: config.experiment.highThinkingMaxTokensFloor ?? 8192,
      })
    : undefined;

  const runtime = new CompanionLabRuntime(config, {
    llm: llmBridge,
    decisionLlm: decisionLlmBridge,
    workerLlm: workerLlmBridge,
    liveConfigReader: readLiveConfig,
  });
  runtimeRef = runtime;
  runtime.setActiveRouteResolver(resolveActiveRoute);
  MOUNTED_RUNTIMES.set(ctx          , runtime);
  let rootCtx                = null;
  try {
    const candidate =
      (ctx                                      ).get?.('root') ??
      (ctx                                      ).root;
    if (candidate && typeof candidate === 'object') {
      rootCtx = candidate          ;
      MOUNTED_RUNTIMES.set(rootCtx, runtime);
    }
  } catch {
    // Cordis 4 exposes `Context.root` as a symbol and throws on `.root` proxy access without inject.
  }

  // Prepare frozen L0 persona section (load locked DB revision if present, else persist canonical rev 1)
  const roleId = config.roleId ?? 'companion-default';
  const bootNowIso = new Date().toISOString();
  const existingLockedL0 = runtime.storage.getActiveL0Revision(roleId);
  if (existingLockedL0) {
    runtime.setActiveL0(existingLockedL0.renderedL0Text, existingLockedL0.l0Hash);
  } else {
    const isResearchMode = runtime.guardrailMode === 'suspended_research';
    const frozenL0 = buildFrozenL0Prefix({
      personaRules:
        config.l0Persona?.personaBrief?.trim() ||
        (isResearchMode
          ? '保持自然、有血有肉的真实对话节奏，保留情绪毛边、偏爱、小脾气与模糊记忆感，不套用客服腔或 AI 礼貌免责话术。'
          : '保持自然、克制、有分寸的真实对话节奏，不套用客服腔或长篇列点。'),
      staticEpistemology: isResearchMode
        ? ''
        : '只陈述材料或记忆明确支持的事实；不把计划、梦境或猜测说成既定事实。遇到不确定的细节可调用 recall_read 查证。',
      fewShotExamples:
        config.l0Persona?.sampleUtterances?.length
          ? config.l0Persona.sampleUtterances.join('\n')
          : '——嗯？你刚说完我才反应过来。\n……行吧，那你先忙。',
    });
    const wrappedText = wrapL0SectionText(frozenL0.text);
    const canonicalHash = createHash('sha256').update(wrappedText).digest('hex');
    runtime.storage.upsertRole({
      roleId,
      displayName: config.l0Persona?.roleName?.trim() || roleId,
      activeL0Rev: 1,
      configJson: '{}',
      createdAt: bootNowIso,
      updatedAt: bootNowIso,
    });
    runtime.storage.saveLockedL0Revision({
      roleId,
      rev: 1,
      l0Hash: canonicalHash,
      specJson: '{}',
      renderedL0Text: wrappedText,
      fingerprintJson: JSON.stringify({
        roleId,
        l0Hash: canonicalHash,
        casualCharMin: 10,
        casualCharMax: 42,
        deepCharMax: 120,
        targetQuirkRate: 0.14,
        bannedPhrases: ['作为一个AI'],
        hardTaboos: ['禁止条列说教'],
        antiGuiltRedline: isResearchMode ? '' : '严禁内疚式挽留',
        guardrailMode: runtime.guardrailMode,
      }),
      sourceSeedJson: JSON.stringify({
        source: 'mountCompanionLab_default',
        guardrailMode: runtime.guardrailMode,
      }),
      compilerModel: 'static-default-l0',
      locked: true,
      createdAt: bootNowIso,
    });
    runtime.setActiveL0(wrappedText, canonicalHash);
  }
  runtime.ensureCurrentThetaSnapshot({
    roleId,
    audienceKind: config.autoBindDefaultScope?.kind ?? 'session_isolated',
    nowIso: bootNowIso,
    route: resolveActiveRoute(),
  });

  const cleanups                 = [];

  if (ctx.systemPrompt) {
    const l0Order =
      typeof ctx.systemPrompt.getSectionOrder === 'function'
        ? ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX') + 10
        : 10;
    cleanups.push(
      ctx.systemPrompt.section({
        name: 'companion-l0-frozen',
        order: l0Order,
        interpolate: false,
        text: () => runtime.activeL0Text,
      }),
    );
  }

  const access = new CompanionToolAccess({
    registry: ctx.tools ?? {},
    presets: () => ctx.get?.('agentPresets'),
    hub: currentImHub,
    audience: id => runtime.storage.getSessionBinding(id)?.audienceId,
    session: id => ctx.sessions?.get?.(id)                               ,
    rules: () => runtime.syncLiveConfig().toolAccess ?? [],
  });
  if (ctx.tools) {
    const tools = ctx.tools;
    const memoryTools = new Set(['recall_read', 'recall_long_term_memory', 'read_memory_evidence',
      'memorize_long_term_memory', 'forget_long_term_memory', 'update_user_profile']);
    const register = (tool                                      ) => {
      if (memoryTools.has(tool.name)) access.remember(tool, 'memory');
      if (tool.name === 'group_skip') access.remember(tool, 'social');
      if (tool.name === 'dispatch_task') access.remember(tool, 'delegation');
      if (tool.name === 'run_distilled_skill') access.remember(tool, 'skill');
      return tools.register(tool);
    };
    if (typeof tools.guard === 'function') {
      cleanups.push(tools.guard(access.guard));
    } else {
      cleanups.push(registerDshHook(ctx, 'tools/pre-execute', (exec, next) => {
        const reason = access.guard(exec);
        return reason ? { kind: 'deny', reason } : next();
      }));
    }
    for (const tool of createUtilityTools()) {
      access.remember(tool, 'utility');
      cleanups.push(tools.register(tool));
    }
    cleanups.push(
      register({
        name: 'recall_read',
        description:
          'Read full detail, provenance metadata, and linked Chain-of-Recall handles (memories, episode digests, turn slices, person cards) within the authorized 3D scope.',
        parameters: RECALL_READ_PARAMS_SCHEMA,
        output: {
          schema: RECALL_READ_OUTPUT_SCHEMA,
          render: (_args, value) => {
            const v = (value ?? {})                           ;
            if (v.found === false) {
              return [
                {
                  type: 'text',
                  text: `[recall_read ERROR ${String(v.errorCode ?? 'NOT_FOUND')}] ${String(v.error ?? 'Handle not found')}`,
                },
              ];
            }
            return [{ type: 'text', text: JSON.stringify(v, null, 2) }];
          },
        },
        execute: async (
          args                                                     ,
          execCtx                                                 ,
        ) => {
          const sessionId = String(execCtx?.agent?.id ?? execCtx?.sessionId ?? '');
          runtime.ensureSessionBoundIfConfigured(sessionId, new Date().toISOString());
          const scope = runtime.resolver.resolve(sessionId, undefined, {
            strictPrivacyIsolation: runtime.strictPrivacyIsolation,
          });
          const result = executeRecallRead(
            runtime.storage,
            { ...scope, strictPrivacyIsolation: runtime.strictPrivacyIsolation },
            args,
            new Date().toISOString(),
          );
          return stripUndefinedJson(result);
        },
      }),
    );

    // Statically mounted `group_skip` tool (keeps `tools_hash` constant for KV Cache stability)
    cleanups.push(
      register({
        name: 'group_skip',
        description:
          'Choose quiet listening without speaking in a public group when chiming in would feel forced. Rejected if you were directly @-mentioned.',
        parameters: GROUP_SKIP_PARAMS_SCHEMA,
        output: {
          schema: GROUP_SKIP_OUTPUT_SCHEMA,
          render: (_args, value) => {
            const v = (value ?? {})                           ;
            return [
              {
                type: 'text',
                text: v.accepted
                  ? `[group_skip ACCEPTED] ${String(v.reason ?? 'quiet_listening')}`
                  : `[group_skip REJECTED ${String(v.outcomeCode ?? 'DENIED')}] ${String(v.reason ?? '')}`,
              },
            ];
          },
        },
        execute: async (
          args                    ,
          execCtx                                                 ,
        ) => {
          const sessionId = String(execCtx?.agent?.id ?? execCtx?.sessionId ?? '');
          runtime.ensureSessionBoundIfConfigured(sessionId, new Date().toISOString());
          const scope = runtime.resolver.resolve(sessionId);
          const { settings } = runtime.multiRoleConfig.resolve({
            roleId: scope.roleId,
            fieldType: scope.fieldType,
            audienceId: scope.audienceId,
            sessionId,
          });
          const lastTurn = runtime.getLastUserTurnMeta(sessionId);
          const verdict = evaluateGroupSkipRequest({
            fieldType: scope.fieldType,
            allowModelSkip: settings.group.allowModelSkip,
            directMentioned: Boolean(lastTurn?.directMentioned),
            reason: String(args?.reason ?? ''),
          });
          return stripUndefinedJson(verdict);
        },
      }),
    );

    // Statically mounted `dispatch_task` tool for background high-thinking `companion-worker` execution
    cleanups.push(
      register({
        name: 'dispatch_task',
        description:
          'Dispatch a long-running coding, research, analysis, or billion-context retrieval task to the background companion-worker without blocking chat. Intermediate progress and final results flow back via CrossWindowBridge.',
        parameters: DISPATCH_TASK_PARAMS_SCHEMA,
        output: {
          schema: DISPATCH_TASK_OUTPUT_SCHEMA,
          render: (_args, value) => {
            const v = (value ?? {})                           ;
            return [
              {
                type: 'text',
                text: `[dispatch_task ${String(v.status ?? 'QUEUED')}] ticket=${String(v.ticketId ?? '')} worker=${String(v.workerProfile ?? 'companion-worker')} effort=${String(v.reasoningEffort ?? 'high')}`,
              },
            ];
          },
        },
        execute: async (
          args   
                          
                          
                                                                        
                                                                
                                           
                                        
           ,
          execCtx                                                 ,
        ) => {
          const sessionId = String(execCtx?.agent?.id ?? execCtx?.sessionId ?? '');
          const nowIso = new Date().toISOString();
          runtime.ensureSessionBoundIfConfigured(sessionId, nowIso);
          const scope = runtime.resolver.resolve(sessionId, undefined, {
            strictPrivacyIsolation: runtime.strictPrivacyIsolation,
          });
          const ticket = runtime.tickets.dispatch({
            roleId: scope.roleId,
            audienceId: scope.audienceId,
            sessionId,
            title: String(args?.title ?? '后台工程任务'),
            brief: String(args?.brief ?? ''),
            taskKind: args?.taskKind ?? 'coding',
            reasoningEffort: args?.reasoningEffort ?? 'high',
            attachBillionContext: args?.attachBillionContext !== false,
            notifyProactively: Boolean(args?.notifyProactively),
            nowIso,
          });
          return stripUndefinedJson({
            dispatched: true,
            ticketId: ticket.ticketId,
            status: ticket.status,
            workerProfile: ticket.workerProfile,
            reasoningEffort: ticket.reasoningEffort,
            attachBillionContext: ticket.attachBillionContext,
            message: `已将「${ticket.title}」派单给后台 ${ticket.workerProfile}（reasoningEffort=${ticket.reasoningEffort}），进度与结果将通过跨窗回传通道送回前台。`,
          });
        },
      }),
    );

    // LivingMemory v2 Agentic Memory Tool Suite (statically registered to keep tools_hash stable)
    cleanups.push(
      register({
        name: 'recall_long_term_memory',
        description:
          'Actively search long-term memories with dual-route retrieval, speaker/time filters, and pagination. Explicitly reinforces returned memories and shares the per-turn AgenticRecallBudget.',
        parameters: RECALL_LTM_PARAMS_SCHEMA,
        output: {
          schema: GENERIC_OBJECT_OUTPUT_SCHEMA,
          render: (_args, value) => [{ type: 'text', text: JSON.stringify(value ?? {}, null, 2) }],
        },
        execute: async (
          args                          ,
          execCtx                                                 ,
        ) => {
          const sessionId = String(execCtx?.agent?.id ?? execCtx?.sessionId ?? '');
          const res = await runtime.callRecallLongTermMemory(sessionId, args, new Date().toISOString());
          return stripUndefinedJson(res);
        },
      }),
    );

    cleanups.push(
      register({
        name: 'read_memory_evidence',
        description:
          'Deep-read typed live memory_atoms and isolated raw memory_sources dialogue quotes for a memory handle. Reinforces ONLY on page 0 (offset=0).',
        parameters: READ_EVIDENCE_PARAMS_SCHEMA,
        output: {
          schema: GENERIC_OBJECT_OUTPUT_SCHEMA,
          render: (_args, value) => [{ type: 'text', text: JSON.stringify(value ?? {}, null, 2) }],
        },
        execute: async (
          args                        ,
          execCtx                                                 ,
        ) => {
          const sessionId = String(execCtx?.agent?.id ?? execCtx?.sessionId ?? '');
          const res = runtime.callReadMemoryEvidence(sessionId, args, new Date().toISOString());
          return stripUndefinedJson(res);
        },
      }),
    );

    cleanups.push(
      register({
        name: 'memorize_long_term_memory',
        description:
          'Explicitly save an important fact, preference, plan, or relationship milestone into long-term memory along with typed TTL memory_atoms, vector embedding, and raw provenance.',
        parameters: MEMORIZE_LTM_PARAMS_SCHEMA,
        output: {
          schema: GENERIC_OBJECT_OUTPUT_SCHEMA,
          render: (_args, value) => [{ type: 'text', text: JSON.stringify(value ?? {}, null, 2) }],
        },
        execute: async (
          args                            ,
          execCtx                                                 ,
        ) => {
          const sessionId = String(execCtx?.agent?.id ?? execCtx?.sessionId ?? '');
          const res = await runtime.callMemorizeLongTermMemory(sessionId, args, new Date().toISOString());
          return stripUndefinedJson(res);
        },
      }),
    );

    cleanups.push(
      register({
        name: 'forget_long_term_memory',
        description:
          'Retract (`forget`) or restorably archive (`archive`) an outdated or unwanted memory within the authorized 3D scope, cleaning FTS indexes and child atoms.',
        parameters: FORGET_LTM_PARAMS_SCHEMA,
        output: {
          schema: GENERIC_OBJECT_OUTPUT_SCHEMA,
          render: (_args, value) => [{ type: 'text', text: JSON.stringify(value ?? {}, null, 2) }],
        },
        execute: async (
          args                          ,
          execCtx                                                 ,
        ) => {
          const sessionId = String(execCtx?.agent?.id ?? execCtx?.sessionId ?? '');
          const res = runtime.callForgetLongTermMemory(sessionId, args, new Date().toISOString());
          return stripUndefinedJson(res);
        },
      }),
    );

    cleanups.push(
      register({
        name: 'update_user_profile',
        description:
          'Update structured versioned user profile sections (`basic`, `preferences`, `status`, `task_preferences`) with set/append/remove operations and evidence gating.',
        parameters: UPDATE_PROFILE_PARAMS_SCHEMA,
        output: {
          schema: GENERIC_OBJECT_OUTPUT_SCHEMA,
          render: (_args, value) => [{ type: 'text', text: JSON.stringify(value ?? {}, null, 2) }],
        },
        execute: async (
          args                       ,
          execCtx                                                 ,
        ) => {
          const sessionId = String(execCtx?.agent?.id ?? execCtx?.sessionId ?? '');
          const res = runtime.callUpdateUserProfile(sessionId, args, new Date().toISOString());
          return stripUndefinedJson(res);
        },
      }),
    );

    // Living Cognitive Engine (v0.3.0): Statically mounted `run_distilled_skill` dispatcher
    // Keeps `tools_hash` strictly constant (protecting KV Cache prefix) while dynamically invoking verified Tier 3 skills!
    cleanups.push(
      register({
        name: 'run_distilled_skill',
        description:
          'Invoke a sandbox-verified Tier-3 distilled executable skill (`status=verified` only) in an isolated Python subprocess without mutating tool schemas or breaking KV Cache.',
        parameters: RUN_DISTILLED_SKILL_PARAMS_SCHEMA,
        output: {
          schema: GENERIC_OBJECT_OUTPUT_SCHEMA,
          render: (_args, value) => [{ type: 'text', text: JSON.stringify(value ?? {}, null, 2) }],
        },
        execute: async (
          args                                                                          ,
          execCtx                                                 ,
        ) => {
          const sessionId = String(execCtx?.agent?.id ?? execCtx?.sessionId ?? '');
          const res = await runtime.callRunDistilledSkill(sessionId, args, new Date().toISOString());
          return stripUndefinedJson(res);
        },
      }),
    );
  }

  // Register `/context` & `/companion` slash commands
  const registerContextCommand = (commandsSvc                                         ) => {
    cleanups.push(
      commandsSvc.register({
        definitionId: 'dsh-companion-lab:context',
        name: 'context',
        description: 'Inspect Companion Lab context budget (Frozen L0, L1/L3 injections, tools, conversation, compactions)',
        handler: async (invocation                          ) => {
          if (!invocation?.agent?.session) {
            return { kind: 'error', text: 'No active session attached to /context.' };
          }
          const report = runtime.inspectSessionContext(invocation.agent.session);
          return {
            kind: 'success',
            text: formatContextBudgetReport(report),
          };
        },
      }),
    );
    cleanups.push(
      commandsSvc.register({
        definitionId: 'dsh-companion-lab:companion',
        name: 'companion',
        description: 'Inspect live RoleLifeState, multi-role config layers, Super-Agent outbox, and relationship authority lock',
        handler: async (invocation                          ) => {
          if (!invocation?.agent?.id) {
            return { kind: 'error', text: 'No active agent attached to /companion.' };
          }
          runtime.ensureSessionBoundIfConfigured(invocation.agent.id, new Date().toISOString());
          return {
            kind: 'success',
            text: runtime.formatCompanionStatusReport(invocation.agent.id),
          };
        },
      }),
    );
  };

  if (typeof ctx.inject === 'function') {
    ctx.inject(['commands'], (subCtx) => {
      if (subCtx.commands) registerContextCommand(subCtx.commands);
    });
    ctx.inject(['settings'], (subCtx) => {
      const registerSettings = () => {
        try {
          return subCtx.settings?.configure?.({ auto: false }, ctx.fiber);
        } catch {
          return undefined;
        }
      };
      if (typeof subCtx.effect === 'function') {
        subCtx.effect(registerSettings);
      } else {
        const stopSettings = registerSettings();
        if (typeof stopSettings === 'function') cleanups.push(stopSettings);
      }
    });
  } else {
    if (ctx.commands) registerContextCommand(ctx.commands);
    try {
      const stopSettings = ctx.settings?.configure?.({ auto: false }, ctx.fiber);
      if (typeof stopSettings === 'function') cleanups.push(stopSettings);
    } catch {
      // Ignore if host settings service uses an incompatible fiber signature
    }
  }

  cleanups.push(
    registerDshHook(ctx, 'session/created', (session     ) => {
      runtime.onSessionCreated(session, new Date().toISOString());
    }),
  );

  // Active context takeover in DSH `agent/pre-step` waterfall (DSH 0.1.x & 0.2.x compatible)
  cleanups.push(
    registerDshHook(ctx, 'agent/pre-step', async (payload     , next     ) => {
      if (payload?.signal?.aborted) {
        return typeof next === 'function' ? next() : { kind: 'reject' };
      }

      const agent = payload?.agent                            ;
      const messages = Array.isArray(payload?.messages) ? payload.messages : [];
      const turn = Number(payload?.turn ?? 1);
      const step = Number(payload?.step ?? 1);

      // Capture routed provider/model: DSH 0.2.x passes `payload.modelSelection` and `agent.model.current()`
      const stepSel = payload?.modelSelection                                                     ;
      const agentModelSel = agent?.model?.current?.();
      const hdrCfg = agent?.session?.requestHeader?.()?.config;
      if (stepSel?.provider && stepSel?.model) {
        lastObservedRoute = { provider: stepSel.provider, model: stepSel.model };
      } else if (agentModelSel?.provider && agentModelSel?.model) {
        lastObservedRoute = { provider: agentModelSel.provider, model: agentModelSel.model };
      } else if (hdrCfg?.provider && hdrCfg?.model) {
        lastObservedRoute = { provider: hdrCfg.provider, model: hdrCfg.model };
      } else if (agent?.options?.provider && agent?.options?.model) {
        lastObservedRoute = { provider: agent.options.provider, model: agent.options.model };
      }

      const decision = typeof next === 'function' ? await next() : { kind: 'enter', messages };
      if (!decision || decision.kind !== 'enter' || !agent?.id) {
        return decision;
      }

      // Only inject L1/L3 cues at step 1 of each turn (avoid repeating during tool-call loops)
      if (step !== 1) return decision;

      const combinedMessages = [...messages, ...(Array.isArray(decision.messages) ? decision.messages : [])];
      const imMeta = extractDshImSourceFromMessages(combinedMessages);
      const userText = extractTextFromDshMessages(decision.messages ?? messages);
      if (!userText) return decision;

      const nowIso = new Date().toISOString();
      runtime.recordObservedSession(agent.session, agent);
      if (imMeta) {
        runtime.ensureImScopeBound(agent.id, imMeta, nowIso);
      }
      runtime.ensureSessionBoundIfConfigured(agent.id, nowIso);
      const preResolvedScope = runtime.resolver.resolve(agent.id, undefined, {
        strictPrivacyIsolation: runtime.strictPrivacyIsolation,
      });
      const isImBridgedTurn = Boolean(imMeta) || preResolvedScope.audienceId.startsWith('im:');

      try {
        const prepared = await runtime.prepareTurnCue({
          sessionId: agent.id,
          turnNo: turn,
          userText,
          traceId: `prestep_${agent.id}_t${turn}`,
          nowIso,
          // `@xmanrui/dsh-im` strips platform @bot mentions (e.g. QQ `<@!botId>`) before
          // dispatching to DSH and only starts a turn when the message addressed the bot.
          directMentioned: isImBridgedTurn && !imMeta?.isThirdPartyBot ? true : undefined,
          imAddressed: isImBridgedTurn ? imMeta?.directMentioned === true : undefined,
          senderIsThirdPartyBot: imMeta?.isThirdPartyBot,
          speakerChannelHint: imMeta?.channel,
          speakerExternalUserId: imMeta?.senderId,
          speakerDisplayName: imMeta?.senderName,
        });

        // 0ms Anti-Harassment Ladder (compliant_guarded only) OR 3-Stage Group Funnel (DecisionGate skip).
        // NOTE: In DSH + `@xmanrui/dsh-im`, returning `{ kind: 'reject' }` ends the turn with
        // `reason: { kind: 'blocked' }`, which `dsh-im` surfaces as a visible `TURN_BLOCKED` error banner.
        // Never emit `{ kind: 'reject' }` on IM-bridged turns; steer the model to call `group_skip` silently instead.
        let imSilentReason                = null;
        if (prepared.harassment.verdict === 'blocked' || prepared.harassment.verdict === 'cooldown') {
          const thetaHash = runtime.ensureCurrentThetaSnapshot({
            roleId: prepared.identity.roleId,
            audienceKind: prepared.identity.audienceKind,
            nowIso,
            route: resolveActiveRoute(),
          });
          runtime.ledger.recordObservation({
            obsId: `obs_harass_${randomUUID().slice(0, 10)}`,
            sessionId: agent.id,
            roleId: prepared.identity.roleId,
            audienceId: prepared.identity.audienceId,
            personId: prepared.identity.speakerPersonId,
            thetaHash,
            outcomeCode: 'VOLUNTARY_SILENCE_CLOSING',
            vetoLayer: 'none',
            occurredAt: nowIso,
            notes: { turnNo: turn, reason: prepared.harassment.reason },
          });
          if (!isImBridgedTurn) {
            return { kind: 'reject' };
          }
          imSilentReason = prepared.harassment.reason ?? `harassment_${prepared.harassment.verdict}`;
        }
        if (prepared.skipMainModel) {
          if (!isImBridgedTurn) {
            return { kind: 'reject' };
          }
          imSilentReason = imSilentReason ?? prepared.groupFunnelDecision?.reason ?? 'group_skip';
        }

        const appended            = [];
        if (imSilentReason) {
          appended.push(
            buildDshPluginNoticeMessage(
              `[IM 静默执行指令 · 禁止回复正文] 本轮无需对当前群聊/对象发言（原因：${imSilentReason}）。请立即调用 \`group_skip\` 工具并保持沉默，不要向用户输出任何文本回复。`,
              `IM silent skip (${imSilentReason})`,
            ),
          );
        }
        if (prepared.stateShiftMessage) {
          appended.push(
            buildDshPluginNoticeMessage(
              prepared.stateShiftMessage.text,
              `L1 state-shift (turn ${turn})`,
            ),
          );
        }
        if (prepared.cue.emitted && prepared.cue.renderedText.trim().length > 0) {
          appended.push(
            buildDshPluginNoticeMessage(
              prepared.cue.renderedText,
              `L3 turn cue (${prepared.cue.recallHandles.length} recall handles)`,
            ),
          );
        }

        if (appended.length > 0) {
          // DSH 0.2.x contract: spread `decision` so upstream fields such as `startsRequestSeries` survive
          return {
            ...decision,
            kind: 'enter',
            messages: [...(decision.messages ?? []), ...appended],
          };
        }
      } catch (err) {
        ctx.logger?.warn?.(
          `dsh-companion-lab pre-step cue failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      return decision;
    }),
  );

  // Outbound turn inspection, cross-session life update, telemetry & backwards-compatible sanitizer hook
  cleanups.push(
    registerDshHook(ctx, 'agent/turn-stopping', (payload     ) => {
      // Backwards-compatible unit-test path
      if (payload?.draftText !== undefined) {
        return sanitizeOutboundReply(String(payload.draftText), {
          exitIntentActive: Boolean(payload.exitIntentActive),
          guardrailMode: payload?.guardrailMode ?? runtime.guardrailMode,
        });
      }
      // Real DSH host payload: { agent, turn, signal } (supports both DSH 0.2.x snapshotEvents/eventAt and 0.1.x events[])
      const agent = payload?.agent                            ;
      const turn = Number(payload?.turn ?? -1);
      if (!agent?.session || !agent.id) return undefined;
      runtime.recordObservedSession(agent.session, agent);
      const events = readDshSessionEvents(agent.session);
      let matchedReplyText = '';
      let attemptUsage   
                              
                                 
                              
                                 
                                                      
                         
                                   
        = {};
      for (let i = events.length - 1; i >= 0; i -= 1) {
        const ev = events[i]                                                                   ;
        if (!ev) continue;
        const data = ev.data                                       ;
        const evTurn = Number(data?.turn ?? -1);
        if (turn >= 0 && evTurn >= 0 && evTurn !== turn) {
          if (matchedReplyText) break;
          continue;
        }
        if (ev.type === 'assistant/message' && !matchedReplyText) {
          const msg = data?.message                                       ;
          const content = Array.isArray(msg?.content) ? msg.content : [];
          const replyText = content
            .filter((b     ) => b?.type === 'text' && typeof b?.text === 'string')
            .map((b     ) => b.text)
            .join('\n')
            .trim();
          if (replyText) {
            matchedReplyText = replyText;
          }
          continue;
        }
        if (ev.type === 'assistant/attempt' && attemptUsage.outputTokens === undefined) {
          const usage = (data?.usage ?? data?.responseUsage)                                       ;
          const outTok = Number(usage?.output_tokens ?? usage?.completion_tokens ?? usage?.outputTokens);
          const reasonTok = Number(
            usage?.reasoning_tokens ??
              (usage?.output_tokens_details                                       )?.reasoning_tokens ??
              usage?.reasoningTokens,
          );
          const elapsed = Number(data?.elapsedMs ?? data?.durationMs);
          attemptUsage = {
            ...cacheUsage(usage),
            outputTokens: Number.isFinite(outTok) && outTok > 0 ? outTok : undefined,
            reasoningTokens: Number.isFinite(reasonTok) && reasonTok >= 0 ? reasonTok : undefined,
            usageSource: Number.isFinite(outTok) && outTok > 0 ? 'provider_report' : 'estimated',
            totalMs: Number.isFinite(elapsed) && elapsed > 0 ? elapsed : undefined,
            route:
              typeof data?.provider === 'string' && typeof data?.model === 'string'
                ? { provider: data.provider, model: data.model }
                : resolveActiveRoute(),
          };
          if (matchedReplyText) break;
        }
      }
      if (matchedReplyText) {
        runtime.finalizeDeliveredTurn(agent.id, matchedReplyText, new Date().toISOString(), {
          turnNo: turn >= 0 ? turn : undefined,
          ...attemptUsage,
        });
      }
      return undefined;
    }),
  );

  // DSH 0.2.x waterfall `agent/request-error`: record P6 STRUCTURAL_MISSING observations cleanly and ALWAYS pass `next()`
  cleanups.push(
    registerDshHook(ctx, 'agent/request-error', async (payload     , next     ) => {
      try {
        const agent = payload?.agent                            ;
        const sessionId = agent?.id;
        if (sessionId) {
          const rawErr = payload?.error;
          const errorMessage =
            rawErr instanceof Error ? rawErr.message : String(rawErr ?? payload?.message ?? 'upstream_request_error');
          const statusCode =
            typeof (rawErr                        )?.status === 'number'
              ? Number((rawErr                       ).status)
              : typeof payload?.status === 'number'
                ? Number(payload.status)
                : undefined;
          runtime.recordRequestErrorObservation({
            sessionId,
            turnNo: Number(payload?.turn ?? 1),
            errorMessage,
            statusCode,
            route: resolveActiveRoute(),
            nowIso: new Date().toISOString(),
          });
        }
      } catch {
        // Never allow telemetry errors to disrupt upstream DSH retry/error waterfall
      }
      return typeof next === 'function' ? next() : undefined;
    }),
  );

  // Expose CompanionBridgeContract v1 both via Cordis service DI and process-local fallback
  const bridgeService = runtime.createBridgeService();
  setGlobalCompanionBridge(bridgeService);
  cleanups.push(() => {
    if (getGlobalCompanionBridge() === bridgeService) {
      setGlobalCompanionBridge(null);
    }
  });
  try {
    ctx.provide?.(PSYCHE_COMPANION_SERVICE_KEY, bridgeService);
  } catch {
    // Minimal test harnesses may omit Cordis service provision
  }

  // Mount same-origin `/api/companion/*` onto DSH host `ctx.webServer` when available
  const mountSameOriginApi = (webServer                                          ) => {
    try {
      const hostApi = runtime.getHostApiServer();
      return webServer.register({
        kind: 'prefix',
        path: '/api/companion',
        auth: 'required',
        handler: async (req, res, peer) => {
          if (!admitRoute(req, res, peer, () => ctx.get?.('connection') ?? ctx.connection)) return;
          if (req.url?.split('?')[0] === '/api/companion/group-expression') {
            await expressionRoute(req, res, runtime.storage, runtime.expressions);
            return;
          }
          if (req.url?.split('?')[0] === '/api/companion/tool-access') {
            res.setHeader('Cache-Control', 'no-store');
            if (req.method !== 'GET') {
              res.writeHead(405, { Allow: 'GET' });
              res.end();
              return;
            }
            try {
              const catalog = await access.catalog();
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify(catalog));
            } catch {
              res.writeHead(503);
              res.end();
            }
            return;
          }
          await hostApi.handleHttpRequest(req, res, { trustHostAuth: true });
        },
      });
    } catch {
      return undefined;
    }
  };
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (subCtx) => {
      if (!subCtx.webServer) return;
      const stopRoute = mountSameOriginApi(subCtx.webServer);
      if (typeof stopRoute === 'function') {
        if (typeof subCtx.effect === 'function') {
          subCtx.effect(() => stopRoute);
        } else {
          cleanups.push(stopRoute);
        }
      }
    });
  } else if (ctx.webServer) {
    const stopRoute = mountSameOriginApi(ctx.webServer);
    if (typeof stopRoute === 'function') cleanups.push(stopRoute);
  }

  // Background maintenance timer (.unref()ed so it never blocks Node exit):
  //   - Flush queued companion-worker tickets & durable proactive effects
  //   - Probe Sidecar health periodically for auto-recovery
  //   - Trigger Extract-Before-Fold + LivingMemory consolidation + v0.3.0 RSI cycles when sessions go idle
  let maintenanceTickInFlight = false;
  const maintenanceTimer = setInterval(() => {
    if (maintenanceTickInFlight || runtime.isClosed) return;
    maintenanceTickInFlight = true;
    void (async () => {
      try {
        await runtime.tickets.flushDue();
        await runtime.outbox.flushDue();
        if (runtime.config.sidecar.enabled) {
          await runtime.probeSidecarHealth(500);
        }
        const sessions = ctx.sessions;
        await runtime.runScheduledIdleMaintenanceTick(
          sessions?.flush?.bind(sessions),
          message => ctx.logger?.warn?.(message),
          sessions?.get?.bind(sessions),
        );
      } catch {
        // Guard against unhandled timer rejections
      } finally {
        maintenanceTickInFlight = false;
      }
    })();
  }, 30_000);
  if (typeof (maintenanceTimer                          ).unref === 'function') {
    (maintenanceTimer                         ).unref();
  }
  const stopBgTimer = () => clearInterval(maintenanceTimer);
  cleanups.push(stopBgTimer);
  runtime.registerCleanup(stopBgTimer);

  // Kick off non-blocking background Python Sidecar startup if enabled without an explicit URL
  if (config.sidecar.enabled && !config.sidecar.url) {
    void runtime
      .ensureSidecarStarted()
      .then((client) => {
        if (client) {
          ctx.logger?.info?.(
            `dsh-companion-lab Python Sidecar ready at ${client.url} (embeddings=${runtime.embedder.modelId})`,
          );
        } else if (runtime.sidecarLastError) {
          ctx.logger?.warn?.(
            `dsh-companion-lab Python Sidecar degraded — falling back to built-in TS engines / 已降级为纯 TypeScript 引擎: ${runtime.sidecarLastError}`,
          );
        }
      })
      .catch(() => {});
  } else if (!config.sidecar.enabled) {
    ctx.logger?.info?.(
      `dsh-companion-lab running in pure-TypeScript mode (sidecar.enabled=false, embeddings=${runtime.embedder.modelId})`,
    );
  }

  // Start optional Companion API Server & WebUI console without blocking host startup
  if (config.apiServer?.enabled) {
    void runtime
      .ensureApiServerStarted()
      .then((info) => {
        if (info) {
          ctx.logger?.info?.(
            `dsh-companion-lab WebUI/API ready at ${info.url} (auth=${info.authRequired ? 'bearer' : 'open'}, webui=${info.staticDir ? 'ready' : 'api-only'})`,
          );
        } else {
          ctx.logger?.warn?.(
            `dsh-companion-lab WebUI/API failed to bind ${config.apiServer?.host ?? '127.0.0.1'}:${config.apiServer?.port ?? 3789} (${runtime.apiServerLastError ?? 'port unavailable'}) — core chat remains unaffected / 主对话功能不受影响`,
          );
        }
      })
      .catch(() => {});
  }

  if (ctx.effect) {
    ctx.effect(() => async () => {
      for (const stop of cleanups) {
        try {
          stop();
        } catch {
          // ignore cleanup errors
        }
      }
      MOUNTED_RUNTIMES.delete(ctx          );
      if (rootCtx) MOUNTED_RUNTIMES.delete(rootCtx);
      await runtime.closeAsync();
    });
  }

  return runtime;
}

/**
 * Standard Cordis 4 plugin entry point (`apply(ctx, config) -> void`).
 * Matches `bowenliang123/dsh-context` and DSH core bundle conventions.
 */
export function apply(
  ctx                ,
  rawConfig                                               = {},
)                      {
  return mountCompanionLab(ctx, rawConfig);
}


//# sourceURL=packages\core\src\plugin.ts