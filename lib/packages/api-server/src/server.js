import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer,                                                        } from 'node:http';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
             
                     
                     
                      
                          
                      
                 
               
            
                          
                
                  
             
                       
                  
                  
                           
                                     
             
                      
                      
               
                            
                                 
import { readDshSessionEvents } from '../../memory/src/index.js';
import {
  inspectSessionEvents,
                           
} from '../../core/src/context-inspector.js';
                                                                                                                
import { readGroupInteractions } from '../../storage/src/group-interactions.js';

                                            
                         
                         
                              
                              
                               
                                 
                            
                                                                     
 

                                       
                        
                        
                       
                                    
                                 
 

const MIME_TYPES                                   = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

const VALID_CONFLICT_STATUSES = new Set(['pending', 'approved', 'both_valid', 'rejected']);
const VALID_CONSTRAINT_STATUSES = new Set                         ([
  'PROPOSED',
  'ACTIVE',
  'PRUNED',
  'REJECTED_L0_CONFLICT',
]);
const VALID_TASK_KINDS = new Set                     (['coding', 'research', 'retrieval', 'analysis']);
const VALID_EFFORTS = new Set                 (['low', 'medium', 'high', 'max']);
const VALID_DECISION_BACKENDS = new Set                     ([
  'dsh_llm',
  'openai_chat',
  'ollama',
  'http_classifier',
  'local_onnx',
  'rule_only',
]);
const VALID_GUARDRAIL_MODES = new Set               (['suspended_research', 'compliant_guarded']);
const VALID_LAYER_KINDS = new Set                 ([
  'installation',
  'role',
  'field',
  'audience',
  'session',
]);

/**
 * Walk upward from the current module directory to find `apps/webui/dist/index.html`.
 * Works uniformly from `packages/api-server/src/`, compiled `lib/packages/api-server/src/`,
 * and installed `$DSH_HOME/profiles/<p>/node_modules/dsh-companion-lab/`.
 */
export function resolveDefaultWebuiDistDir(explicitDir         )                {
  if (explicitDir && explicitDir.trim().length > 0) {
    const abs = resolve(explicitDir.trim());
    if (existsSync(join(abs, 'index.html'))) return abs;
  }
  let cursor = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 7; i += 1) {
    const candidate = join(cursor, 'apps', 'webui', 'dist');
    if (existsSync(join(candidate, 'index.html'))) {
      return candidate;
    }
    const parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  const cwdCandidate = resolve(process.cwd(), 'apps', 'webui', 'dist');
  if (existsSync(join(cwdCandidate, 'index.html'))) {
    return cwdCandidate;
  }
  return null;
}

function safeJsonParse   (raw                           , fallback   )    {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw)     ;
  } catch {
    return fallback;
  }
}

function mapMemoryRow(r                         )             {
  return {
    memId: String(r.mem_id),
    roleId: String(r.role_id),
    audienceId: String(r.audience_id),
    visibility: String(r.visibility)                            ,
    ownerPersonId: r.owner_person_id == null ? null : String(r.owner_person_id),
    kind: String(r.kind)                      ,
    epistemicKind: String(r.epistemic_kind)                               ,
    title: String(r.title),
    content: String(r.content),
    firstPersonCue: String(r.first_person_cue),
    spokenPrefix: String(r.spoken_prefix ?? ''),
    checksum: String(r.checksum),
    eventAt: r.event_at == null ? null : String(r.event_at),
    ingestedAt: String(r.ingested_at),
    validTo: r.valid_to == null ? null : String(r.valid_to),
    closedAt: r.closed_at == null ? null : String(r.closed_at),
    status: String(r.status)                        ,
    supersededBy: r.superseded_by == null ? null : String(r.superseded_by),
    valence: Number(r.valence ?? 0),
    arousal: Number(r.arousal ?? 0.2),
    importance: Number(r.importance ?? 0.5),
    confidence: Number(r.confidence ?? 1),
    halfLifeDays: Number(r.half_life_days ?? 28),
    validatedCount: Number(r.validated_count ?? 1),
    hitCount: Number(r.hit_count ?? 0),
    activeAccessCount: Number(r.active_access_count ?? 0),
    relevancy: Number(r.relevancy ?? 1),
    essential: Number(r.essential ?? 0) === 1,
    lastHitAt: r.last_hit_at == null ? null : String(r.last_hit_at),
    archivedAt: r.archived_at == null ? null : String(r.archived_at),
    archiveReason: r.archive_reason == null ? null : String(r.archive_reason),
    sourceSessionId: r.source_session_id == null ? null : String(r.source_session_id),
    sourceKind: String(r.source_kind ?? 'runtime'),
  };
}

/**
 * Pure-TS deterministic weighted Louvain community detection (mirrors Python `louvain_communities`).
 * Skips self-loops and groups zero-degree isolates into a trailing island community.
 */
function computeWeightedLouvainCommunities(
  nodeIds                   ,
  edges                                                                                          ,
)                      {
  const adj = new Map                             ();
  for (const id of nodeIds) {
    adj.set(id, new Map());
  }
  for (const e of edges) {
    if (e.source === e.target) continue;
    const w = Math.max(0, Number(e.weight) || 0);
    if (w <= 0) continue;
    if (!adj.has(e.source)) adj.set(e.source, new Map());
    if (!adj.has(e.target)) adj.set(e.target, new Map());
    adj.get(e.source) .set(e.target, (adj.get(e.source) .get(e.target) ?? 0) + w);
    adj.get(e.target) .set(e.source, (adj.get(e.target) .get(e.source) ?? 0) + w);
  }

  const allNodes = Array.from(adj.keys()).sort();
  const degree = new Map                ();
  let total2m = 0;
  for (const u of allNodes) {
    let deg = 0;
    for (const w of adj.get(u) .values()) deg += w;
    degree.set(u, deg);
    total2m += deg;
  }

  if (total2m <= 0) {
    return new Map(allNodes.map((id) => [id, 0]));
  }

  const comm = new Map                ();
  const commTot = new Map                ();
  allNodes.forEach((u, idx) => {
    comm.set(u, idx);
    commTot.set(idx, degree.get(u) ?? 0);
  });

  for (let pass = 0; pass < 12; pass += 1) {
    let moved = false;
    for (const u of allNodes) {
      const kI = degree.get(u) ?? 0;
      if (kI <= 0) continue;
      const curC = comm.get(u) ;
      const nbrComms = new Map                ();
      for (const [v, w] of adj.get(u) .entries()) {
        const cv = comm.get(v) ;
        nbrComms.set(cv, (nbrComms.get(cv) ?? 0) + w);
      }
      commTot.set(curC, (commTot.get(curC) ?? 0) - kI);

      let bestC = curC;
      let bestGain = 0;
      const kInCur = nbrComms.get(curC) ?? 0;
      const baseRemove = kInCur - ((commTot.get(curC) ?? 0) * kI) / total2m;

      for (const [candC, kIn] of Array.from(nbrComms.entries()).sort((a, b) => a[0] - b[0])) {
        const gain = kIn - ((commTot.get(candC) ?? 0) * kI) / total2m - baseRemove;
        if (gain > bestGain + 1e-10) {
          bestGain = gain;
          bestC = candC;
        }
      }

      comm.set(u, bestC);
      commTot.set(bestC, (commTot.get(bestC) ?? 0) + kI);
      if (bestC !== curC) moved = true;
    }
    if (!moved) break;
  }

  // Relabel connected communities cleanly by descending size, placing isolates in a trailing island
  const groups = new Map                  ();
  const isolates           = [];
  for (const u of allNodes) {
    if ((degree.get(u) ?? 0) <= 0) {
      isolates.push(u);
    } else {
      const c = comm.get(u) ;
      if (!groups.has(c)) groups.set(c, []);
      groups.get(c) .push(u);
    }
  }
  const ordered = Array.from(groups.values()).sort(
    (a, b) => b.length - a.length || a[0].localeCompare(b[0]),
  );
  const result = new Map                ();
  ordered.forEach((members, cid) => {
    for (const u of members) result.set(u, cid);
  });
  if (isolates.length > 0) {
    const islandId = ordered.length;
    for (const u of isolates) result.set(u, islandId);
  }
  return result;
}

function mapConflictRow(r                         )                          
                              
                                     
                                     
  {
  return {
    conflictId: String(r.conflict_id),
    newMemId: String(r.new_mem_id),
    oldMemId: String(r.old_mem_id),
    basis: String(r.basis ?? 'semantic_overlap'),
    evidenceJson: String(r.evidence_json ?? '{}'),
    preVerdict: (String(r.pre_verdict ?? 'needs_review')                                      ),
    preReason: String(r.pre_reason ?? ''),
    status: (String(r.status ?? 'pending')                                  ),
    createdAt: r.created_at == null ? undefined : String(r.created_at),
    resolvedAt: r.decided_at == null ? null : String(r.decided_at),
    resolvedBy: r.decided_by == null ? null : String(r.decided_by),
  };
}

function mapGovernanceSnapshotRow(r                         )                          {
  return {
    thetaHash: String(r.theta_hash),
    roleId: String(r.role_id),
    audienceKind: String(r.audience_kind),
    portIsolation: String(r.port_isolation),
    toolsHash: String(r.tools_hash),
    entryTier: String(r.entry_tier),
    quotaPoolMode: String(r.quota_pool_mode)                                            ,
    quotaCeilingTokens: r.quota_ceiling_tokens == null ? null : Number(r.quota_ceiling_tokens),
    quotaResetCron: r.quota_reset_cron == null ? null : String(r.quota_reset_cron),
    rateLimitRpm: r.rate_limit_rpm == null ? null : Number(r.rate_limit_rpm),
    rateLimitTpm: r.rate_limit_tpm == null ? null : Number(r.rate_limit_tpm),
    retentionMode: String(r.retention_mode)                                            ,
    modelLineage: safeJsonParse(String(r.model_lineage_json ?? '{}'), {
      provider: 'dsh',
      modelId: 'default',
      pinnedSnapshot: null,
      reasoningEffort: null,
    }),
    governanceLineage: safeJsonParse(String(r.governance_lineage_json ?? '{}'), {
      l0Rev: 1,
      l0Hash: '',
      refusalPolicyVer: 'v1',
      healthCutoffVer: 'v1',
      compactionPolicyVer: 'v1',
      transparencyLevel: 'reactive_honest',
    }),
    authorEffectiveAt: String(r.author_effective_at),
    userDisclosedAt: r.user_disclosed_at == null ? null : String(r.user_disclosed_at),
    disclosureChannel: r.disclosure_channel == null ? null : String(r.disclosure_channel),
    isSilentUndatedShift: Number(r.is_silent_undated_shift ?? 0) === 1,
  };
}

function mapChannelObservationRow(r                         )                     {
  return {
    obsId: String(r.obs_id),
    sessionId: String(r.session_id),
    roleId: String(r.role_id),
    audienceId: String(r.audience_id),
    personId: r.person_id == null ? null : String(r.person_id),
    thetaHash: String(r.theta_hash),
    missingnessClass: String(r.missingness_class)                                          ,
    outcomeCode: String(r.outcome_code)                                     ,
    vetoLayer: String(r.veto_layer)                                   ,
    attackOnsetToCutoffSec:
      r.attack_onset_to_cutoff_sec == null ? null : Number(r.attack_onset_to_cutoff_sec),
    occurredAt: String(r.occurred_at),
    notesJson: String(r.notes_json ?? '{}'),
  };
}

/**
 * Lightweight zero-dependency HTTP server for `psyche-core` / `dsh-companion-lab`.
 *
 * Architectural invariant:
 *   - Strictly single-writer: ALL reads and writes go through the mounted
 *     `CompanionLabRuntime` and its `CompanionStorage` transactions.
 *   - Hosts `apps/webui/dist` static bundle alongside live `/api/companion/*` routes.
 *   - Supports optional Bearer Token auth and deterministic teardown releasing the TCP port.
 */
export class CompanionApiServer {
                   runtime                     ;
                   host        ;
                   requestedPort        ;
                   authToken               ;
                   staticDir               ;
                   allowCors         ;
                   maxBodyBytes        ;
                   version        ;
                   getLatestSession                                         ;
                   startedAtMs = Date.now();
          server                = null;
          boundAddress                              = null;
          lastInspectedContext                             = null;

  constructor(runtime                     , options                            = {}) {
    this.runtime = runtime;
    this.host = options.host?.trim() || '127.0.0.1';
    this.requestedPort = typeof options.port === 'number' && Number.isFinite(options.port) ? options.port : 3789;
    this.authToken = options.authToken && options.authToken.trim().length > 0 ? options.authToken.trim() : null;
    this.staticDir = resolveDefaultWebuiDistDir(options.staticDir);
    this.allowCors = options.allowCors !== false;
    this.maxBodyBytes = Math.max(64 * 1024, options.maxBodyBytes ?? 4 * 1024 * 1024);
    this.version = options.version ?? '0.11.0';
    this.getLatestSession = options.getLatestSession;
  }

  get addressInfo()                              {
    return this.boundAddress;
  }

  get isRunning()          {
    return this.server !== null && this.boundAddress !== null;
  }

  attachAgentContextSnapshot(agent              )       {
    try {
      this.lastInspectedContext = this.runtime.inspectSessionContext(agent.session);
    } catch {
      // Ignore snapshot failures
    }
  }

  async start()                                {
    if (this.boundAddress) return this.boundAddress;

    const srv = createServer((req, res) => {
      void this.handleRequest(req, res).catch((err) => {
        if (!res.headersSent) {
          this.sendJson(res, 500, {
            error: 'internal_server_error',
            message: err instanceof Error ? err.message : String(err),
          });
        } else {
          res.end();
        }
      });
    });

    await new Promise      ((resolveReady, rejectReady) => {
      srv.once('error', rejectReady);
      srv.listen(this.requestedPort, this.host, () => {
        srv.off('error', rejectReady);
        resolveReady();
      });
    });

    const addr = srv.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : this.requestedPort;
    const displayHost = this.host === '0.0.0.0' ? '127.0.0.1' : this.host;
    this.server = srv;
    this.boundAddress = {
      host: this.host,
      port: actualPort,
      url: `http://${displayHost}:${actualPort}`,
      staticDir: this.staticDir,
      authRequired: this.authToken !== null,
    };
    return this.boundAddress;
  }

  async stop()                {
    const srv = this.server;
    this.server = null;
    this.boundAddress = null;
    if (!srv) return;
    await new Promise      ((resolveClose) => {
      try {
        srv.close(() => resolveClose());
        if (typeof srv.closeAllConnections === 'function') {
          srv.closeAllConnections();
        }
      } catch {
        resolveClose();
      }
    });
  }

          sendJson(res                , statusCode        , payload         )       {
    const body = JSON.stringify(payload);
    const headers                         = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    };
    if (this.allowCors) {
      headers['Access-Control-Allow-Origin'] = '*';
      headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type, X-Companion-Token';
    }
    res.writeHead(statusCode, headers);
    res.end(body);
  }

          async readJsonBody(req                 )                                   {
    const chunks           = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > this.maxBodyBytes) {
        throw Object.assign(new Error('Request body too large'), { statusCode: 413 });
      }
      chunks.push(buf);
    }
    const text = Buffer.concat(chunks).toString('utf8').trim();
    if (!text) return {};
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed                           ;
      }
      throw Object.assign(new Error('Expected JSON object body'), { statusCode: 400 });
    } catch (err) {
      if ((err                           ).statusCode) throw err;
      throw Object.assign(new Error('Invalid JSON body'), { statusCode: 400 });
    }
  }

          isAuthorized(req                 )          {
    if (!this.authToken) return true;
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string') {
      const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      if (match && match[1].trim() === this.authToken) return true;
    }
    const altHeader = req.headers['x-companion-token'];
    if (typeof altHeader === 'string' && altHeader.trim() === this.authToken) {
      return true;
    }
    return false;
  }

  /**
   * Public HTTP request entry point so DSH's same-origin `ctx.webServer` can mount
   * `/api/companion/*` directly without spinning up a separate cross-origin TCP port.
   */
  async handleHttpRequest(
    req                 ,
    res                ,
    opts                                       ,
  )                {
    await this.handleRequest(req, res, opts);
  }

          async handleRequest(
    req                 ,
    res                ,
    opts                                       ,
  )                {
    const method = (req.method ?? 'GET').toUpperCase();
    const parsedUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    const pathname = parsedUrl.pathname;

    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Companion-Token',
      });
      res.end();
      return;
    }

    if (pathname.startsWith('/api/companion')) {
      // Health endpoint stays publicly reachable so liveness probes and WebUI login prompts work
      if (method === 'GET' && pathname === '/api/companion/health') {
        await this.runtime.probeSidecarHealth(500);
        this.sendJson(res, 200, this.buildHealthPayload());
        return;
      }

      if (!opts?.trustHostAuth && !this.isAuthorized(req)) {
        this.sendJson(res, 401, {
          error: 'unauthorized',
          message: 'Missing or invalid Bearer token',
        });
        return;
      }

      try {
        await this.routeApi(method, pathname, parsedUrl.searchParams, req, res);
      } catch (err) {
        const statusCode = Number((err                           ).statusCode) || 500;
        this.sendJson(res, statusCode, {
          error: statusCode >= 500 ? 'internal_error' : 'bad_request',
          message: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }

    // Serve WebUI static assets (SPA fallback)
    if (method === 'GET' || method === 'HEAD') {
      this.serveStaticAsset(pathname, method === 'HEAD', res);
      return;
    }

    this.sendJson(res, 405, { error: 'method_not_allowed' });
  }

          buildHealthPayload() {
    const exp = this.runtime.experimentConfig;
    const dbPath = this.runtime.storage.getDbPath();
    return {
      status: 'ok',
      version: this.version,
      uptimeSec: Math.max(0, Math.floor((Date.now() - this.startedAtMs) / 1000)),
      sidecarReady: this.runtime.sidecar !== null && this.runtime.sidecarStatus === 'ready',
      imTransportConnected: this.runtime.imTransportConnected,
      sidecarStatus: this.runtime.sidecarStatus,
      sidecarLastError: this.runtime.sidecarLastError,
      embeddingModelId: this.runtime.embedder.modelId,
      authRequired: this.authToken !== null,
      guardrailMode: this.runtime.guardrailMode,
      strictPrivacyIsolation: this.runtime.strictPrivacyIsolation,
      decisionBackend: exp.decisionBackend ?? 'dsh_llm',
      reasoningEffort: exp.reasoningEffort ?? 'high',
      defaultRoleId: this.runtime.config.roleId ?? 'companion-default',
      dbKind: dbPath === ':memory:' ? 'memory' : 'file',
      staticReady: this.staticDir !== null,
      degradationHints: this.runtime.getDegradationHints(),
    };
  }

          defaultRoleId(searchParams                  )         {
    const q = searchParams?.get('roleId')?.trim();
    if (q) return q;
    const rows = this.runtime.storage.connection
      .prepare('SELECT role_id FROM roles ORDER BY updated_at DESC LIMIT 1')
      .all()                               ;
    if (rows[0]?.role_id) return String(rows[0].role_id);
    return this.runtime.config.roleId ?? 'companion-default';
  }

          queryRoles() {
    const db = this.runtime.storage.connection;
    const rows = db
      .prepare(
        `SELECT r.role_id, r.display_name, r.active_l0_rev, r.updated_at,
                l.joy, l.anger, l.sorrow, l.fear, l.valence, l.arousal, l.energy, l.sleep_state, l.mood_desc
         FROM roles r
         LEFT JOIN role_life_state l ON l.role_id = r.role_id
         ORDER BY r.updated_at DESC`,
      )
      .all()                             ;

    if (rows.length === 0) {
      const fallbackRole = this.runtime.config.roleId ?? 'companion-default';
      return [
        {
          roleId: fallbackRole,
          displayName: fallbackRole,
          activeL0Rev: 1,
          lifeState: this.runtime.storage.domain.getRoleLifeState(fallbackRole),
        },
      ];
    }

    return rows.map((r) => ({
      roleId: String(r.role_id),
      displayName: String(r.display_name),
      activeL0Rev: Number(r.active_l0_rev ?? 1),
      updatedAt: String(r.updated_at),
      lifeState:
        r.energy == null
          ? null
          : {
              joy: Number(r.joy),
              anger: Number(r.anger),
              sorrow: Number(r.sorrow),
              fear: Number(r.fear),
              valence: Number(r.valence),
              arousal: Number(r.arousal),
              energy: Number(r.energy),
              sleepState: String(r.sleep_state),
              moodDesc: String(r.mood_desc ?? ''),
            },
    }));
  }

          queryL0(roleId        ) {
    const db = this.runtime.storage.connection;
    const active = this.runtime.storage.getActiveL0Revision(roleId);
    const historyRows = db
      .prepare(
        `SELECT rev, l0_hash, compiler_model, locked, created_at
         FROM role_l0_revisions WHERE role_id = ? ORDER BY rev DESC LIMIT 12`,
      )
      .all(roleId)                             ;

    const parsedSpec = active ? safeJsonParse                                (active.specJson, null) : null;
    const parsedFingerprint = active
      ? safeJsonParse                                (active.fingerprintJson, null)
      : null;

    return {
      roleId,
      activeRev: active?.rev ?? 0,
      l0Hash: active?.l0Hash ?? this.runtime.activeL0Hash ?? '',
      locked: active?.locked ?? false,
      compilerModel: active?.compilerModel ?? 'runtime-default',
      renderedL0Text: active?.renderedL0Text ?? this.runtime.activeL0Text,
      guardrailMode: this.runtime.guardrailMode,
      spec: parsedSpec,
      fingerprint: parsedFingerprint,
      revisions: historyRows.map((r) => ({
        rev: Number(r.rev),
        l0Hash: String(r.l0_hash),
        compilerModel: String(r.compiler_model),
        locked: Number(r.locked) === 1,
        createdAt: String(r.created_at),
      })),
    };
  }

          queryMemories(params                 )               {
    const db = this.runtime.storage.connection;
    let sql = 'SELECT * FROM memories WHERE 1 = 1';
    const args            = [];

    const roleId = params.get('roleId')?.trim();
    const audienceId = params.get('audienceId')?.trim();
    const kind = params.get('kind')?.trim();
    const status = params.get('status')?.trim();
    const visibility = params.get('visibility')?.trim();
    const epistemicKind = params.get('epistemicKind')?.trim();
    const q = params.get('q')?.trim();
    const limit = Math.max(1, Math.min(500, Number(params.get('limit') ?? 200) || 200));

    if (roleId && roleId !== 'ALL') {
      sql += ' AND role_id = ?';
      args.push(roleId);
    }
    if (audienceId && audienceId !== 'ALL') {
      sql += ' AND audience_id = ?';
      args.push(audienceId);
    }
    if (kind && kind !== 'ALL') {
      sql += ' AND kind = ?';
      args.push(kind);
    }
    if (status && status !== 'ALL') {
      sql += ' AND status = ?';
      args.push(status);
    }
    if (visibility && visibility !== 'ALL') {
      sql += ' AND visibility = ?';
      args.push(visibility);
    }
    if (epistemicKind && epistemicKind !== 'ALL') {
      sql += ' AND epistemic_kind = ?';
      args.push(epistemicKind);
    }
    if (q) {
      sql += ' AND (title LIKE ? OR content LIKE ? OR first_person_cue LIKE ?)';
      const like = `%${q}%`;
      args.push(like, like, like);
    }
    sql += ' ORDER BY ingested_at DESC LIMIT ?';
    args.push(limit);

    const rows = db.prepare(sql).all(...(args         ))                             ;
    return rows.map(mapMemoryRow);
  }

          queryRecallEdges(params                 ) {
    const db = this.runtime.storage.connection;
    const roleId = params.get('roleId')?.trim();
    const audienceId = params.get('audienceId')?.trim();
    const limit = Math.max(1, Math.min(300, Number(params.get('limit') ?? 120) || 120));

    let sql = `SELECT e.src_handle, e.dst_handle, e.edge_type, e.weight, e.valid_at,
                      COALESCE(dst.preview_text, e.dst_handle) AS dst_label
               FROM recall_edges e
               JOIN recall_objects src ON src.handle = e.src_handle
               LEFT JOIN recall_objects dst ON dst.handle = e.dst_handle
               WHERE e.invalid_at IS NULL`;
    const args            = [];
    if (roleId && roleId !== 'ALL') {
      sql += ' AND src.role_id = ?';
      args.push(roleId);
    }
    if (audienceId && audienceId !== 'ALL') {
      sql += ' AND src.audience_id = ?';
      args.push(audienceId);
    }
    sql += ' ORDER BY e.valid_at DESC LIMIT ?';
    args.push(limit);

    const rows = db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => ({
      srcHandle: String(r.src_handle).replace(/^mem\//, ''),
      dstHandle: String(r.dst_handle).replace(/^mem\//, ''),
      edgeType: String(r.edge_type),
      weight: Number(r.weight ?? 1),
      dstLabel: String(r.dst_label ?? r.dst_handle),
      validAt: String(r.valid_at),
    }));
  }

          queryConflicts(params                 ) {
    const db = this.runtime.storage.connection;
    const roleId = params.get('roleId')?.trim();
    const audienceId = params.get('audienceId')?.trim();
    const status = params.get('status')?.trim();
    const limit = Math.max(1, Math.min(200, Number(params.get('limit') ?? 100) || 100));

    let sql = `SELECT c.*
               FROM memory_conflicts c
               LEFT JOIN memories m ON m.mem_id = c.new_mem_id
               WHERE 1 = 1`;
    const args            = [];
    if (roleId && roleId !== 'ALL') {
      sql += ' AND m.role_id = ?';
      args.push(roleId);
    }
    if (audienceId && audienceId !== 'ALL') {
      sql += ' AND m.audience_id = ?';
      args.push(audienceId);
    }
    if (status && status !== 'ALL') {
      sql += ' AND c.status = ?';
      args.push(status);
    }
    sql += " ORDER BY (c.status = 'pending') DESC, julianday(c.created_at) DESC, c.conflict_id LIMIT ?";
    args.push(limit);

    const rows = db.prepare(sql).all(...(args         ))                             ;
    return rows.map(mapConflictRow);
  }

          resolveConflictTransaction(
    conflictId        ,
    decision                                                    ,
    decidedBy        ,
  ) {
    const nowIso = new Date().toISOString();
    return this.runtime.storage.atomic((db) => {
      const existing = db
        .prepare('SELECT * FROM memory_conflicts WHERE conflict_id = ?')
        .get(conflictId)                                       ;
      if (!existing) {
        throw Object.assign(new Error(`Conflict not found: ${conflictId}`), { statusCode: 404 });
      }

      const oldMemId = String(existing.old_mem_id);
      const newMemId = String(existing.new_mem_id);
      const isPending = decision === 'pending';

      db.prepare(
        `UPDATE memory_conflicts
         SET status = ?, decided_by = ?, decided_at = ?
         WHERE conflict_id = ?`,
      ).run(decision, isPending ? null : decidedBy, isPending ? null : nowIso, conflictId);

      // Resolving a pair closes only its conflict edge. Other pairs can share either memory.
      db.prepare(
        "UPDATE recall_edges SET invalid_at = ? WHERE src_handle = ? AND dst_handle = ? AND edge_type = 'conflicts_with'",
      ).run(isPending ? null : nowIso, 'mem/' + newMemId, 'mem/' + oldMemId);

      if (decision === 'approved') {
        db.prepare(
          `UPDATE memories SET status = 'aged', superseded_by = ?, closed_at = COALESCE(closed_at, ?) WHERE mem_id = ?`,
        ).run(newMemId, nowIso, oldMemId);
        db.prepare(`UPDATE memories SET status = 'active' WHERE mem_id = ?`).run(newMemId);

        const srcObj = db
          .prepare('SELECT handle FROM recall_objects WHERE handle = ?')
          .get(`mem/${newMemId}`)                                   ;
        const dstObj = db
          .prepare('SELECT handle FROM recall_objects WHERE handle = ?')
          .get(`mem/${oldMemId}`)                                   ;
        if (srcObj?.handle && dstObj?.handle) {
          db.prepare(
            `INSERT INTO recall_edges(src_handle, dst_handle, edge_type, weight, valid_at, instruction_hint)
             VALUES (?, ?, 'supersedes', 1.0, ?, 'Approved via Companion WebUI adjudication')
             ON CONFLICT(src_handle, dst_handle, edge_type) DO UPDATE SET
               weight = excluded.weight, invalid_at = NULL`,
          ).run(srcObj.handle, dstObj.handle, nowIso);
        }
      } else if (decision === 'rejected') {
        db.prepare(`UPDATE memories SET status = 'retracted' WHERE mem_id = ?`).run(newMemId);
        db.prepare(`UPDATE memories SET status = 'active', superseded_by = NULL WHERE mem_id = ?`).run(oldMemId);
      } else if (decision === 'both_valid') {
        // Coexistence does not undo independent archival, supersession or withdrawal.
        db.prepare(
          "UPDATE memories SET status = 'active' WHERE mem_id IN (?, ?) AND status = 'proposed' AND superseded_by IS NULL AND archived_at IS NULL AND closed_at IS NULL",
        ).run(oldMemId, newMemId);
      }

      const updated = db
        .prepare('SELECT * FROM memory_conflicts WHERE conflict_id = ?')
        .get(conflictId)                           ;
      return mapConflictRow(updated);
    });
  }

          queryEvolution(params                 ) {
    const db = this.runtime.storage.connection;
    const roleId = params.get('roleId')?.trim();
    const audienceId = params.get('audienceId')?.trim();

    let cSql = 'SELECT * FROM evolved_constraints WHERE 1 = 1';
    const cArgs            = [];
    if (roleId && roleId !== 'ALL') {
      cSql += ' AND role_id = ?';
      cArgs.push(roleId);
    }
    if (audienceId && audienceId !== 'ALL') {
      cSql += ' AND audience_id = ?';
      cArgs.push(audienceId);
    }
    cSql += ' ORDER BY generation ASC, created_at ASC';
    const constraintRows = db.prepare(cSql).all(...(cArgs         ))                             ;
    const constraints = constraintRows.map((r) => ({
      constraintId: String(r.constraint_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      personId: r.person_id == null ? null : String(r.person_id),
      fieldType: String(r.field_type)             ,
      targetLayer: String(r.target_layer)               ,
      status: String(r.status)                           ,
      generation: Number(r.generation ?? 1),
      parentConstraintId: r.parent_constraint_id == null ? null : String(r.parent_constraint_id),
      constraintText: String(r.constraint_text),
      originDeficit: String(r.origin_deficit),
      l0ConsistencyScore: Number(r.l0_consistency_score ?? 1),
      paretoVectorJson: String(r.pareto_vector_json ?? '{}'),
      baselineVectorJson: String(r.baseline_vector_json ?? '{}'),
      staleCycles: Number(r.stale_cycles ?? 0),
      thetaHash: r.theta_hash == null ? null : String(r.theta_hash),
      createdAt: String(r.created_at),
      activatedAt: r.activated_at == null ? null : String(r.activated_at),
      prunedAt: r.pruned_at == null ? null : String(r.pruned_at),
      pruneReason: r.prune_reason == null ? null : String(r.prune_reason),
    }));

    let cycSql = 'SELECT *, COUNT(*) OVER () AS filtered_count FROM evolution_cycles WHERE 1 = 1';
    const cycArgs            = [];
    if (roleId && roleId !== 'ALL') {
      cycSql += ' AND role_id = ?';
      cycArgs.push(roleId);
    }
    if (audienceId && audienceId !== 'ALL') {
      cycSql += ' AND audience_id = ?';
      cycArgs.push(audienceId);
    }
    cycSql += ' ORDER BY created_at DESC, rowid DESC LIMIT 40';
    const cycleRows = db.prepare(cycSql).all(...(cycArgs         )).reverse()                             ;

    const cycles = cycleRows.map((r, idx) => {
      const { rsiObservation, l1ShiftText, fieldTension, diagnosedDeficits, windowMetrics, baselineAvailable, distillationPreview, ...homeostaticVector } = safeJsonParse                                (String(r.input_summary_json ?? '{}'), null) ?? {
        maintenance: 0.72,
        engagementDepth: 0.65,
        criterionAlignment: 0.78,
        safety: 0.95,
        liveliness: 0.8,
      };
      const promotedIds = safeJsonParse          (String(r.promoted_ids_json ?? '[]'), []);
      const prunedIds = safeJsonParse          (String(r.pruned_ids_json ?? '[]'), []);
      const rejectedL0Conflicts = safeJsonParse                                                                     (
        String(r.rejected_l0_ids_json ?? '[]'),
        [],
      );
      return {
        cycleId: String(r.cycle_id),
        atTurn: Number(r.filtered_count) - cycleRows.length + idx + 1,
        rsiObservation,
        ts: String(r.created_at),
        roleId: String(r.role_id),
        audienceId: String(r.audience_id),
        fieldType: (String(r.audience_id).includes(':dm:') ? 'private_dm' : 'public_group')             ,
        result: {
          mode: String(r.mode)                                             ,
          homeostaticVector,
          fieldTension: Number(fieldTension ?? 0),
          diagnosedDeficits: Array.isArray(diagnosedDeficits) ? diagnosedDeficits : [],
          proposedCandidates: constraints.filter((c) => c.status === 'PROPOSED'),
          promotedIds,
          prunedEntries: prunedIds.map((id) => ({ constraintId: id, reason: 'cycle_pruned' })),
          rejectedL0Conflicts,
          nextConstraints: constraints,
          activeConstraintsHash: String(r.active_constraints_hash ?? ''),
          l1ShiftText: typeof l1ShiftText === 'string' ? l1ShiftText : null,
          auditNotes: [],
        },
      };
    });

    return {
      constraints,
      cycles,
      summary: {
        totalCycles: Number(cycleRows[0]?.filtered_count ?? 0),
        activeCount: constraints.filter((c) => c.status === 'ACTIVE').length,
        proposedCount: constraints.filter((c) => c.status === 'PROPOSED').length,
        prunedCount: constraints.filter((c) => c.status === 'PRUNED').length,
        rejectedL0Count: constraints.filter((c) => c.status === 'REJECTED_L0_CONFLICT').length,
      },
    };
  }

          queryGovernanceSnapshots(params                 )                            {
    const db = this.runtime.storage.connection;
    const roleId = params.get('roleId')?.trim();
    const limit = Math.max(1, Math.min(200, Number(params.get('limit') ?? 50) || 50));
    let sql = 'SELECT * FROM governance_snapshots WHERE 1 = 1';
    const args            = [];
    if (roleId && roleId !== 'ALL') {
      sql += ' AND role_id = ?';
      args.push(roleId);
    }
    sql += ' ORDER BY author_effective_at DESC LIMIT ?';
    args.push(limit);
    const rows = db.prepare(sql).all(...(args         ))                             ;
    return rows.map(mapGovernanceSnapshotRow);
  }

          queryGovernanceObservations(params                 ) {
    const db = this.runtime.storage.connection;
    const roleId = params.get('roleId')?.trim();
    const audienceId = params.get('audienceId')?.trim();
    const limit = Math.max(1, Math.min(200, Number(params.get('limit') ?? 100) || 100));

    let sql = 'SELECT * FROM channel_observations WHERE 1 = 1';
    const args            = [];
    if (roleId && roleId !== 'ALL') {
      sql += ' AND role_id = ?';
      args.push(roleId);
    }
    if (audienceId && audienceId !== 'ALL') {
      sql += ' AND audience_id = ?';
      args.push(audienceId);
    }
    sql += ' ORDER BY julianday(occurred_at) DESC LIMIT ?';
    args.push(limit);

    const obsRows = db.prepare(sql).all(...(args         ))                             ;
    const observations = obsRows.map(mapChannelObservationRow);
    const snapshots = this.queryGovernanceSnapshots(params);
    const telemetry = this.runtime.storage.domain.listTurnTelemetry({
      roleId: roleId && roleId !== 'ALL' ? roleId : undefined,
      audienceId: audienceId && audienceId !== 'ALL' ? audienceId : undefined,
      limit: 60,
    });

    const decisionRows = telemetry.filter((t) => t.decisionBackend !== null);
    const workerRows = telemetry.filter((t) => t.workerTicketId !== null);

    return {
      observations,
      p6Summary: {
        total: observations.length,
        openObserved: observations.filter((o) => o.missingnessClass === 'OPEN_OBSERVED').length,
        structuralMissing: observations.filter((o) => o.missingnessClass === 'STRUCTURAL_MISSING').length,
        silentUndatedShifts: snapshots.filter((s) => s.isSilentUndatedShift).length,
      },
      telemetry,
      telemetrySummary: {
        totalRows: telemetry.length,
        decisionCalls: decisionRows.length,
        decisionAvgMs:
          decisionRows.length > 0
            ? Math.round(decisionRows.reduce((s, r) => s + (r.decisionMs ?? 0), 0) / decisionRows.length)
            : 0,
        workerRuns: workerRows.length,
        workerReasoningTokens: workerRows.reduce((s, r) => s + (r.workerReasoningTokens ?? 0), 0),
        workerAvgMs:
          workerRows.length > 0
            ? Math.round(workerRows.reduce((s, r) => s + (r.workerDurationMs ?? 0), 0) / workerRows.length)
            : 0,
      },
    };
  }

          queryContextReport()                      {
    const liveSession = this.getLatestSession?.();
    if (liveSession && readDshSessionEvents(liveSession).length > 0) {
      return this.runtime.inspectSessionContext(liveSession);
    }
    if (this.lastInspectedContext) {
      return this.lastInspectedContext;
    }
    // Synthesize baseline context report from active L0 + mounted tools + turn_telemetry
    const syntheticEvents            = [];
    if (this.runtime.activeL0Text) {
      syntheticEvents.push({
        seq: 1,
        type: 'request/header',
        data: {
          header: {
            system: this.runtime.activeL0Text,
            tools: [
              { name: 'recall_read', description: 'Chain-of-Recall read tool' },
              { name: 'recall_long_term_memory', description: 'Active dual-route long-term memory recall' },
              { name: 'read_memory_evidence', description: 'Deep-read live atoms and raw memory sources' },
              { name: 'memorize_long_term_memory', description: 'Explicit typed long-term memory write' },
              { name: 'forget_long_term_memory', description: 'Scoped forget or restorable archive' },
              { name: 'update_user_profile', description: 'Structured versioned user profile update' },
              { name: 'run_distilled_skill', description: 'Execute sandbox-verified Tier-3 distilled skill' },
              { name: 'group_skip', description: 'Quiet listening skip tool' },
              { name: 'dispatch_task', description: 'Background companion-worker task dispatcher' },
            ],
          },
        },
      });
    }
    const telemetry = this.runtime.storage.domain.listTurnTelemetry({ limit: 20 });
    const report = inspectSessionEvents(syntheticEvents, {
      sessionId: telemetry[0]?.sessionId ?? 'live-runtime',
      expectedL0Text: this.runtime.activeL0Text || null,
    });
    const outTok = telemetry.reduce((s, r) => s + (r.outputTokens ?? 0), 0);
    const reasTok = telemetry.reduce((s, r) => s + (r.reasoningTokens ?? 0), 0);
    return {
      ...report,
      providerUsage: {
        ...report.providerUsage,
        reportedSteps: Math.max(report.providerUsage.reportedSteps, telemetry.length),
        outputTokens: Math.max(report.providerUsage.outputTokens, outTok),
        reasoningTokens: Math.max(report.providerUsage.reasoningTokens, reasTok),
      },
    };
  }

          async querySnaGraph(params                 ) {
    const db = this.runtime.storage.connection;
    const roleId = this.defaultRoleId(params);
    const audienceId = params.get('audienceId')?.trim() || 'all_audiences';

    const filter = audienceId === 'all_audiences' ? null : audienceId;
    // Observations here are exchanges with the role, not inferred member-to-member ties.
    const persons = db.prepare(
      "SELECT o.person_id, p.canonical_name, count(*) AS n, " +
      "avg(json_extract(t.sidecar_trace_json,'$.scp.symbolicCompetitionIndex')) AS competition, " +
      "max(json_extract(t.sidecar_trace_json,'$.recursiveObs.pK')) AS peak, " +
      "count(json_extract(t.sidecar_trace_json,'$.scp.symbolicCompetitionIndex')) AS samples, " +
      "avg(json_extract(t.sidecar_trace_json,'$.signals.effectiveness.adverseHostility')) AS hostility, " +
      "sum(json_extract(o.notes_json,'$.actKind')='direct_reply') AS mentions, " +
      "sum(json_extract(o.notes_json,'$.actKind')='interjection') AS interjections " +
      "FROM channel_observations o JOIN persons p ON p.person_id=o.person_id " +
      "LEFT JOIN turn_telemetry t ON t.trace_id=CASE WHEN json_valid(o.notes_json) THEN json_extract(o.notes_json,'$.generationTraceId') END " +
      "AND t.role_id=o.role_id AND t.audience_id=o.audience_id AND t.session_id=o.session_id " +
      "WHERE o.role_id=? AND (? IS NULL OR o.audience_id=?) AND o.outcome_code='DELIVERED_OK' AND json_valid(o.notes_json) " +
      "AND ((o.audience_id NOT LIKE 'im:%' AND json_extract(o.notes_json,'$.source') IS NULL) OR " +
      "(json_valid(t.sidecar_trace_json) AND json_extract(o.notes_json,'$.source')='companion_bridge_v1' " +
      "AND julianday(t.created_at)<=julianday(o.occurred_at) AND json_extract(o.notes_json,'$.interrupted')=0 " +
      "AND json_extract(o.notes_json,'$.deliveredCount')>0 AND json_extract(o.notes_json,'$.deliveredCount')=json_extract(o.notes_json,'$.totalCount'))) " +
      "GROUP BY o.person_id ORDER BY n DESC, o.person_id LIMIT 24").all(roleId,filter,filter);
    const totalInteractions = persons.reduce((n,p)=>n+Number(p.n),0);
    const mentions = persons.reduce((n,p)=>n+Number(p.mentions),0);
    const observed = persons.filter(p=>p.competition!=null);
    const competition = observed.length ? observed.reduce((n,p)=>n+Number(p.competition)*Number(p.samples),0)
      /observed.reduce((n,p)=>n+Number(p.samples),0) : null;
    const peaks = persons.filter(p=>p.peak!=null).map(p=>Number(p.peak));
    const peak = peaks.length ? Math.max(...peaks) : null;
    const nodes                                 = [
      {
        id: roleId,
        label: roleId,
        role: 'ai_agent',
        roleBadge: this.runtime.guardrailMode === 'suspended_research' ? 'AI · RESEARCH' : 'AI · GUARDED',
        weight: 1.0,
        centrality: persons.length ? 1 : 0,
        turnCount: totalInteractions, mentionCount:mentions, meanKappaComp:competition,maxPK:peak,
        meanHostility:0,audienceGaze:0,
        fieldAffinity: 'dual_public_dm',
      },
    ];

    const edges                                 = [];
    for (const p of persons) {
      const interactions = Number(p.n);
      const hostility = p.hostility == null ? null : Number(p.hostility);
      const weight = interactions / Math.max(1,totalInteractions);
      nodes.push({
        id: p.person_id,
        label: p.canonical_name || p.person_id,
        role: 'human_casual',roleBadge:'HUMAN · ACTIVE',weight,centrality:1/Math.max(1,persons.length),
        turnCount:interactions,mentionCount:Number(p.mentions),meanKappaComp:p.competition,
        maxPK:p.peak,meanHostility:hostility,audienceGaze:weight,
        fieldAffinity:audienceId.includes(':dm:')?'private_dm':'public_group',
      });
      edges.push({
        source: p.person_id,
        target: roleId,
        weight,
        tension: hostility,
        kind:'reply', label: interactions + ' confirmed replies',
      });
    }


    // Weighted Louvain community assignment across active social graph nodes
    const louvainMap = computeWeightedLouvainCommunities(
      nodes.map((n) => String(n.id)),
      edges.map((e) => ({
        source: String(e.source),
        target: String(e.target),
        weight: Number(e.weight ?? 1),
      })),
    );
    const enrichedNodes = nodes.map((n) => {
      const cid = louvainMap.get(String(n.id)) ?? 0;
      return {
        ...n,
        community: cid,
        communityLabel: `C${cid}`,
      };
    });
    const communityCount = new Set(Array.from(louvainMap.values())).size;

    return {
      meta: {
        audienceId,
        totalInteractions,
        source:'confirmed_role_replies', scope:filter ?? 'role', maxMembers:24,
        missingMetrics:persons.filter(p=>p.peak==null || p.competition==null).length,
        meanSymbolicCompetition:competition,peakTensionTurn:null,communityCohesion:null,
        centralityMethod:'degree_on_role_reply_graph',memberToMemberEdges:false,
        aiInterjectionRatio:persons.reduce((n,p)=>n+Number(p.interjections),0)/Math.max(1,totalInteractions),
        communityCount,
      },
      nodes: enrichedNodes,
      edges,
      peerRooms: readGroupInteractions(this.runtime.storage, roleId, filter),
    };
  }

          queryTickets(params                 ) {
    const db = this.runtime.storage.connection;
    const roleId = params.get('roleId')?.trim();
    const audienceId = params.get('audienceId')?.trim();
    const status = params.get('status')?.trim()                                       ;
    const limit = Math.max(1, Math.min(100, Number(params.get('limit') ?? 40) || 40));

    if (roleId && roleId !== 'ALL') {
      return this.runtime.tickets.listTickets({
        roleId,
        audienceId: audienceId && audienceId !== 'ALL' ? audienceId : undefined,
        statuses: status && status !== ('ALL'       ) ? [status] : undefined,
        limit,
      });
    }

    let sql = 'SELECT * FROM engineering_tickets WHERE 1 = 1';
    const args            = [];
    if (audienceId && audienceId !== 'ALL') {
      sql += ' AND audience_id = ?';
      args.push(audienceId);
    }
    if (status && status !== ('ALL'       )) {
      sql += ' AND status = ?';
      args.push(status);
    }
    sql += ' ORDER BY created_at DESC LIMIT ?';
    args.push(limit);
    const rows = db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => ({
      ticketId: String(r.ticket_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      sessionId: String(r.session_id),
      title: String(r.title),
      brief: String(r.brief),
      taskKind: String(r.task_kind)                       ,
      status: String(r.status)                           ,
      workerProfile: String(r.worker_profile ?? 'companion-worker'),
      reasoningEffort: String(r.reasoning_effort ?? 'high')                   ,
      attachBillionContext: Number(r.attach_billion_context ?? 1) === 1,
      notifyProactively: Number(r.notify_proactively ?? 0) === 1,
      progressPct: Number(r.progress_pct ?? 0),
      progressSummary: String(r.progress_summary ?? ''),
      resultSummary: r.result_summary == null ? null : String(r.result_summary),
      resultArtifactRef: r.result_artifact_ref == null ? null : String(r.result_artifact_ref),
      errorText: r.error_text == null ? null : String(r.error_text),
      workerDurationMs: r.worker_duration_ms == null ? null : Number(r.worker_duration_ms),
      workerReasoningTokens: r.worker_reasoning_tokens == null ? null : Number(r.worker_reasoning_tokens),
      workerOutputTokens: r.worker_output_tokens == null ? null : Number(r.worker_output_tokens),
      createdAt: String(r.created_at),
      startedAt: r.started_at == null ? null : String(r.started_at),
      updatedAt: String(r.updated_at),
      completedAt: r.completed_at == null ? null : String(r.completed_at),
    }));
  }

          queryConfig(params                 ) {
    this.runtime.syncLiveConfig();
    const roleId = this.defaultRoleId(params);
    const fieldType = (params.get('fieldType')?.trim() || 'private_dm')             ;
    const audienceId = params.get('audienceId')?.trim() || undefined;
    const sessionId = params.get('sessionId')?.trim() || undefined;

    const resolved = this.runtime.multiRoleConfig.resolve({
      roleId,
      fieldType,
      audienceId,
      sessionId,
    });
    const liveCfg = this.runtime.config;

    return {
      roleId: liveCfg.roleId ?? roleId,
      fieldType,
      experiment: this.runtime.experimentConfig,
      effective: resolved.settings,
      provenance: resolved.provenance,
      revisions: resolved.revisions,
      llmRoute: liveCfg.llmRoute ?? null,
      decision: {
        enabled: liveCfg.decision?.enabled ?? true,
        backend: this.runtime.experimentConfig.decisionBackend ?? liveCfg.decision?.backend ?? 'dsh_llm',
        httpProtocol:
          this.runtime.experimentConfig.decisionHttpProtocol ?? liveCfg.decision?.httpProtocol ?? 'auto',
        fallbackToDshOnError:
          this.runtime.experimentConfig.decisionFallbackToDsh ?? liveCfg.decision?.fallbackToDshOnError ?? true,
        dshProvider: liveCfg.decision?.dshProvider ?? null,
        dshModel: liveCfg.decision?.dshModel ?? null,
        provider: liveCfg.decision?.provider ?? null,
        model: liveCfg.decision?.model ?? null,
        groupReplyThreshold:
          this.runtime.experimentConfig.decisionGroupThreshold ?? liveCfg.decision?.groupReplyThreshold ?? 0.6,
        debounceCompleteThreshold:
          this.runtime.experimentConfig.decisionDebounceThreshold ??
          liveCfg.decision?.debounceCompleteThreshold ??
          0.65,
        maxTokens: this.runtime.experimentConfig.decisionMaxTokens ?? liveCfg.decision?.maxTokens ?? 48,
        timeoutMs: liveCfg.decision?.timeoutMs ?? 1200,
        endpointUrl: this.runtime.experimentConfig.decisionEndpointUrl || liveCfg.decision?.endpointUrl || null,
        apiKeyConfigured: Boolean(
          liveCfg.decision?.apiKey ||
            (liveCfg.decision?.apiKeyEnv ? process.env[liveCfg.decision.apiKeyEnv] : undefined),
        ),
        apiKeyEnv: liveCfg.decision?.apiKeyEnv ?? null,
        onnxModelPath: liveCfg.decision?.onnxModelPath ?? null,
      },
      embeddings: {
        protocol: liveCfg.embeddings?.protocol ?? 'auto',
        baseUrl: liveCfg.embeddings?.baseUrl ?? null,
        model: liveCfg.embeddings?.model ?? this.runtime.embedder.modelId,
        activeModelId: this.runtime.embedder.modelId,
        outputDims: liveCfg.embeddings?.outputDims ?? 0,
        timeoutMs: liveCfg.embeddings?.timeoutMs ?? 8000,
        localDims: liveCfg.embeddings?.localDims ?? 128,
        apiKeyConfigured: Boolean(
          liveCfg.embeddings?.apiKey ||
            (liveCfg.embeddings?.apiKeyEnv ? process.env[liveCfg.embeddings.apiKeyEnv] : undefined),
        ),
        apiKeyEnv: liveCfg.embeddings?.apiKeyEnv ?? null,
      },
      l0Persona: {
        roleName: liveCfg.l0Persona?.roleName ?? null,
        personaBrief: liveCfg.l0Persona?.personaBrief ?? null,
        sampleUtterances: liveCfg.l0Persona?.sampleUtterances ?? [],
        autoCompileViaLlm: Boolean(liveCfg.l0Persona?.autoCompileViaLlm),
      },
      debounce: liveCfg.debounce ?? null,
      fastGate: liveCfg.fastGate ?? null,
      sidecar: {
        enabled: liveCfg.sidecar.enabled,
        budgetMs: liveCfg.sidecar.budgetMs,
        status: this.runtime.sidecarStatus,
      },
      apiServer: this.boundAddress
        ? {
            host: this.boundAddress.host,
            port: this.boundAddress.port,
            authRequired: this.boundAddress.authRequired,
          }
        : null,
    };
  }

          applyVolatilePatch(body                         )                           {
    const cur = this.runtime.experimentConfig;
    const patch                          = {};

    if (typeof body.scpMode === 'string') patch.scpMode = body.scpMode;
    if (typeof body.temporalMode === 'string') patch.temporalMode = body.temporalMode;
    if (typeof body.transparencyLevel === 'string') patch.transparencyLevel = body.transparencyLevel;
    if (typeof body.l1Transport === 'string') patch.l1Transport = body.l1Transport;
    if (typeof body.cueCleanupMode === 'string') patch.cueCleanupMode = body.cueCleanupMode;
    if (typeof body.evolutionMode === 'string') patch.evolutionMode = body.evolutionMode;
    if (typeof body.maxCueChars === 'number' && Number.isFinite(body.maxCueChars)) {
      patch.maxCueChars = Math.max(120, Math.min(2000, Math.round(body.maxCueChars)));
    }
    if (typeof body.idleFoldMinutes === 'number' && Number.isFinite(body.idleFoldMinutes)) {
      patch.idleFoldMinutes = Math.max(1, Math.min(240, Math.round(body.idleFoldMinutes)));
    }
    if (typeof body.sidecarBudgetMs === 'number' && Number.isFinite(body.sidecarBudgetMs)) {
      patch.sidecarBudgetMs = Math.max(50, Math.min(5000, Math.round(body.sidecarBudgetMs)));
    }
    if (typeof body.guardrailMode === 'string' && VALID_GUARDRAIL_MODES.has(body.guardrailMode                 )) {
      patch.guardrailMode = body.guardrailMode;
    }
    if (typeof body.strictPrivacyIsolation === 'boolean') {
      patch.strictPrivacyIsolation = body.strictPrivacyIsolation;
    }
    if (body.reasoningEffort === null || body.reasoningEffort === 'none' || body.reasoningEffort === 'off') {
      patch.reasoningEffort = null;
    } else if (
      typeof body.reasoningEffort === 'string' &&
      VALID_EFFORTS.has(body.reasoningEffort                   )
    ) {
      patch.reasoningEffort = body.reasoningEffort;
    }
    if (typeof body.highThinkingMaxTokensFloor === 'number' && Number.isFinite(body.highThinkingMaxTokensFloor)) {
      patch.highThinkingMaxTokensFloor = Math.max(1024, Math.min(65536, Math.round(body.highThinkingMaxTokensFloor)));
    }
    if (
      typeof body.decisionBackend === 'string' &&
      VALID_DECISION_BACKENDS.has(body.decisionBackend                       )
    ) {
      patch.decisionBackend = body.decisionBackend;
    }
    if (typeof body.decisionGroupThreshold === 'number' && Number.isFinite(body.decisionGroupThreshold)) {
      patch.decisionGroupThreshold = Math.max(0, Math.min(1, body.decisionGroupThreshold));
    }
    if (typeof body.decisionDebounceThreshold === 'number' && Number.isFinite(body.decisionDebounceThreshold)) {
      patch.decisionDebounceThreshold = Math.max(0, Math.min(1, body.decisionDebounceThreshold));
    }
    if (typeof body.decisionMaxTokens === 'number' && Number.isFinite(body.decisionMaxTokens)) {
      patch.decisionMaxTokens = Math.max(32, Math.min(128, Math.round(body.decisionMaxTokens)));
    }
    if (typeof body.decisionEndpointUrl === 'string') {
      patch.decisionEndpointUrl = body.decisionEndpointUrl.trim();
    }
    if (typeof body.channelMemoryEnabled === 'boolean') {
      patch.channelMemoryEnabled = body.channelMemoryEnabled;
    }
    if (typeof body.minUserSlots === 'number' && Number.isFinite(body.minUserSlots)) {
      patch.minUserSlots = Math.max(0, Math.min(10, Math.floor(body.minUserSlots)));
    }
    if (typeof body.minChannelSlots === 'number' && Number.isFinite(body.minChannelSlots)) {
      patch.minChannelSlots = Math.max(0, Math.min(10, Math.floor(body.minChannelSlots)));
    }
    if (typeof body.mmrLambda === 'number' && Number.isFinite(body.mmrLambda)) {
      patch.mmrLambda = Math.max(0.1, Math.min(1.0, Number(body.mmrLambda.toFixed(2))));
    }
    if (typeof body.dynamicRouteWeighting === 'boolean') {
      patch.dynamicRouteWeighting = body.dynamicRouteWeighting;
    }
    if (typeof body.recallTraceEnabled === 'boolean') {
      patch.recallTraceEnabled = body.recallTraceEnabled;
    }

    this.runtime.updateVolatileExperiment(patch                                     );
    return { ...cur, ...this.runtime.experimentConfig };
  }

          async routeApi(
    method        ,
    pathname        ,
    params                 ,
    req                 ,
    res                ,
  )                {
    if (method === 'GET' && pathname === '/api/companion/session-snapshot') {
      const sessionId = params.get('sessionId')?.trim();
      if (!sessionId) {
        this.sendJson(res, 400, { error: 'bad_request', message: 'sessionId query parameter is required' });
        return;
      }
      this.sendJson(res, 200, this.runtime.getSessionCompanionSnapshot(sessionId));
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/overview') {
      await this.runtime.probeSidecarHealth(500);
      const roleId = this.defaultRoleId(params);
      const health = this.buildHealthPayload();
      const roles = this.queryRoles();
      const l0 = this.queryL0(roleId);
      const memories = this.queryMemories(params);
      const recallEdges = this.queryRecallEdges(params);
      const conflicts = this.queryConflicts(params);
      const factAtoms = this.runtime.storage.living.listFactAtoms({
        roleId: params.get('roleId')?.trim() || undefined,
        audienceId: params.get('audienceId')?.trim() || undefined,
        limit: 200,
      });
      const profiles = this.runtime.profiles.listProfiles({
        roleId: params.get('roleId')?.trim() || undefined,
        audienceId: params.get('audienceId')?.trim() || undefined,
        limit: 50,
      });
      const recallTraces = this.runtime.storage.living.listRecallTraces({
        roleId: params.get('roleId')?.trim() || undefined,
        audienceId: params.get('audienceId')?.trim() || undefined,
        limit: 40,
      });
      const archivedCount = memories.filter((m) => Boolean(m.archivedAt) || m.status === 'aged').length;
      const evolution = this.queryEvolution(params);
      const governanceSnapshots = this.queryGovernanceSnapshots(params);
      const governanceObs = this.queryGovernanceObservations(params);
      const contextReport = this.queryContextReport();
      const snaGraph = await this.querySnaGraph(params);
      const tickets = this.queryTickets(params);
      const config = this.queryConfig(params);
      const cognitiveSummary = this.queryCognitiveSummary(params);
      this.sendJson(res, 200, {
        health,
        roles,
        l0,
        memories,
        factAtoms,
        profiles,
        recallTraces,
        archivedCount,
        recallEdges,
        conflicts,
        evolution,
        governanceSnapshots,
        observations: governanceObs.observations,
        p6Summary: governanceObs.p6Summary,
        telemetry: governanceObs.telemetry,
        telemetrySummary: governanceObs.telemetrySummary,
        contextReport,
        snaGraph,
        tickets,
        config,
        cognitiveSummary,
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/roles') {
      this.sendJson(res, 200, this.queryRoles());
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/l0') {
      this.sendJson(res, 200, this.queryL0(this.defaultRoleId(params)));
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/memories') {
      this.sendJson(res, 200, this.queryMemories(params));
      return;
    }

    const memSourcesMatch = /^\/api\/companion\/memories\/([^/]+)\/sources$/.exec(pathname);
    if (memSourcesMatch && method === 'GET') {
      const memId = decodeURIComponent(memSourcesMatch[1]);
      this.sendJson(res, 200, this.runtime.storage.living.getMemorySources(memId));
      return;
    }

    const memArchiveMatch = /^\/api\/companion\/memories\/([^/]+)\/(archive|restore)$/.exec(pathname);
    if (memArchiveMatch && method === 'POST') {
      const memId = decodeURIComponent(memArchiveMatch[1]);
      const op = memArchiveMatch[2];
      const nowIso = new Date().toISOString();
      const body = await this.readJsonBody(req);
      const ok =
        op === 'archive'
          ? this.runtime.storage.living.archiveMemory(
              memId,
              typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : 'webui_manual_archive',
              nowIso,
            )
          : this.runtime.storage.living.restoreArchivedMemory(memId, nowIso);
      if (!ok) {
        this.sendJson(res, 404, { error: 'memory_not_found' });
        return;
      }
      const updatedRow = this.runtime.storage.getMemoryById(memId);
      this.sendJson(res, 200, {
        ok: true,
        action: op,
        memory: updatedRow ? mapMemoryRow(updatedRow) : null,
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/atoms') {
      const statusParam = params.get('status')?.trim();
      const typeParam = params.get('atomType')?.trim();
      const atoms = this.runtime.storage.living.listFactAtoms({
        roleId: params.get('roleId')?.trim() || undefined,
        audienceId: params.get('audienceId')?.trim() || undefined,
        parentMemId: params.get('parentMemId')?.trim() || undefined,
        statuses: statusParam && statusParam !== 'ALL' ? [statusParam                  ] : undefined,
        atomTypes: typeParam && typeParam !== 'ALL' ? [typeParam                ] : undefined,
        limit: Number(params.get('limit') ?? 200) || 200,
      });
      this.sendJson(res, 200, atoms);
      return;
    }

    if (method === 'POST' && pathname === '/api/companion/atoms/maintain') {
      const body = await this.readJsonBody(req);
      const nowIso = typeof body.nowIso === 'string' && body.nowIso.trim() ? body.nowIso.trim() : new Date().toISOString();
      const result = this.runtime.storage.living.runAtomLifecycle(nowIso, {
        forgetDelayDays: typeof body.forgetDelayDays === 'number' ? body.forgetDelayDays : undefined,
        purgeDelayDays: typeof body.purgeDelayDays === 'number' ? body.purgeDelayDays : undefined,
      });
      const atoms = this.runtime.storage.living.listFactAtoms({ limit: 200 });
      this.sendJson(res, 200, { result, atoms });
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/profiles') {
      const profiles = this.runtime.profiles.listProfiles({
        roleId: params.get('roleId')?.trim() || undefined,
        audienceId: params.get('audienceId')?.trim() || undefined,
        limit: Number(params.get('limit') ?? 50) || 50,
      });
      this.sendJson(res, 200, profiles);
      return;
    }

    const profileHistoryMatch = /^\/api\/companion\/profiles\/([^/]+)\/history$/.exec(pathname);
    if (profileHistoryMatch && method === 'GET') {
      const profileId = decodeURIComponent(profileHistoryMatch[1]);
      const limit = Number(params.get('limit') ?? 30) || 30;
      this.sendJson(res, 200, this.runtime.profiles.getProfileHistory(profileId, limit));
      return;
    }

    const profilePendingMatch = /^\/api\/companion\/profiles\/([^/]+)\/pending\/(\d+)\/decide$/.exec(pathname);
    if (profilePendingMatch && method === 'POST') {
      const profileId = decodeURIComponent(profilePendingMatch[1]);
      const idx = Number(profilePendingMatch[2]);
      const body = await this.readJsonBody(req);
      const decision = body.decision === 'approve' ? 'approve' : body.decision === 'reject' ? 'reject' : null;
      if (!decision) {
        this.sendJson(res, 400, { error: 'invalid_decision', message: 'decision must be approve or reject' });
        return;
      }
      const updated = this.runtime.profiles.decidePending(profileId, idx, decision, new Date().toISOString());
      if (!updated) {
        this.sendJson(res, 404, { error: 'profile_or_pending_item_not_found' });
        return;
      }
      this.sendJson(res, 200, updated);
      return;
    }

    const profileEditMatch = /^\/api\/companion\/profiles\/([^/]+)$/.exec(pathname);
    if (profileEditMatch && method === 'PATCH') {
      const profileId = decodeURIComponent(profileEditMatch[1]);
      const body = await this.readJsonBody(req);
      if (!body.profile || typeof body.profile !== 'object') {
        this.sendJson(res, 400, { error: 'profile_object_required' });
        return;
      }
      const updated = this.runtime.profiles.updateManual(
        profileId,
        body.profile                   ,
        typeof body.changeSummary === 'string' ? body.changeSummary : 'webui_manual_edit',
        new Date().toISOString(),
      );
      if (!updated) {
        this.sendJson(res, 404, { error: 'profile_not_found' });
        return;
      }
      this.sendJson(res, 200, updated);
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/recall-traces') {
      const traces = this.runtime.storage.living.listRecallTraces({
        roleId: params.get('roleId')?.trim() || undefined,
        audienceId: params.get('audienceId')?.trim() || undefined,
        limit: Number(params.get('limit') ?? 50) || 50,
      });
      this.sendJson(res, 200, traces);
      return;
    }

    if (method === 'POST' && pathname === '/api/companion/maintenance/decay') {
      const body = await this.readJsonBody(req);
      const nowIso = typeof body.nowIso === 'string' && body.nowIso.trim() ? body.nowIso.trim() : new Date().toISOString();
      const decay = this.runtime.storage.living.applyMissedDaysDecay(nowIso, {
        forceDays: typeof body.forceDays === 'number' ? body.forceDays : undefined,
      });
      const atoms = this.runtime.storage.living.runAtomLifecycle(nowIso);
      this.sendJson(res, 200, { decay, atoms });
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/recall-edges') {
      this.sendJson(res, 200, this.queryRecallEdges(params));
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/conflicts') {
      this.sendJson(res, 200, this.queryConflicts(params));
      return;
    }

    const conflictMatch = /^\/api\/companion\/conflicts\/([^/]+?)(?:\/resolve)?$/.exec(pathname);
    if (conflictMatch && (method === 'PATCH' || method === 'POST')) {
      const conflictId = decodeURIComponent(conflictMatch[1]);
      const body = await this.readJsonBody(req);
      const rawDecision = String(body.decision ?? body.status ?? '').trim();
      if (!VALID_CONFLICT_STATUSES.has(rawDecision)) {
        this.sendJson(res, 400, {
          error: 'invalid_decision',
          message: 'decision/status must be one of pending | approved | both_valid | rejected',
        });
        return;
      }
      const decidedBy = String(body.decidedBy ?? 'webui_operator').trim() || 'webui_operator';
      const updated = this.resolveConflictTransaction(
        conflictId,
        rawDecision                                                      ,
        decidedBy,
      );
      this.sendJson(res, 200, updated);
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/evolution') {
      this.sendJson(res, 200, this.queryEvolution(params));
      return;
    }

    const evolutionMatch = /^\/api\/companion\/evolution\/([^/]+)\/status$/.exec(pathname);
    if (evolutionMatch && (method === 'POST' || method === 'PATCH')) {
      const constraintId = decodeURIComponent(evolutionMatch[1]);
      const body = await this.readJsonBody(req);
      const nextStatus = String(body.status ?? '').trim()                           ;
      if (!VALID_CONSTRAINT_STATUSES.has(nextStatus)) {
        this.sendJson(res, 400, { error: 'invalid_status' });
        return;
      }
      const nowIso = new Date().toISOString();
      const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 240) : null;
      const updated = this.runtime.storage.atomic((db) => {
        const cur = db
          .prepare('SELECT constraint_id FROM evolved_constraints WHERE constraint_id = ?')
          .get(constraintId)                                          ;
        if (!cur?.constraint_id) {
          throw Object.assign(new Error(`Constraint not found: ${constraintId}`), { statusCode: 404 });
        }
        db.prepare(
          `UPDATE evolved_constraints
           SET status = ?,
               activated_at = CASE WHEN ? = 'ACTIVE' THEN COALESCE(activated_at, ?) ELSE activated_at END,
               pruned_at = CASE WHEN ? = 'PRUNED' THEN ? ELSE pruned_at END,
               prune_reason = CASE WHEN ? = 'PRUNED' THEN COALESCE(?, prune_reason) ELSE prune_reason END
           WHERE constraint_id = ?`,
        ).run(nextStatus, nextStatus, nowIso, nextStatus, nowIso, nextStatus, reason, constraintId);
        return db
          .prepare('SELECT * FROM evolved_constraints WHERE constraint_id = ?')
          .get(constraintId)                           ;
      });
      this.sendJson(res, 200, {
        constraintId: String(updated.constraint_id),
        status: String(updated.status),
        activatedAt: updated.activated_at == null ? null : String(updated.activated_at),
        prunedAt: updated.pruned_at == null ? null : String(updated.pruned_at),
        pruneReason: updated.prune_reason == null ? null : String(updated.prune_reason),
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/context') {
      this.sendJson(res, 200, this.queryContextReport());
      return;
    }

    if (method === 'POST' && pathname === '/api/companion/context/inspect') {
      const body = await this.readJsonBody(req);
      let events            = [];
      let sessionId                = typeof body.sessionId === 'string' ? body.sessionId : null;
      if (Array.isArray(body.events)) {
        events = body.events;
      } else if (typeof body.jsonl === 'string') {
        const lines = body.jsonl.split(/\r?\n/).filter((l) => l.trim().length > 0);
        for (let i = 0; i < lines.length; i += 1) {
          try {
            const parsed = JSON.parse(lines[i])                           ;
            if (i === 0 && typeof parsed.id === 'string' && !('seq' in parsed)) {
              if (!sessionId) sessionId = parsed.id;
              continue;
            }
            events.push(parsed);
          } catch {
            // skip malformed JSONL lines
          }
        }
      } else {
        this.sendJson(res, 400, { error: 'missing_events_or_jsonl' });
        return;
      }
      const report = inspectSessionEvents(events, {
        sessionId,
        expectedL0Text: this.runtime.activeL0Text || null,
      });
      this.lastInspectedContext = report;
      this.sendJson(res, 200, report);
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/governance/snapshots') {
      this.sendJson(res, 200, this.queryGovernanceSnapshots(params));
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/governance/observations') {
      this.sendJson(res, 200, this.queryGovernanceObservations(params));
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/experiments') {
      const rows = this.runtime.storage.connection
        .prepare('SELECT run_id, name, status, started_at FROM experiment_runs ORDER BY started_at DESC LIMIT 50')
        .all()                             ;
      this.sendJson(
        res,
        200,
        rows.map((r) => ({
          runId: String(r.run_id),
          name: String(r.name),
          status: String(r.status),
          createdAt: String(r.started_at),
        })),
      );
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/sna') {
      this.sendJson(res, 200, await this.querySnaGraph(params));
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/tickets') {
      this.sendJson(res, 200, this.queryTickets(params));
      return;
    }

    if (method === 'POST' && pathname === '/api/companion/tickets') {
      const body = await this.readJsonBody(req);
      const title = String(body.title ?? '').trim();
      const brief = String(body.brief ?? '').trim();
      if (!title || !brief) {
        this.sendJson(res, 400, { error: 'title_and_brief_required' });
        return;
      }
      const roleId = String(body.roleId ?? this.defaultRoleId(params)).trim();
      const audienceId = String(body.audienceId ?? 'aud_webui_console').trim();
      const sessionId = String(body.sessionId ?? 'sess_webui_console').trim();
      const taskKind = VALID_TASK_KINDS.has(body.taskKind                       )
        ? (body.taskKind                       )
        : 'coding';
      const reasoningEffort = VALID_EFFORTS.has(body.reasoningEffort                   )
        ? (body.reasoningEffort                   )
        : 'high';
      const ticket = this.runtime.tickets.dispatch({
        roleId,
        audienceId,
        sessionId,
        title,
        brief,
        taskKind,
        workerProfile: typeof body.workerProfile === 'string' ? body.workerProfile : 'companion-worker',
        reasoningEffort,
        attachBillionContext: body.attachBillionContext !== false,
        notifyProactively: Boolean(body.notifyProactively),
      });
      this.sendJson(res, 201, ticket);
      return;
    }

    if (method === 'POST' && pathname === '/api/companion/tickets/flush') {
      const processed = await this.runtime.tickets.flushDue();
      const tickets = this.queryTickets(params);
      this.sendJson(res, 200, { processed, tickets });
      return;
    }

    const cancelTicketMatch = /^\/api\/companion\/tickets\/([^/]+)\/cancel$/.exec(pathname);
    if (cancelTicketMatch && method === 'POST') {
      const ticketId = decodeURIComponent(cancelTicketMatch[1]);
      const body = await this.readJsonBody(req);
      const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : 'cancelled_via_webui';
      const updated = this.runtime.tickets.cancel(ticketId, reason);
      if (!updated) {
        this.sendJson(res, 404, { error: 'ticket_not_found' });
        return;
      }
      this.sendJson(res, 200, updated);
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/config') {
      this.sendJson(res, 200, this.queryConfig(params));
      return;
    }

    if ((method === 'PATCH' && pathname === '/api/companion/config') || (method === 'PUT' && pathname === '/api/companion/config/experiment')) {
      const body = await this.readJsonBody(req);
      const expBody =
        body.experiment && typeof body.experiment === 'object'
          ? (body.experiment                           )
          : body;
      const updatedExp = this.applyVolatilePatch(expBody);

      // Optional simultaneous layer routing / settings update (single-writer atomic)
      if (body.layerPatch && typeof body.layerPatch === 'object') {
        const layerKind = VALID_LAYER_KINDS.has(body.layerKind                   )
          ? (body.layerKind                   )
          : 'role';
        const roleId = typeof body.roleId === 'string' && body.roleId.trim() ? body.roleId.trim() : this.defaultRoleId(params);
        const scopeKey = typeof body.scopeKey === 'string' && body.scopeKey.trim() ? body.scopeKey.trim() : roleId;
        this.runtime.multiRoleConfig.setLayerOverride({
          layerKind,
          scopeKey,
          patch: body.layerPatch                       ,
          roleIdForNotice: roleId,
        });
      }

      if (pathname === '/api/companion/config/experiment') {
        this.sendJson(res, 200, updatedExp);
      } else {
        this.sendJson(res, 200, this.queryConfig(params));
      }
      return;
    }

    if ((method === 'PATCH' || method === 'PUT') && pathname === '/api/companion/config/layers') {
      const body = await this.readJsonBody(req);
      if (body.blockName === 'im_trial_v1') {
        this.sendJson(res, 400, { error: 'reserved_trial_block' });
        return;
      }
      const layerKind = String(body.layerKind ?? 'role')                   ;
      if (!VALID_LAYER_KINDS.has(layerKind)) {
        this.sendJson(res, 400, { error: 'invalid_layer_kind' });
        return;
      }
      const roleId = typeof body.roleId === 'string' && body.roleId.trim() ? body.roleId.trim() : this.defaultRoleId(params);
      const scopeKey =
        typeof body.scopeKey === 'string' && body.scopeKey.trim()
          ? body.scopeKey.trim()
          : layerKind === 'installation'
            ? 'global'
            : roleId;
      const patch = (body.patch && typeof body.patch === 'object' ? body.patch : {})                       ;
      const saved = this.runtime.multiRoleConfig.setLayerOverride({
        layerKind,
        scopeKey,
        patch,
        blockName: typeof body.blockName === 'string' ? body.blockName : 'default',
        expectedRevision: typeof body.expectedRevision === 'number' ? body.expectedRevision : undefined,
        roleIdForNotice: roleId,
      });
      this.sendJson(res, 200, {
        ...saved,
        config: this.queryConfig(params),
      });
      return;
    }

    // Living Cognitive Engine (v0.3.0) Read-Only RSI & 3-Tier Distillation Endpoints
    if (method === 'GET' && pathname === '/api/companion/rsi/state') {
      this.sendJson(res, 200, this.queryRsiState(params));
      return;
    }

    if (method === 'GET' && (pathname === '/api/companion/rsi/map-elites' || pathname === '/api/companion/rsi/elites')) {
      const statusRaw = params.get('status')?.trim();
      const elites = this.runtime.storage.cognitive.listMapElites({
        roleId: params.get('roleId')?.trim() || undefined,
        audienceId: params.get('audienceId')?.trim() || undefined,
        status: statusRaw && statusRaw !== 'ALL' ? (statusRaw                   ) : undefined,
        limit: Number(params.get('limit') ?? 80) || 80,
      });
      this.sendJson(res, 200, elites);
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/cognitive/user-models') {
      const models = this.runtime.storage.cognitive.listUserModels({
        roleId: params.get('roleId')?.trim() || undefined,
        audienceId: params.get('audienceId')?.trim() || undefined,
        limit: Number(params.get('limit') ?? 50) || 50,
      });
      this.sendJson(res, 200, models);
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/cognitive/crystals') {
      const statusRaw = params.get('status')?.trim();
      const kindRaw = params.get('kind')?.trim();
      const crystals = this.runtime.storage.cognitive.listConceptCrystals({
        roleId: params.get('roleId')?.trim() || undefined,
        audienceId: params.get('audienceId')?.trim() || undefined,
        status:
          statusRaw && statusRaw !== 'ALL'
            ? (statusRaw                                                     )
            : undefined,
        kind: kindRaw && kindRaw !== 'ALL' ? (kindRaw                      ) : undefined,
        limit: Number(params.get('limit') ?? 80) || 80,
      });
      this.sendJson(res, 200, crystals);
      return;
    }

    if (method === 'GET' && pathname === '/api/companion/cognitive/skills') {
      const statusRaw = params.get('status')?.trim();
      const kindRaw = params.get('skillKind')?.trim();
      const skills = this.runtime.storage.cognitive.listExecutableSkills({
        roleId: params.get('roleId')?.trim() || undefined,
        audienceId: params.get('audienceId')?.trim() || undefined,
        status:
          statusRaw && statusRaw !== 'ALL'
            ? (statusRaw                                                       )
            : undefined,
        skillKind: kindRaw && kindRaw !== 'ALL' ? (kindRaw                       ) : undefined,
        limit: Number(params.get('limit') ?? 80) || 80,
      });
      this.sendJson(res, 200, skills);
      return;
    }

    this.sendJson(res, 404, { error: 'not_found', path: pathname });
  }

          queryRsiState(params                 ) {
    const roleId = params.get('roleId')?.trim() || undefined;
    const audienceId = params.get('audienceId')?.trim() || undefined;
    const limit = Math.max(1, Math.min(200, Number(params.get('limit') ?? 60) || 60));

    let stateMachines = this.runtime.storage.cognitive.listStateMachines(roleId);
    if (audienceId && audienceId !== 'ALL') {
      stateMachines = stateMachines.filter((m) => m.audienceId === audienceId);
    }
    const transitions = this.runtime.storage.cognitive.listTransitions({
      roleId,
      audienceId,
      limit,
    });
    const candidates = this.runtime.storage.cognitive.listCandidates({
      roleId,
      audienceId,
      limit,
    });
    const metaOperators = this.runtime.storage.cognitive.listMetaOperators();

    const db = this.runtime.storage.connection;
    let blkSql = 'SELECT * FROM rsi_blacklist WHERE 1 = 1';
    const blkArgs            = [];
    if (roleId && roleId !== 'ALL') {
      blkSql += ' AND role_id = ?';
      blkArgs.push(roleId);
    }
    if (audienceId && audienceId !== 'ALL') {
      blkSql += ' AND audience_id = ?';
      blkArgs.push(audienceId);
    }
    blkSql += ' ORDER BY created_at DESC LIMIT ?';
    blkArgs.push(limit);
    const blkRows = db.prepare(blkSql).all(...(blkArgs         ))                             ;
    const blacklist = blkRows.map((r) => ({
      blacklistId: String(r.blacklist_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      nicheKey: String(r.niche_key),
      directionHash: String(r.direction_hash),
      operatorId: String(r.operator_id),
      patternSummary: String(r.pattern_summary),
      rollbackReason: String(r.rollback_reason),
      expiresAt: r.expires_at == null ? null : String(r.expires_at),
      createdAt: String(r.created_at),
    }));

    // Offline audits are kept separate from active machines and canary candidates.
    let obsSql = "SELECT role_id, audience_id, created_at, json_extract(input_summary_json, '$.rsiObservation') summary " +
      "FROM evolution_cycles WHERE CASE WHEN json_valid(input_summary_json) THEN json_type(input_summary_json, '$.rsiObservation') = 'object' ELSE 0 END";
    const args           = [];
    if (roleId && roleId !== 'ALL') { obsSql += ' AND role_id=?'; args.push(roleId); }
    if (audienceId && audienceId !== 'ALL') { obsSql += ' AND audience_id=?'; args.push(audienceId); }
    const observations = db.prepare(obsSql + ' ORDER BY created_at DESC, rowid DESC LIMIT ?').all(...args, limit)
      .map(row => ({ roleId: row.role_id, audienceId: row.audience_id, at: row.created_at, summary: safeJsonParse(String(row.summary), {}) }));
    return {
      observations,
      stateMachines,
      transitions,
      candidates,
      blacklist,
      metaOperators,
    };
  }

          queryCognitiveSummary(params                 ) {
    const roleId = params.get('roleId')?.trim() || undefined;
    const audienceId = params.get('audienceId')?.trim() || undefined;
    const stateMachines = this.runtime.storage.cognitive
      .listStateMachines(roleId)
      .filter((m) => !audienceId || audienceId === 'ALL' || m.audienceId === audienceId);
    const elites = this.runtime.storage.cognitive.listMapElites({ roleId, audienceId, limit: 200 });
    const userModels = this.runtime.storage.cognitive.listUserModels({ roleId, audienceId, limit: 100 });
    const crystals = this.runtime.storage.cognitive.listConceptCrystals({ roleId, audienceId, limit: 200 });
    const skills = this.runtime.storage.cognitive.listExecutableSkills({ roleId, audienceId, limit: 200 });
    const metaOperators = this.runtime.storage.cognitive.listMetaOperators();

    return {
      stateMachineCount: stateMachines.length,
      quarantinedCount: stateMachines.filter((m) => m.state === 'QUARANTINE').length,
      states: stateMachines.map((m) => ({
        roleId: m.roleId,
        audienceId: m.audienceId,
        state: m.state,
        completedEvalCycles: m.completedEvalCycles,
        consecutiveRollbacks: m.consecutiveRollbacks,
      })),
      activeElitesCount: elites.filter((e) => e.status === 'ELITE').length,
      totalElitesCount: elites.length,
      userModelsCount: userModels.length,
      verifiedUserModelsCount: userModels.filter((u) => u.status === 'verified').length,
      crystalsCount: crystals.length,
      verifiedCrystalsCount: crystals.filter((c) => c.status === 'verified').length,
      hypothesisCrystalsCount: crystals.filter((c) => c.status === 'hypothesis').length,
      skillsCount: skills.length,
      verifiedSkillsCount: skills.filter((s) => s.status === 'verified').length,
      rejectedSkillsCount: skills.filter((s) => s.status === 'rejected').length,
      activeMetaOperatorsCount: metaOperators.filter((o) => o.status === 'active').length,
    };
  }

          serveStaticAsset(pathname        , headOnly         , res                )       {
    if (!this.staticDir) {
      this.sendJson(res, 404, {
        error: 'webui_not_built',
        message: 'Static WebUI bundle not found. Run `npm run build:webui` to generate apps/webui/dist.',
      });
      return;
    }

    const decoded = decodeURIComponent(pathname);
    const cleaned = normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '').replace(/^[/\\]+/, '');
    const rootResolved = resolve(this.staticDir);
    let targetPath = resolve(rootResolved, cleaned || 'index.html');

    // Enforce strict directory containment
    if (!targetPath.startsWith(rootResolved)) {
      this.sendJson(res, 403, { error: 'forbidden' });
      return;
    }

    if (!existsSync(targetPath) || statSync(targetPath).isDirectory()) {
      // SPA fallback to index.html for non-asset frontend routes
      if (extname(cleaned)) {
        this.sendJson(res, 404, { error: 'asset_not_found' });
        return;
      }
      targetPath = join(rootResolved, 'index.html');
    }

    if (!existsSync(targetPath)) {
      this.sendJson(res, 404, { error: 'index_not_found' });
      return;
    }

    const ext = extname(targetPath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const content = readFileSync(targetPath);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': String(content.length),
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    if (headOnly) {
      res.end();
    } else {
      res.end(content);
    }
  }
}


//# sourceURL=packages\api-server\src\server.ts