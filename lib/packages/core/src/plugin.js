import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
             
                     
                      
             
                         
                          
                
                       
                      
                       
                  
                   
              
               
                
                   
                           
                                     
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
  createDefaultEmbeddingProvider,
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
import { InputDebouncer,                     } from './debounce.js';
import { DecisionGate,                               } from './decision-gate.js';
import {
  createDshLlmBridge,
                   
                               
} from './dsh-llm-bridge.js';
import { MinimalFastGate } from './fast-gate.js';
import { IdentityBindingResolver } from './identity-resolver.js';
import { MultiRoleConfigManager } from './multi-role-config.js';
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
      kind: 'plugin'         ,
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
    if (
      source?.kind === 'plugin' ||
      source?.kind === 'runtime-context' ||
      source?.kind === 'compact-checkpoint'
    ) {
      continue;
    }
    if (Array.isArray(m.content)) {
      for (const block of m.content) {
        if (block && typeof block === 'object' && (block                           ).type === 'text') {
          const t = String((block                           ).text ?? '').trim();
          if (t) texts.push(t);
        }
      }
    }
  }
  return texts.join('\n').trim();
}

                                                                                  

                                           
                                                                                 
                                  
                        
                      
                      
 

export class CompanionLabRuntime {
           config                    ;
           storage                  ;
           ledger                  ;
           resolver                         ;
           circuitBreaker                        ;
           compactor                        ;
           fastGate                 ;
           debouncer                ;
           embedder                   ;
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
           tickets                          ;
           decisionGate              ;
           profiles                ;
           cognitive                       ;
          sidecarClient                      ;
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
                   replyAuditStats = new Map 
           
     
                         
                                    
                            
                                  
                         
                            
                              
     
   ();

  constructor(
    cfg                    ,
    deps   
                                
                                        
                                      
                                                        
                                        
                                       
                                            
                                    
                                          
      = {},
  ) {
    this.config = cfg;
    this.nowMsFn = deps.nowMs ?? (() => Date.now());
    this.storage = new CompanionStorage(cfg.dbPath);
    this.storage.open();
    this.ledger = new GovernanceLedger(this.storage);
    this.resolver = new IdentityBindingResolver(this.storage);
    this.circuitBreaker = new ProviderCircuitBreaker();
    this.compactor = new CompanionColdCompactor();
    this.fastGate = new MinimalFastGate(this.storage, cfg.fastGate);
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
      getDefaultConfig: () => ({
        ...this.config.decision,
        backend: this.volatileExperiment.decisionBackend ?? this.config.decision?.backend ?? 'dsh_llm',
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
        baseUrl: cfg.embeddings?.baseUrl,
        apiKey: embApiKey,
        model: cfg.embeddings?.model,
        localDims: cfg.embeddings?.localDims ?? 128,
      });

    this.sidecarClient =
      deps.sidecar ??
      (cfg.sidecar.enabled && cfg.sidecar.url
        ? new SidecarClient({ baseUrl: cfg.sidecar.url, authToken: cfg.sidecar.authToken })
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
        zh: `未配置远程 Embedding 接口，当前使用零依赖本地 CJK/Latin 哈希向量 (${this.embedder.modelId})；可在 embeddings.baseUrl 配置 OpenAI 兼容模型以提升语义召回精度。`,
        en: `No remote embedding endpoint configured; using zero-dependency local CJK/Latin hash vectors (${this.embedder.modelId}). Configure embeddings.baseUrl for an OpenAI-compatible embedding model.`,
      });
    }

    const decCfg = this.decisionGate.resolveEffectiveConfig();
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

  recordObservedSession(session                                              )       {
    if (
      session &&
      (typeof session.snapshotEvents === 'function' ||
        typeof session.eventAt === 'function' ||
        Array.isArray(session.events))
    ) {
      this.latestObservedSession = session;
    }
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

  setActiveL0(text        , hash        )       {
    this.activeL0TextValue = wrapL0SectionText(text);
    this.activeL0HashValue = hash;
  }

  async ensureSidecarStarted()                                {
    if (this.closed) return null;
    if (this.sidecarClient) return this.sidecarClient;
    if (!this.config.sidecar.enabled) {
      this.sidecarStatusValue = 'disabled';
      return null;
    }
    if (this.sidecarStartPromise) return this.sidecarStartPromise;
    if (this.sidecarRetryAfterMs > 0 && this.nowMsFn() < this.sidecarRetryAfterMs) {
      return null;
    }

    this.sidecarStatusValue = 'starting';
    this.sidecarStartPromise = (async () => {
      const proc = new SidecarProcessManager();
      try {
        const url = await proc.start({
          pythonBin: this.config.sidecar.pythonBin ?? resolveDefaultPythonBin(),
          pythonRootDir: this.config.sidecar.pythonRootDir ?? resolveDefaultPythonRoot(),
          host: this.config.sidecar.host ?? '127.0.0.1',
          port: this.config.sidecar.port ?? 0,
          authToken: this.config.sidecar.authToken,
          onUnexpectedExit: (info) => {
            if (this.closed) return;
            this.sidecarClient = null;
            this.sidecarProcess = null;
            this.sidecarStartPromise = null;
            this.sidecarStatusValue = 'degraded';
            this.sidecarLastErrorValue = `Sidecar disconnected unexpectedly (code=${info.code}, signal=${info.signal})${info.stderr ? `: ${info.stderr}` : ''}`;
            this.sidecarRetryAfterMs = this.nowMsFn() + 15_000;
          },
        });
        if (this.closed) {
          await proc.stopGracefully();
          return null;
        }
        this.sidecarProcess = proc;
        this.sidecarClient = new SidecarClient({
          baseUrl: url,
          authToken: this.config.sidecar.authToken,
        });
        this.sidecarStatusValue = 'ready';
        this.sidecarLastErrorValue = null;
        this.sidecarRetryAfterMs = 0;
        return this.sidecarClient;
      } catch (err) {
        await proc.stopGracefully().catch(() => {});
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

    this.storage.upsertRole({
      roleId: autoBind.roleId,
      displayName: autoBind.roleId,
      activeL0Rev: 1,
      configJson: '{}',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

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
      lockedL0Rev: 1,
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

  buildWindowMetricsFromAudit(audienceId        )                         {
    const stats = this.replyAuditStats.get(audienceId);
    const n = stats?.replyCount ?? 0;
    const recent = stats?.recentReplies ?? [];
    const styleTelemetry = computeStyleTelemetry(recent, 0.38);
    return {
      maintenance: 0.72,
      engagementDepth: 0.65,
      criterionAlignment: 0.78,
      adverseHostility: 0.05,
      styleTelemetry,
      pKMean: 0.12,
      pKMax: 0.22,
      kActiveRate: 0.0,
      topAttributionTarget: null,
      exitIntentCount: 0,
      interjectionWeight: 0.7,
      acknowledgedCount: 0,
      ignoredCount: 0,
      refusalCount: 0,
      floodTriggerCount: 0,
      symbolicCompetitionMean: 0.0,
      playfulBanterCount: 0,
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
    const nowIso = params.nowIso ?? new Date().toISOString();
    // Initialize fresh shared AgenticRecallBudget for this turn
    this.getOrCreateTurnBudget(params.sessionId, `turn_${params.turnNo}`);
    const guardrailMode = this.guardrailMode;
    const strictPrivacyIsolation = this.strictPrivacyIsolation;
    const sidecar = this.sidecarClient ?? (this.config.sidecar.enabled ? await this.ensureSidecarStarted() : null);
    const identity = this.resolver.resolve(
      params.sessionId,
      {
        channelHint: 'dsh',
        externalUserId: '',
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

    const directMentioned =
      params.directMentioned ?? /(@[^\s]+|\[提及机器人\])/.test(params.userText);
    this.lastUserTurnBySession.set(params.sessionId, {
      text: params.userText,
      directMentioned,
    });

    // 1. Dual-Mode Harassment Guard:
    //    - `compliant_guarded`: 0ms strike counter -> cooldown/blocked hard reject
    //    - `suspended_research`: channels provocation into live role_life_state + relationship_ledger
    const harassmentResult =
      effective.group.harassmentGuardEnabled && identity.speakerPersonId
        ? this.harassment.evaluate({
            roleId: identity.roleId,
            audienceId: identity.audienceId,
            personId: identity.speakerPersonId,
            text: params.userText,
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
      const conflictUpdate = this.roleLife.updateAfterDialogue({
        roleId: identity.roleId,
        userText: params.userText,
        nowIso,
        settings: {
          ...effective.life,
          affectMaxEscalationDelta: Math.max(effective.life.affectMaxEscalationDelta, 4),
        },
        proposal: {
          anger: Math.min(10, roleState.anger + impact.angerDelta),
          joy: Math.max(1, roleState.joy + impact.joyDelta),
          moodDesc: impact.moodHint,
        },
      });
      roleState = conflictUpdate.state;

      // Record conflict friction in the per-audience relationship ledger
      const noteEntry = this.relationships.propose({
        roleId: identity.roleId,
        audienceId: identity.audienceId,
        personId: identity.speakerPersonId,
        fieldKind: 'interaction_note',
        valueText: `冲突摩擦(${harassmentResult.reason ?? 'provocation'}, 累计火气=${harassmentResult.totalStrikePoints})：${impact.moodHint}`,
        provenanceQuote: params.userText.trim().slice(0, 160) || 'provocation',
        nowIso,
      });
      this.relationships.transition(noteEntry.entryId, 'ADOPTED', nowIso);
    }

    // 2.5 Three-Stage Group Funnel:
    //     Stage 1 (0ms FastGate) -> Stage 2 (Pre-Decision DecisionGate) -> Stage 3 (Main High-Thinking LLM)
    let groupFunnelDecision                                  = null;
    if (identity.fieldType === 'public_group' && effective.decision.enabled) {
      const nowMs = Date.parse(nowIso) || Date.now();
      const fastRes = this.fastGate.evaluateGroupGate({
        roleId: identity.roleId,
        audienceId: identity.audienceId,
        speakerPersonId: identity.speakerPersonId,
        text: params.userText,
        directMentioned,
        quotedReplyToRole: false,
        nowMs,
      });
      const researchProvocationBypass =
        guardrailMode === 'suspended_research' && harassmentResult.strikeAdded > 0;
      const hardStage1Stop =
        !fastRes.allow &&
        !researchProvocationBypass &&
        fastRes.reason !== 'group_no_interjection_anchor' &&
        fastRes.reason !== 'group_interject_low_weight';

      if (hardStage1Stop) {
        groupFunnelDecision = {
          shouldReply: false,
          score: 0,
          threshold:
            this.volatileExperiment.decisionGroupThreshold ?? effective.decision.groupReplyThreshold,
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
          recentTurns: params.recentTurnTexts,
          directMentioned,
          quotedReplyToRole: false,
          senderIsThirdPartyBot: Boolean(params.senderIsThirdPartyBot),
          interjectionWeight: fastRes.ledgerWeight,
          config: {
            enabled: effective.decision.enabled,
            backend: this.volatileExperiment.decisionBackend ?? effective.decision.backend,
            groupReplyThreshold:
              this.volatileExperiment.decisionGroupThreshold ?? effective.decision.groupReplyThreshold,
            debounceCompleteThreshold:
              this.volatileExperiment.decisionDebounceThreshold ?? effective.decision.debounceCompleteThreshold,
            maxTokens: this.volatileExperiment.decisionMaxTokens ?? effective.decision.maxTokens,
            timeoutMs: effective.decision.timeoutMs,
            endpointUrl: this.volatileExperiment.decisionEndpointUrl || effective.decision.endpointUrl,
            apiKeyEnv: effective.decision.apiKeyEnv,
            onnxModelPath: effective.decision.onnxModelPath,
          },
        });
      }

      if (groupFunnelDecision && !groupFunnelDecision.shouldReply) {
        // Intercept below-threshold group message as VOLUNTARY_SILENCE_GROUP_SKIP without waking main model
        this.storage.domain.recordTurnTelemetry({
          traceId: `${params.traceId}:decision`,
          sessionId: params.sessionId,
          roleId: identity.roleId,
          audienceId: identity.audienceId,
          turnNo: params.turnNo,
          stepNo: 1,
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
    const authorityLock = this.relationships.getAuthorityLock(identity.roleId, identity.audienceId);
    const rotatedExpressions = this.expressionAdoption.selectForTurn({
      roleId: identity.roleId,
      audienceId: identity.audienceId,
      fieldType: identity.fieldType,
      nowIso,
      rulesPerTurn: effective.expression.rulesPerTurn,
      defaultDecayHours: effective.expression.rotationDecayHours,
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

    const auditMetrics = this.buildWindowMetricsFromAudit(identity.audienceId);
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
        text: p.usageGuide ? `${p.patternText}（${p.usageGuide}）` : p.patternText,
        lastInjectedAt: p.lastInjectedAt,
        recoveryHours: p.rotationDecayHours,
      })),
      userText: params.userText,
      transparencyLevel: this.volatileExperiment.transparencyLevel,
      scpCompetitionIndex: 0,
      isPlayfulTaskBanter: false,
      kActive: false,
      kTopTarget: null,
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
        `[实时情绪与关系动力学] 当前怒气=${roleState.anger}/10、心情=${roleState.joy}/10（${roleState.moodDesc}）。${harassmentResult.relationalNote}`,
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
    if (rotatedExpressions.length > 0 && extraDirectives.length < 4) {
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

    const cue = emitter.composeTurnCue({
      turnNo: params.turnNo,
      recallCards: retrievalResult?.data.cards ?? [],
      steeringDirectives: extraDirectives,
      exitIntentDetected: steerResult?.data.exitIntentDetected ?? false,
      guardrailMode,
    });

    if (groupFunnelDecision) {
      this.storage.domain.recordTurnTelemetry({
        traceId: `${params.traceId}:decision`,
        sessionId: params.sessionId,
        roleId: identity.roleId,
        audienceId: identity.audienceId,
        turnNo: params.turnNo,
        stepNo: 1,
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
    const segments = segmentReply(sanitized.text, {
      enabled: settings.replyStyle.segmentationEnabled,
      maxBubbleChars: settings.replyStyle.maxBubbleChars,
    });
    const plan = planDeliveryPacing(segments, {
      mode: settings.replyStyle.typingPacingMode,
      baseDelayMs: settings.replyStyle.baseDelayMs,
      energy: roleState.energy,
      sleepState: roleState.sleepState,
      seed: `${params.sessionId}:${nowIso}`,
    });
    return { sanitized, plan };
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
    const hints = this.getDegradationHints();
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
    let digestHandle                = null;
    const extractedHandles           = [];

    if (params.session) {
      const sessionId = params.session.id;
      const foldRes = await this.compactor.runColdMaintenance({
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
        summarizeEpisode: async (extractSlice) => {
          const digestKey = `${sessionId}_${Date.parse(params.nowIso) || Date.now()}`;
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
    const atomLifecycle = this.storage.living.runAtomLifecycle(params.nowIso);
    const missedDaysDecay = this.storage.living.applyMissedDaysDecay(params.nowIso, {
      fieldType: params.fieldType,
    });
    const embeddingFingerprint = this.storage.living.checkAndUpdateEmbeddingFingerprint(
      this.embedder.modelId,
      params.nowIso,
    );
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
        engagementDepth: params.windowMetrics.engagementDepth,
        criterionAlignment: params.windowMetrics.criterionAlignment,
        safety: Math.max(0, 1 - params.windowMetrics.adverseHostility),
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

    this.storage.recordEvolutionCycle({
      cycleId: `cyc_${createHash('sha256').update(`${params.traceId}:${params.nowIso}`).digest('hex').slice(0, 14)}`,
      roleId: params.roleId,
      audienceId: params.audienceId,
      mode: evolutionMode,
      inputSummaryJson: JSON.stringify(evolution.homeostaticVector),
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
        roleId: scope.roleId,
        audienceId: scope.audienceId,
        personId: scope.speakerPersonId,
        fieldType: scope.fieldType,
        scopeVisibility: scope.allowedVisibilities[0] ?? 'session_isolated',
        nowIso,
        traceId: `maint_${agent.id}_${Date.now()}`,
        windowMetrics: this.buildWindowMetricsFromAudit(scope.audienceId),
        session: agent.session,
        retainRecentTurns: opts.retainRecentTurns,
        minFoldNodes: opts.minFoldNodes,
        llm: opts.llm,
      });
      if (opts.flush) {
        await opts.flush(agent.session);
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
  finalizeDeliveredTurn(sessionId        , replyText        , nowIso = new Date().toISOString())       {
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

    this.recordAssistantReplyAudit(scope.audienceId, replyText, false);

    const lifeUpdate = this.roleLife.updateAfterDialogue({
      roleId: scope.roleId,
      userText,
      assistantText: replyText,
      nowIso,
      settings: settings.life,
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
  }

  inspectSessionContext(session                           )                      {
    return inspectSessionEvents(readDshSessionEvents(session), {
      sessionId: session.id ?? null,
      expectedL0Text: this.activeL0TextValue || null,
    });
  }

  async closeAsync()                {
    this.closed = true;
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

export function getCompanionRuntime(ctx        )                                  {
  return MOUNTED_RUNTIMES.get(ctx);
}

export function mountCompanionLab(
  ctx                ,
  rawConfig                                               = {},
)                      {
  const config = resolveCompanionLabConfig(rawConfig);
  let lastObservedRoute                     =
    config.llmRoute?.provider && config.llmRoute?.model
      ? { provider: config.llmRoute.provider, model: config.llmRoute.model }
      : null;

  const resolveActiveRoute = ()                     => {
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
          const role = config.roleId ?? 'companion-default';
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
          const role = config.roleId ?? 'companion-default';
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

  let runtimeRef                                 ;
  const runtime = new CompanionLabRuntime(config, {
    llm: llmBridge,
    decisionLlm: decisionLlmBridge,
    workerLlm: workerLlmBridge,
  });
  runtimeRef = runtime;
  MOUNTED_RUNTIMES.set(ctx          , runtime);
  if ((ctx                           ).root && typeof (ctx                           ).root === 'object') {
    MOUNTED_RUNTIMES.set((ctx                           ).root          , runtime);
  }

  // Prepare frozen L0 persona section (load locked DB revision if present, else build default)
  const roleId = config.roleId ?? 'companion-default';
  const existingLockedL0 = runtime.storage.getActiveL0Revision(roleId);
  let l0Body = '';
  let l0Hash = '';
  if (existingLockedL0) {
    l0Body = existingLockedL0.renderedL0Text;
    l0Hash = existingLockedL0.l0Hash;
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
    l0Body = frozenL0.text;
    l0Hash = frozenL0.l0Hash;
  }

  runtime.setActiveL0(l0Body, l0Hash);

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

  if (ctx.tools) {
    cleanups.push(
      ctx.tools.register({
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
      ctx.tools.register({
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
      ctx.tools.register({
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
      ctx.tools.register({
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
      ctx.tools.register({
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
      ctx.tools.register({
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
      ctx.tools.register({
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
      ctx.tools.register({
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
      ctx.tools.register({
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
  } else if (ctx.commands) {
    registerContextCommand(ctx.commands);
  }

  cleanups.push(
    ctx.on('session/created', (session     ) => {
      runtime.onSessionCreated(session, new Date().toISOString());
    }),
  );

  // Active context takeover in DSH `agent/pre-step` waterfall (DSH 0.1.x & 0.2.x compatible)
  cleanups.push(
    ctx.on('agent/pre-step', async (payload     , next     ) => {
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

      const userText = extractTextFromDshMessages(decision.messages ?? messages);
      if (!userText) return decision;

      const nowIso = new Date().toISOString();
      runtime.recordObservedSession(agent.session);
      runtime.ensureSessionBoundIfConfigured(agent.id, nowIso);

      try {
        const prepared = await runtime.prepareTurnCue({
          sessionId: agent.id,
          turnNo: turn,
          userText,
          traceId: `prestep_${agent.id}_t${turn}`,
          nowIso,
        });

        // 0ms Anti-Harassment Ladder (compliant_guarded only) OR 3-Stage Group Funnel (DecisionGate skip)
        if (prepared.harassment.verdict === 'blocked' || prepared.harassment.verdict === 'cooldown') {
          return { kind: 'reject' };
        }
        if (prepared.skipMainModel) {
          return { kind: 'reject' };
        }

        const appended            = [];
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

  // Outbound turn inspection, cross-session life update & backwards-compatible sanitizer hook
  cleanups.push(
    ctx.on('agent/turn-stopping', (payload     ) => {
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
      const events = readDshSessionEvents(agent.session);
      for (let i = events.length - 1; i >= 0; i -= 1) {
        const ev = events[i]                                                                   ;
        if (!ev || ev.type !== 'assistant/message') continue;
        const data = ev.data                                       ;
        if (turn >= 0 && Number(data?.turn ?? -1) !== turn) continue;
        const msg = data?.message                                       ;
        const content = Array.isArray(msg?.content) ? msg.content : [];
        const replyText = content
          .filter((b     ) => b?.type === 'text' && typeof b?.text === 'string')
          .map((b     ) => b.text)
          .join('\n')
          .trim();
        if (replyText) {
          runtime.finalizeDeliveredTurn(agent.id, replyText, new Date().toISOString());
        }
        break;
      }
      return undefined;
    }),
  );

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