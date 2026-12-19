/**
 * LivingMemory v2 Agentic Memory Tool Suite & Shared Per-Turn Budget.
 *
 * Implements the 5 active agent memory tools inspired by
 * `lxfight-s-Astrbot-Plugins/astrbot_plugin_livingmemory` (v2.10.0, AGPL-3.0),
 * bound strictly to `psyche-core`'s 3D ACL and single-writer SQLite transactions:
 *
 *   1. `recall_long_term_memory`  — active search with target/time/exclude/pagination + explicit reinforcement
 *   2. `read_memory_evidence`     — deep-read live `memory_atoms` + raw `memory_sources` (reinforces page 0 ONLY!)
 *   3. `memorize_long_term_memory`— explicit write of memory + typed `memory_atoms` + embedding + raw source
 *   4. `forget_long_term_memory`  — scoped forget or restorable archive (cleans FTS & child atoms)
 *   5. `update_user_profile`      — structured versioned updates routed through `ProfileManager`
 */

import { computeAtomDecayScore } from '../../storage/src/living-memory-store.js';
import { createHash, randomUUID } from 'node:crypto';
             
                
               
             
                       
                     
                         
                   
                   
                                     
import {
  buildFtsMatchExpr,
  classifyFactAtomType,
  tokenize,
                        
} from '../../storage/src/index.js';
import {
  createDefaultEmbeddingProvider,
  embeddingContentHash,
                         
} from './embeddings.js';
                                                           

                               
                          
                              
                                                            
                                                    
                                          
                                     
                                            
                                             
                                 
                                    
 

                                             
                             
                                 
                                   
                                
 

                                            
                             
                            
                                  
                             
                                
                               
                                 
                                  
                              
 

export class AgenticRecallBudget {
           maxCalls        ;
           timeBudgetMs        ;
           maxResultChars        ;
                   startedAtMs        ;
          callsUsed = 0;
          workElapsedMs = 0;
          charsReturned = 0;

  constructor(opts                             = {}) {
    this.maxCalls = Math.max(1, Math.floor(opts.maxCalls ?? 4));
    this.timeBudgetMs = Math.max(500, Math.floor(opts.timeBudgetMs ?? 20_000));
    this.maxResultChars = Math.max(500, Math.floor(opts.maxResultChars ?? 12_000));
    this.startedAtMs = opts.startedAtMs ?? Date.now();
  }

  get remainingCalls()         {
    return Math.max(0, this.maxCalls - this.callsUsed);
  }

  elapsedMs(_nowMs = Date.now())         {
    // Track actual recall tool execution work rather than turn wall-clock elapsed time,
    // because LLM thinking & user reading pauses between turns should not exhaust the tool budget.
    return this.workElapsedMs;
  }

  remainingMs(nowMs = Date.now())         {
    return Math.max(0, this.timeBudgetMs - this.elapsedMs(nowMs));
  }

  tryConsumeCall(nowMs = Date.now()) 
                                
                                                                                                      {
    if (this.callsUsed >= this.maxCalls) {
      return { allowed: false, reason: 'call_budget_exhausted' };
    }
    if (this.remainingMs(nowMs) <= 0) {
      return { allowed: false, reason: 'time_budget_exhausted' };
    }
    this.callsUsed += 1;
    return { allowed: true };
  }

  charge(elapsedMs        , resultChars        )       {
    this.workElapsedMs += Math.max(0, elapsedMs);
    this.charsReturned += Math.max(0, resultChars);
  }

  remainingChars()         {
    return Math.max(0, this.maxResultChars - this.charsReturned);
  }

  clampText(text        , minKeep = 240)         {
    const allowed = Math.max(minKeep, this.remainingChars());
    if (text.length <= allowed) return text;
    return `${text.slice(0, Math.max(0, allowed - 16))}…[budget-capped]`;
  }

  toStatus(nowMs = Date.now())                            {
    const remMs = this.remainingMs(nowMs);
    return {
      callsUsed: this.callsUsed,
      maxCalls: this.maxCalls,
      remainingCalls: this.remainingCalls,
      elapsedMs: this.elapsedMs(nowMs),
      timeBudgetMs: this.timeBudgetMs,
      remainingMs: remMs,
      charsReturned: this.charsReturned,
      maxResultChars: this.maxResultChars,
      exhausted: this.remainingCalls <= 0 || remMs <= 0,
    };
  }
}

// =========================================================================
// 1. recall_long_term_memory
// =========================================================================

                                           
                         
                                              
                                     
                                   
                                          
                           
                          
 

                                           
                         
                          
                       
                                 
                              
                                        
                                           
 

                                             
                       
                                                      
                                 
                                     
                                            
                            
                                             
                              
                          
 

                                          
                         
                               
                                                  
                                            
                         
                          
                                            
                                       
                                     
                                                
                                       

function cleanMemIdFromHandle(handleOrId        )         {
  const s = handleOrId.trim();
  if (s.startsWith('mem/')) return s.slice(4);
  if (s.startsWith('ep/')) return `ep_${s.slice(3)}`;
  return s;
}

function searchMemoriesInProcess(params   
                                     
                               
                         
                          
                                           
                                       
                                     
                                                
                                                                                   
                                    
                         
                          
 )   
                                             
                                   
                                
  {
  const { storage, scope, query, nowIso, excludeIds } = params;
  if (scope.allowedVisibilities.length === 0) {
    return { items: [], expiredFiltered: 0, totalMatched: 0 };
  }

  const strictPrivacy = scope.strictPrivacyIsolation !== false;
  const visPlaceholders = scope.allowedVisibilities.map(() => '?').join(',');
  const ftsQuery = buildFtsMatchExpr(tokenize(query));
  const db = storage.connection;
  const writable = params.groupWriteActor ? ' AND (owner_person_id = ? OR owner_person_id IS NULL)' : '';
  const writer = params.groupWriteActor ? [params.groupWriteActor] : [];

  let rows                            = [];
  if (ftsQuery) {
    const scopeClause = strictPrivacy
      ? `m.role_id = ? AND m.audience_id = ? AND m.visibility IN (${visPlaceholders})`
      : `m.role_id = ? AND m.visibility IN (${visPlaceholders})`;
    const scopeArgs            = strictPrivacy
      ? [scope.roleId, scope.audienceId, ...scope.allowedVisibilities]
      : [scope.roleId, ...scope.allowedVisibilities];

    try {
      rows = db
        .prepare(
          `SELECT m.mem_id, m.title, m.content, m.first_person_cue, m.epistemic_kind,
                  m.owner_person_id, m.importance, m.event_at, m.ingested_at,
                  (-bm25(memories_fts)) AS score
           FROM memories_fts
           JOIN memories m ON m.mem_id = memories_fts.mem_id
           WHERE memories_fts MATCH ?
             AND ${scopeClause}${writable}
             AND m.status IN ('active', 'adopted')
           ORDER BY score DESC, m.importance DESC
           LIMIT 80`,
        )
        .all(ftsQuery, ...(scopeArgs         ), ...writer)                             ;
    } catch {
      rows = [];
    }
  }

  if (rows.length === 0) {
    // Recency + substring fallback when query is empty or FTS has no match
    const scopeClause = strictPrivacy
      ? `role_id = ? AND audience_id = ? AND visibility IN (${visPlaceholders})`
      : `role_id = ? AND visibility IN (${visPlaceholders})`;
    const scopeArgs            = strictPrivacy
      ? [scope.roleId, scope.audienceId, ...scope.allowedVisibilities]
      : [scope.roleId, ...scope.allowedVisibilities];
    const allRecent = db
      .prepare(
        `SELECT mem_id, title, content, first_person_cue, epistemic_kind,
                owner_person_id, importance, event_at, ingested_at
         FROM memories
         WHERE ${scopeClause}${writable} AND status IN ('active', 'adopted')
         ORDER BY importance DESC, ingested_at DESC
         LIMIT 80`,
      )
      .all(...(scopeArgs         ), ...writer)                             ;

    const qLower = query.trim().toLowerCase();
    const tokens = tokenize(query);
    rows = allRecent
      .map((r) => {
        const hay = `${String(r.title ?? '')} ${String(r.content ?? '')} ${String(r.first_person_cue ?? '')}`.toLowerCase();
        let hits = 0;
        for (const t of tokens) {
          if (hay.includes(t.toLowerCase())) hits += 1;
        }
        const score = qLower
          ? hits > 0
            ? 0.4 + 0.6 * (hits / Math.max(1, tokens.length))
            : hay.includes(qLower)
              ? 0.75
              : 0
          : 0.5 + 0.5 * Number(r.importance ?? 0.5);
        return { ...r, score };
      })
      .filter((r) => Number(r.score) > 0)
      .sort((a, b) => Number(b.score) - Number(a.score));
  }

  const filtered                             = [];
  let expiredFiltered = 0;

  for (const r of rows) {
    const memId = String(r.mem_id);
    if (excludeIds.has(memId) || excludeIds.has(`mem/${memId}`)) continue;
    if (params.targetSpeakerPersonId) {
      const owner = r.owner_person_id == null ? null : String(r.owner_person_id);
      if (owner !== params.targetSpeakerPersonId) continue;
    }
    const ts = String(r.event_at ?? r.ingested_at ?? '');
    if (params.startTimeIso && ts && ts < params.startTimeIso) continue;
    if (params.endTimeIso && ts && ts > params.endTimeIso) continue;

    // Atom expiry filter: if memory has attached atoms and ALL are expired/forgotten, drop it
    const atoms = storage.living.listFactAtoms({ parentMemId: memId, limit: 20 });
    let liveAtoms           = [];
    if (atoms.length > 0) {
      const activeNonExpired = atoms.filter(
        (a) => a.status === 'active' && a.expiresAt > nowIso,
      );
      if (activeNonExpired.length === 0) {
        expiredFiltered += 1;
        continue;
      }
      const decay = (a                                 ) => computeAtomDecayScore(
        a.decayType,a.ttlDays,(Date.parse(nowIso)-Date.parse(a.lastAccessedAt))/86400000);
      liveAtoms = activeNonExpired.sort((a,b)=>decay(b)-decay(a)).slice(0,3).map(a=>'['+a.atomType+'] '+a.content);
    }

    filtered.push({
      memId,
      handle: `mem/${memId}`,
      cue: String(r.first_person_cue ?? r.content ?? ''),
      epistemicKind: String(r.epistemic_kind ?? 'reality'),
      finalScore: Number((Number(r.score ?? 0.5) || 0.5).toFixed(4)),
      liveAtoms,
      sourceScope: 'user',
    });
  }

  const page = filtered.slice(params.offset, params.offset + params.limit);
  return { items: page, expiredFiltered, totalMatched: filtered.length };
}

export async function executeRecallLongTermMemory(params   
                                     
                               
                                          
                                       
                          
                                        
                                                  
 )                                      {
  const t0 = Date.now();
  const gate = params.budget.tryConsumeCall(t0);
  if (!gate.allowed) {
    return {
      ok: false,
      items: [],
      totalReturned: 0,
      nextOffset: null,
      reinforcedIds: [],
      budget: params.budget.toStatus(),
      errorCode: gate.reason,
      error: `Agentic recall budget exhausted (${gate.reason})`,
    };
  }

  const query = String(params.args.query ?? '').trim();
  const limit = Math.max(1, Math.min(12, Math.floor(params.args.limit ?? 5)));
  const offset = Math.max(0, Math.floor(params.args.offset ?? 0));
  const excludeSet = new Set(
    (params.args.excludeIds ?? []).flatMap((x) => {
      const s = String(x).trim();
      return s ? [s, cleanMemIdFromHandle(s)] : [];
    }),
  );
  const targetSpeaker =
    params.args.target === 'current_speaker' ? params.scope.speakerPersonId : null;
  if (params.args.target === 'current_speaker' && !targetSpeaker) {
    return { ok: true, items: [], totalReturned: 0, nextOffset: null, reinforcedIds: [], budget: params.budget.toStatus() };
  }
  const startTimeIso = params.args.startTime ? String(params.args.startTime).trim() : null;
  const endTimeIso = params.args.endTime ? String(params.args.endTime).trim() : null;

  let items                             = [];
  let nextOffset                = null;
  let intent = 'default';
  let docWeight = 0.65;
  let graphWeight = 0.35;
  let routes                                                                                         = {};
  let traceCandidates         
                  
                   
                       
                                      
     = [];
  const notes           = [];

  let sidecarResp                          = null;
  if (params.retrieveViaSidecar && params.storage.getDbPath() !== ':memory:' && query) {
    try {
      let queryVector                  = null;
      let embeddingModelId                = null;
      if (params.embedder) {
        const emb = await params.embedder.embedOne(query);
        queryVector = Array.from(emb.vector);
        embeddingModelId = emb.modelId;
      }
      sidecarResp = await params.retrieveViaSidecar({
        query,
        scope: params.scope,
        queryVector,
        embeddingModelId,
        limit: limit + offset,
        nowIso: params.nowIso,
        excludeMemIds: Array.from(excludeSet),
        startTimeIso,
        endTimeIso,
        targetSpeakerPersonId: targetSpeaker,
      });
    } catch {
      sidecarResp = null;
      notes.push('sidecar_unavailable_fallback_ts');
    }
  }

  if (sidecarResp && sidecarResp.cards.length > 0) {
    const allCards = sidecarResp.cards.slice(offset, offset + limit);
    items = allCards.map((c) => ({
      memId: cleanMemIdFromHandle(c.handle),
      handle: c.handle,
      cue: params.budget.clampText(c.firstPersonCue, 120),
      epistemicKind: c.epistemicKind,
      finalScore: c.finalScore,
      liveAtoms: c.liveAtoms ?? [],
      sourceScope: c.sourceScope ?? 'user',
    }));
    if (offset + limit < sidecarResp.cards.length) {
      nextOffset = offset + limit;
    }
    if (sidecarResp.recallTrace) {
      intent = sidecarResp.recallTrace.intent;
      docWeight = sidecarResp.recallTrace.docWeight;
      graphWeight = sidecarResp.recallTrace.graphWeight;
      routes = { ...sidecarResp.recallTrace.routes };
      traceCandidates = sidecarResp.recallTrace.candidates.map((x) => ({
        memId: x.memId,
        handle: x.handle,
        finalScore: x.finalScore,
        breakdown: { ...x.breakdown },
      }));
    }
  } else {
    const tsT0 = Date.now();
    const local = searchMemoriesInProcess({
      storage: params.storage,
      scope: params.scope,
      query,
      nowIso: params.nowIso,
      excludeIds: excludeSet,
      startTimeIso,
      endTimeIso,
      targetSpeakerPersonId: targetSpeaker,
      limit,
      offset,
    });
    items = local.items.map((it) => ({
      ...it,
      cue: params.budget.clampText(it.cue, 120),
    }));
    if (offset + limit < local.totalMatched) {
      nextOffset = offset + limit;
    }
    routes = {
      ts_fts_fallback: {
        candidates: local.totalMatched,
        ok: true,
        ms: Math.max(0, Date.now() - tsT0),
      },
    };
    if (local.expiredFiltered > 0) {
      notes.push(`expired_atoms_filtered:${local.expiredFiltered}`);
    }
    traceCandidates = items.map((it) => ({
      memId: it.memId,
      handle: it.handle,
      finalScore: it.finalScore,
      breakdown: { fts: it.finalScore },
    }));
  }

  // STRICT ACTIVE-ONLY ACCESS REINFORCEMENT:
  // Only explicit agent recall reinforces the returned memories (once per returned item).
  const reinforcedIds           = [];
  for (const item of items) {
    if (params.storage.living.reinforceMemoryExplicit(item.memId, params.nowIso)) {
      reinforcedIds.push(item.memId);
    }
  }

  const elapsedMs = Math.max(0, Date.now() - t0);
  const charsOut = items.reduce((acc, it) => acc + it.cue.length + it.liveAtoms.join('').length, 0);
  params.budget.charge(elapsedMs, charsOut);

  const trace = params.storage.living.recordRecallTrace({
    sessionId: params.scope.sessionId ?? null,
    roleId: params.scope.roleId,
    audienceId: params.scope.audienceId,
    queryText: query,
    agentic: true,
    intent,
    docWeight,
    graphWeight,
    routes,
    candidates: traceCandidates,
    injectedIds: items.map((it) => it.memId),
    notes,
    totalMs: elapsedMs,
    createdAt: params.nowIso,
  });

  return {
    ok: true,
    items,
    totalReturned: items.length,
    nextOffset,
    reinforcedIds,
    traceId: trace.traceId,
    budget: params.budget.toStatus(),
  };
}

// =========================================================================
// 2. read_memory_evidence (reinforces ONLY on page 0!)
// =========================================================================

                                         
                          
                           
                           
                          
 

                                           
                       
                         
                          
                          
                                 
                               
                                      
                               
                            
                            
                                    
                            
                             
                               
                                        
      
                              
                              
                                      
                              
                               
                               
      
                                             
                              
                          
 

export function executeReadMemoryEvidence(params   
                                     
                               
                                        
                                       
                          
 )                           {
  const t0 = Date.now();
  const gate = params.budget.tryConsumeCall(t0);
  const rawRef = String(params.args.handle ?? params.args.memId ?? '').trim();
  const handle = rawRef.includes('/') ? rawRef : rawRef ? `mem/${rawRef}` : '';
  const memId = cleanMemIdFromHandle(rawRef);

  if (!gate.allowed) {
    return {
      ok: false,
      memId,
      handle,
      reinforced: false,
      atoms: [],
      sources: [],
      budget: params.budget.toStatus(),
      errorCode: gate.reason,
      error: `Agentic recall budget exhausted (${gate.reason})`,
    };
  }

  if (!handle) {
    return {
      ok: false,
      memId: '',
      handle: '',
      reinforced: false,
      atoms: [],
      sources: [],
      budget: params.budget.toStatus(),
      errorCode: 'INVALID_MEMORY_REF',
      error: 'Must provide memId or handle',
    };
  }

  const found = params.storage.getRecallObjectWithAcl(handle, {
    roleId: params.scope.roleId,
    audienceId: params.scope.audienceId,
    allowedVisibilities: params.scope.allowedVisibilities,
    strictPrivacyIsolation: params.scope.strictPrivacyIsolation,
  });

  if (!found || found.object.targetTable !== 'memories') {
    params.budget.charge(Math.max(0, Date.now() - t0), 0);
    return {
      ok: false,
      memId,
      handle,
      reinforced: false,
      atoms: [],
      sources: [],
      budget: params.budget.toStatus(),
      errorCode: 'NOT_FOUND_OR_UNAUTHORIZED',
      error: `Memory "${handle}" not found or outside authorized 3D scope`,
    };
  }

  const resolvedMemId = found.object.targetPk;
  const offset = Math.max(0, Math.floor(params.args.offset ?? 0));
  const limit = Math.max(200, Math.min(4000, Math.floor(params.args.limit ?? 1600)));

  // ACTIVE-ONLY REINFORCEMENT ON PAGE 0 ONLY (cursor pagination never double-counts!)
  let reinforced = false;
  if (offset === 0) {
    reinforced = params.storage.living.reinforceMemoryExplicit(resolvedMemId, params.nowIso);
  }

  const fullContent = String(found.detail?.content ?? found.object.previewText);
  const contentSlice = params.budget.clampText(fullContent.slice(offset, offset + limit), 200);
  const nextOffset = offset + limit < fullContent.length ? offset + limit : null;

  const atoms = params.storage.living.listFactAtoms({ parentMemId: resolvedMemId, limit: 20 });
  const sources = params.storage.living.getMemorySources(resolvedMemId).map((s) => ({
    sourceId: s.sourceId,
    sessionId: s.sessionId,
    rawSlice: params.budget.clampText(s.rawText.slice(offset, offset + limit), 200),
    charCount: s.charCount,
    createdAt: s.createdAt,
  }));

  const charsOut =
    contentSlice.length +
    atoms.reduce((acc, a) => acc + a.content.length, 0) +
    sources.reduce((acc, s) => acc + s.rawSlice.length, 0);
  params.budget.charge(Math.max(0, Date.now() - t0), charsOut);

  return {
    ok: true,
    memId: resolvedMemId,
    handle: found.object.handle,
    title: String(found.detail?.title ?? ''),
    contentSlice,
    totalChars: fullContent.length,
    nextOffset,
    reinforced,
    atoms: atoms.map((a) => ({
      atomId: a.atomId,
      atomType: a.atomType,
      status: a.status,
      content: a.content,
      expiresAt: a.expiresAt,
      reinforcementCount: a.reinforcementCount,
    })),
    sources,
    budget: params.budget.toStatus(),
  };
}

// =========================================================================
// 3. memorize_long_term_memory
// =========================================================================

                                             
                           
                          
                             
                                         
                                   
                               
                                   
                                        
                             
                               
 

                                               
                       
                         
                          
                                 
                                  
                                    
                                   
                                 
                                  
                          
 

function unverifiedGroupWriter(scope              )          {
  return scope.defaultWriteVisibility === 'group_public' &&
    (!scope.speakerPersonId?.trim() || !scope.allowedVisibilities.includes('group_public'));
}

export async function executeMemorizeLongTermMemory(params   
                                     
                               
                                            
                          
                                        
 )                                        {
  const content = String(params.args.content ?? '').trim();
  if (!content || unverifiedGroupWriter(params.scope)) {
    return {
      ok: false,
      memId: '',
      handle: '',
      atomId: null,
      atomType: 'unknown',
      expiresAt: null,
      sourceId: null,
      deduplicated: false,
      vectorWritten: false,
      error: content ? 'Current group speaker could not be verified' : 'Memory content must be non-empty',
    };
  }

  const kind             = params.args.kind ?? 'semantic_fact';
  const epistemicKind                = params.args.epistemicKind ?? 'user_claim';
  const title = (params.args.title?.trim() || content.slice(0, 28)).slice(0, 80);
  const importance = Math.max(0.1, Math.min(1.0, Number(params.args.importance ?? 0.72) || 0.72));
  const atomType               =
    params.args.atomType ??
    classifyFactAtomType({ text: `${title} ${content}`, memoryKind: kind, epistemicKind });

  const normalizedKey = `${kind}|${epistemicKind}|${title.toLowerCase()}|${content.toLowerCase()}`;
  const {roleId, audienceId, speakerPersonId} = params.scope;
  const group = params.scope.defaultWriteVisibility === 'group_public';
  const legacy = createHash('sha256').update(normalizedKey).digest('hex');
  const checksum = group
    ? createHash('sha256').update(JSON.stringify([speakerPersonId]) + normalizedKey).digest('hex')
    : legacy;

  // Earlier tool writes omitted the owner in their digest. A legacy hit still
  // has to be owned by the verified speaker, even if another member said the same thing.
  const existingId = group
    ? params.storage.connection.prepare(
        "SELECT mem_id FROM memories WHERE role_id=? AND audience_id=? AND visibility='group_public' " +
        "AND owner_person_id=? AND checksum IN (?,?) AND status IN ('active','adopted') " +
        "ORDER BY checksum=? DESC, ingested_at DESC LIMIT 1",
      ).get(roleId,audienceId,speakerPersonId,checksum,legacy,checksum)?.mem_id
    : params.storage.findActiveMemoryByChecksum(roleId,audienceId,checksum);
  if (typeof existingId === 'string' && existingId) {
    params.storage.bumpMemoryValidation(existingId, params.nowIso);
    const existingAtoms = params.storage.living.listFactAtoms({ parentMemId: existingId, limit: 1 });
    return {
      ok: true,
      memId: existingId,
      handle: `mem/${existingId}`,
      atomId: existingAtoms[0]?.atomId ?? null,
      atomType: existingAtoms[0]?.atomType ?? atomType,
      expiresAt: existingAtoms[0]?.expiresAt ?? null,
      sourceId: null,
      deduplicated: true,
      vectorWritten: false,
    };
  }

  const memId = `m_${createHash('sha256')
    .update(`${params.scope.roleId}:${params.scope.audienceId}:${params.nowIso}:${randomUUID()}`)
    .digest('hex')
    .slice(0, 16)}`;

  const handle = params.storage.insertMemory({
    memId,
    roleId: params.scope.roleId,
    audienceId: params.scope.audienceId,
    visibility: params.scope.defaultWriteVisibility,
    ownerPersonId: params.scope.speakerPersonId,
    kind,
    epistemicKind,
    title,
    content: content.slice(0, 800),
    firstPersonCue: `${title}：${content.slice(0, 120)}`,
    spokenPrefix: '明确记住：',
    checksum,
    eventAt: params.args.eventAt ?? params.nowIso,
    ingestedAt: params.nowIso,
    status: 'active',
    importance,
    confidence: 0.95,
    essential: Boolean(params.args.essential),
    sourceSessionId: params.scope.sessionId ?? null,
    sourceKind: 'agentic_memorize',
  });

  const atom = params.storage.living.insertFactAtom({
    parentMemId: memId,
    roleId: params.scope.roleId,
    audienceId: params.scope.audienceId,
    visibility: params.scope.defaultWriteVisibility,
    ownerPersonId: params.scope.speakerPersonId,
    atomType,
    content: content.slice(0, 400),
    entities: params.args.entities ?? [],
    importance,
    confidence: 0.95,
    eventAt: params.args.eventAt ?? null,
    nowIso: params.nowIso,
  });

  let sourceId                = null;
  const rawQuote = params.args.rawQuote?.trim();
  if (rawQuote || importance >= 0.65) {
    const src = params.storage.living.saveMemorySource({
      memId,
      roleId: params.scope.roleId,
      audienceId: params.scope.audienceId,
      visibility: params.scope.defaultWriteVisibility,
      sessionId: params.scope.sessionId ?? null,
      messages: [
        {
          role: 'user',
          speaker: params.scope.speakerPersonId ?? 'user',
          text: rawQuote || content,
          ts: params.nowIso,
        },
      ],
      nowIso: params.nowIso,
    });
    sourceId = src.sourceId;
  }

  let vectorWritten = false;
  try {
    const embedder = params.embedder ?? createDefaultEmbeddingProvider();
    const chunkText = `${title} ${content}`.trim();
    const emb = await embedder.embedOne(chunkText);
    vectorWritten = params.storage.upsertMemoryVecChunk({
      memId,
      chunkSeq: 0,
      chunkText,
      modelId: emb.modelId,
      embedding: emb.vector,
      contentHash: embeddingContentHash(chunkText),
    });
  } catch {
    vectorWritten = false;
  }

  return {
    ok: true,
    memId,
    handle,
    atomId: atom.atomId,
    atomType: atom.atomType,
    expiresAt: atom.expiresAt,
    sourceId,
    deduplicated: false,
    vectorWritten,
  };
}

// =========================================================================
// 4. forget_long_term_memory
// =========================================================================

                                           
                          
                           
                          
                                       
                           
 

                                             
                       
                          
                           
                                      
                              
                          
 

export function executeForgetLongTermMemory(params   
                                     
                               
                                          
                          
 )                             {
  const mode = params.args.mode === 'archive' ? 'archive' : 'forget';
  const reason = params.args.reason?.trim() || `agentic_${mode}`;
  if (unverifiedGroupWriter(params.scope)) return {
    ok:false, mode, errorCode:'NOT_FOUND_OR_UNAUTHORIZED', error:'Current group speaker could not be verified',
  };
  // A relaxed recall setting is not permission to mutate another room.
  const group = params.scope.defaultWriteVisibility === 'group_public';
  const writeScope               = {
    ...params.scope, strictPrivacyIsolation: true,
    allowedVisibilities: group ? ['group_public'] : params.scope.allowedVisibilities,
  };

  let targetHandle = '';
  const rawRef = String(params.args.handle ?? params.args.memId ?? '').trim();
  if (rawRef) {
    targetHandle = rawRef.includes('/') ? rawRef : `mem/${rawRef}`;
  } else if (params.args.query && params.args.query.trim()) {
    const found = searchMemoriesInProcess({
      storage: params.storage,
      scope: writeScope,
      groupWriteActor: group ? writeScope.speakerPersonId  : undefined,
      query: params.args.query.trim(),
      nowIso: params.nowIso,
      excludeIds: new Set(),
      startTimeIso: null,
      endTimeIso: null,
      targetSpeakerPersonId: null,
      limit: 1,
      offset: 0,
    });
    if (found.items.length > 0) {
      targetHandle = found.items[0].handle;
    }
  }

  if (!targetHandle) {
    return {
      ok: false,
      mode,
      errorCode: 'NOT_FOUND_OR_UNAUTHORIZED',
      error: 'No matching memory found within authorized 3D scope',
    };
  }

  const acl = params.storage.getRecallObjectWithAcl(targetHandle, writeScope);
  const target = acl?.object.targetTable === 'memories' ? params.storage.getMemoryById(acl.object.targetPk) : null;
  if (!acl || !target || target.role_id !== writeScope.roleId || target.audience_id !== writeScope.audienceId ||
      !writeScope.allowedVisibilities.includes(target.visibility                    ) ||
      (group && target.owner_person_id != null && target.owner_person_id !== writeScope.speakerPersonId)) {
    return {
      ok: false,
      handle: targetHandle,
      mode,
      errorCode: 'NOT_FOUND_OR_UNAUTHORIZED',
      error: `Memory "${targetHandle}" not found or outside authorized 3D scope`,
    };
  }

  const memId = acl.object.targetPk;
  const done =
    mode === 'archive'
      ? params.storage.living.archiveMemory(memId, reason, params.nowIso)
      : params.storage.living.forgetMemory(memId, reason, params.nowIso);

  if (!done) {
    return {
      ok: false,
      memId,
      handle: targetHandle,
      mode,
      errorCode: 'UPDATE_FAILED',
      error: `Failed to ${mode} memory "${memId}"`,
    };
  }

  return {
    ok: true,
    memId,
    handle: targetHandle,
    mode,
  };
}

// =========================================================================
// 5. update_user_profile
// =========================================================================

                                        
                                                       
                                        
                          
                          
                                            
                                        
                               
                                    
 

                                          
                       
                             
                           
                                
                                      
                                
                                               
                          
 

export function executeUpdateUserProfile(params   
                                          
                               
                                       
                          
 )                          {
  const candidates                           = [];
  if (Array.isArray(params.args.updates) && params.args.updates.length > 0) {
    candidates.push(...params.args.updates);
  } else if (params.args.section && params.args.field && params.args.value) {
    candidates.push({
      section: params.args.section,
      field: params.args.field,
      value: params.args.value,
      operation: params.args.operation ?? 'set',
      evidence: params.args.evidence ?? ['direct_agent_tool'],
      confidence: params.args.confidence ?? 0.85,
    });
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      profileId: '',
      version: 0,
      appliedCount: 0,
      queuedPendingCount: 0,
      skippedCount: 0,
      appliedSummaries: [],
      error: 'Must provide either `updates` array or `section` + `field` + `value`',
    };
  }

  const res = params.profileManager.applyUpdates({
    roleId: params.scope.roleId,
    audienceId: params.scope.audienceId,
    personId: params.args.personId ?? params.scope.speakerPersonId ?? '',
    updates: candidates,
    nowIso: params.nowIso,
    allowDirectToolEvidence: true,
  });

  return {
    ok: true,
    profileId: res.profile.profileId,
    version: res.profile.version,
    appliedCount: res.appliedCount,
    queuedPendingCount: res.queuedPendingCount,
    skippedCount: res.skippedCount,
    appliedSummaries: res.appliedSummaries,
  };
}


//# sourceURL=packages\memory\src\agentic-tools.ts