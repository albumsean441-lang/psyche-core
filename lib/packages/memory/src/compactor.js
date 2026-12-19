/**
 * Cold-Cache Extract-Before-Fold & Native DSH `surfaceOp: { op: 'replace', start, end }` Compactor.
 *
 * Engineering invariant:
 *   NEVER writes plugin-specific persistent @messageProjection event types into DSH logs.
 *   All cold-boundary folding and expired <cue> cleanup uses strictly standard DSH
 *   `user/message` replacement events (`surfaceOp: { op: 'replace', start, end }` with
 *   complete `sourceEventSeqs`), so unloading this plugin never bricks DSH replay or session reads.
 */

import { createHash, randomUUID } from 'node:crypto';
                                                                    
                                                                   
import {
  createDefaultEmbeddingProvider,
  embeddingContentHash,
                         
} from './embeddings.js';

                                     
                       
                                                                                                               
                               
                        
                                  
                              
                                                                                            
                                    
                       
 

                                        
                      
                                                       
         
                         
           
                            
                                                                                    
                                                                                                
                                                                                                         
                                                  
      
            
 

                                 
            
                                                                                  
                                                                             

                                      
                                  
                       
                        
                          
                                           
 

                                     
                      
                                                  
                        
                                                   
                                                         
                                                                                             
                     
                                      
                                        
    
         
                         
           
                          
                            
                                                                                    
                        
                                                                      
                                
                                
                                 
        
      
             
                         
                                                                                        
                                                                                   
                                         
      
                                       
 

/**
 * Read a single session event across both DSH 0.2.x (`session.eventAt(seq)` / `snapshotEvents()`)
 * and legacy DSH 0.1.x (`session.events[seq]`).
 */
export function readDshSessionEventAt(
  session   
                                                     
                                                           
                                                                                               
                      ,
  seq        ,
)                                  {
  if (!session) return undefined;
  if (typeof session.eventAt === 'function') {
    return session.eventAt(seq);
  }
  if (typeof session.snapshotEvents === 'function') {
    const slice = session.snapshotEvents(seq, seq + 1);
    if (slice.length > 0) return slice[0];
    return session.snapshotEvents()[seq];
  }
  return Array.isArray(session.events) ? session.events[seq] : undefined;
}

/**
 * Snapshot all session events across both DSH 0.2.x (`snapshotEvents()` / `seq + eventAt()`)
 * and legacy DSH 0.1.x (`events[]`).
 */
export function readDshSessionEvents(
  session   
                          
                                         
                                   
                                                                                   
                      ,
)                     {
  if (!session) return [];
  if (typeof session.snapshotEvents === 'function') {
    return session.snapshotEvents();
  }
  if (Array.isArray(session.events)) {
    return session.events;
  }
  if (typeof session.eventAt === 'function' && typeof session.seq === 'number' && session.seq > 0) {
    const out            = [];
    for (let i = 0; i < session.seq; i += 1) {
      const ev = session.eventAt(i);
      if (ev !== undefined) out.push(ev);
    }
    return out;
  }
  return [];
}

                           
                                                       
                                                                                                                            
                                                          
 

function extractTextFromBlocks(blocks         )                                                            {
  if (!Array.isArray(blocks)) return { text: '', hasToolCalls: false };
  const parts           = [];
  let hasToolCalls = false;
  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue;
    const b = block                           ;
    if (b.type === 'text' && typeof b.text === 'string') {
      parts.push(b.text);
    } else if (b.type === 'tool-call') {
      hasToolCalls = true;
    } else if (b.type === 'tool-result' && Array.isArray(b.content)) {
      const inner = extractTextFromBlocks(b.content);
      if (inner.text) parts.push(inner.text);
    }
  }
  return { text: parts.join('\n').trim(), hasToolCalls };
}

function classifyDshEventSource(
  type        ,
  data                                     ,
  text        ,
)                     {
  if (type !== 'user/message' || !data) return undefined;
  const source = data.source                                       ;
  if (!source) return 'user';
  if (source.kind === 'compact-checkpoint') return 'compact-checkpoint';
  if (
    source.kind === 'plugin' ||
    source.kind === 'plugin:dsh-companion-lab' ||
    (typeof source.kind === 'string' && source.kind.startsWith('plugin:')) ||
    source.kind === 'dsh-companion-lab'
  ) {
    if (
      source.kind === 'plugin:dsh-companion-lab' ||
      source.kind === 'dsh-companion-lab' ||
      source.plugin === 'dsh-companion-lab'
    ) {
      if (text.startsWith('<cue')) return 'companion-cue';
      if (text.startsWith('<state-shift')) return 'companion-state-shift';
      if (text.startsWith('[Episode digest') || text === '[expired turn cue]') {
        return 'compact-checkpoint';
      }
      return 'companion-plugin';
    }
    return 'runtime-context';
  }
  return typeof source.kind === 'string' ? source.kind : 'user';
}

export function projectDshSessionSurface(session                    )                       {
  const views                       = [];
  for (const seq of session.surface.nodes) {
    const ev = readDshSessionEventAt(session, seq);
    if (!ev) continue;
    const data = ev.data && typeof ev.data === 'object' ? (ev.data                           ) : undefined;
    const stamp = ev.time ?? data?.ts;
    const time = typeof stamp === 'number' ? stamp : Date.parse(String(stamp ?? ''));
    const ts = Number.isFinite(time) && Math.abs(time) < 8.64e15 ? new Date(time).toISOString() : undefined;
    if (ev.type === 'user/message') {
      const { text } = extractTextFromBlocks(data?.content);
      const source = data?.source                                                      ;
      views.push({
        seq: ev.seq,
        type: 'user/message',
        ts,
        sourceKind: classifyDshEventSource(ev.type, data, text),
        ...(source?.kind === 'companion-im' && typeof source.senderId === 'string' ? { sourceSpeakerId: source.senderId, speakerId: source.senderId } : {}),
        text,
      });
    } else if (ev.type === 'assistant/message') {
      const msg = data?.message && typeof data.message === 'object' ? (data.message                           ) : data;
      const { text, hasToolCalls } = extractTextFromBlocks(msg?.content);
      views.push({
        seq: ev.seq,
        type: 'assistant/message',
        ts,
        text,
        hasToolCalls,
      });
    } else if (ev.type === 'tool/result') {
      const msg = data?.message && typeof data.message === 'object' ? (data.message                           ) : data;
      const { text } = extractTextFromBlocks(msg?.content);
      views.push({
        seq: ev.seq,
        type: 'tool/result',
        text,
      });
    }
  }
  return views;
}

export function isRealDshSession(
  session                                            ,
)                                {
  if (typeof session !== 'object' || session === null || !('surface' in session)) return false;
  const candidate = session                      ;
  return (
    typeof candidate.surface === 'object' &&
    Array.isArray(candidate.surface?.nodes) &&
    (typeof candidate.eventAt === 'function' ||
      typeof candidate.snapshotEvents === 'function' ||
      Array.isArray(candidate.events))
  );
}

export function adaptDshSessionForCompactor(dshSession                    )                        {
  // DSH 0.2.x (Session Format v4) exposes eventAt()/snapshotEvents() and requires `{ op: 'replace', startSeq, endSeq }`;
  // legacy DSH 0.1.x sessions expose only `events[]` and `{ op: 'replace', start, end }`.
  const usesV4SurfaceOp =
    (typeof dshSession.header?.version === 'number' && dshSession.header.version >= 4) ||
    typeof dshSession.eventAt === 'function' ||
    typeof dshSession.snapshotEvents === 'function';

  return {
    get id()         {
      return dshSession.id;
    },
    get surfaceNodes()                                {
      const visible = projectDshSessionSurface(dshSession);
      // Keep protected headers and foreign projections intact. Only fold a
      // contiguous dialogue suffix, never shadow a hidden instruction.
      const all = dshSession.surface.nodes;
      let i = visible.length;
      while (i > 0 && visible[i - 1].seq === all[all.length - visible.length + i - 1]) i--;
      return visible.slice(i);
    },
    append(_type, data)         {
      const text = data.content.map((c) => c.text).join('\n');
      const firstLine = text.split('\n')[0]?.trim() || 'Companion surface fold';
      const summary = firstLine.length > 118 ? `${firstLine.slice(0, 117)}…` : firstLine;
      const msg = Object.freeze({
        id: randomUUID(),
        role: 'user'         ,
        content: Object.freeze(data.content.map((c) => Object.freeze({ type: 'text'         , text: c.text }))),
        source: Object.freeze({
          kind: 'plugin:dsh-companion-lab'         ,
          plugin: 'dsh-companion-lab',
          form: 'notice'         ,
          summary,
        }),
      });
      const surfaceOp = usesV4SurfaceOp
        ? {
            op: 'replace'         ,
            startSeq: data.surfaceOp.startSeq,
            endSeq: data.surfaceOp.endSeq,
          }
        : {
            op: 'replace'         ,
            start: data.surfaceOp.startSeq,
            end: data.surfaceOp.endSeq,
          };
      // A v4 surface can also contain developer notices and projections not
      // included in the dialogue view. Never replace a stale range.
      const nodes = dshSession.surface.nodes;
      const first = nodes.indexOf(data.surfaceOp.startSeq);
      const last = nodes.indexOf(data.surfaceOp.endSeq);
      const span = nodes.slice(first, last + 1);
      if (first < 0 || last < first || span.length !== data.sourceEventSeqs.length ||
          span.some((seq, i) => seq !== data.sourceEventSeqs[i])) {
        throw new Error('companion_fold_surface_changed');
      }
      const res = dshSession.append('user/message', msg, {
        surfaceOp,
        sourceEventSeqs: span,
      });
      return typeof res === 'number' ? res : res.seq;
    },
  };
}

export function clearStaleCues(session                    ) {
  if (!isRealDshSession(session) || typeof session.append !== 'function') return;
  const adapted = adaptDshSessionForCompactor(session);
  for (const n of adapted.surfaceNodes) {
    if (n.sourceKind !== 'companion-cue') continue;
    adapted.append('user/message',{role:'user',content:[{type:'text',text:'[expired turn cue]'}],
      source:{kind:'compact-checkpoint'},surfaceOp:{op:'replace',startSeq:n.seq,endSeq:n.seq},sourceEventSeqs:[n.seq]});
  }
}

export function planColdCacheFold(
  nodes                               ,
  opts                                                                          = {},
)           {
  const retainCount = Math.max(2, opts.retainRecentTurns ?? 6);
  const minFoldNodes = Math.max(2, opts.minFoldNodes ?? 4);

  // Never touch frozen head system/developer messages
  const nonHead = nodes.filter((n) => n.type !== 'system/message' && n.type !== 'developer/message');
  if (nonHead.length <= retainCount) {
    // Only neutralize isolated expired companion-cue nodes inside retained window (excluding very latest turn)
    const latestSeq = nonHead.at(-1)?.seq ?? -1;
    const isolated = nonHead
      .filter((n) => n.seq < latestSeq && n.sourceKind === 'companion-cue')
      .map((n) => n.seq);
    return {
      extractSlice: [],
      foldRange: null,
      isolatedCueSeqsToNeutralize: isolated,
    };
  }

  let cutIdx = nonHead.length - retainCount;

  // Tool-call boundary safety: never split an assistant tool-call from its following tool/result(s)
  while (cutIdx > 0 && nonHead[cutIdx]?.type === 'tool/result') {
    cutIdx -= 1;
  }
  while (cutIdx > 0 && nonHead[cutIdx - 1]?.type === 'assistant/message' && nonHead[cutIdx - 1]?.hasToolCalls) {
    cutIdx -= 1;
  }

  const foldCandidates = nonHead.slice(0, cutIdx);
  const retainedTail = nonHead.slice(cutIdx);
  const latestTailSeq = retainedTail.at(-1)?.seq ?? -1;

  const isolated = retainedTail
    .filter((n) => n.seq < latestTailSeq && n.sourceKind === 'companion-cue')
    .map((n) => n.seq);

  if (foldCandidates.length < minFoldNodes) {
    return {
      extractSlice: [],
      foldRange: null,
      isolatedCueSeqsToNeutralize: isolated,
    };
  }

  const startSeq = foldCandidates[0].seq;
  const endSeq = foldCandidates[foldCandidates.length - 1].seq;
  const sourceSeqs = foldCandidates.map((n) => n.seq);
  const extractSlice = foldCandidates.filter(
    (n) =>
      n.sourceKind !== 'companion-cue' &&
      n.sourceKind !== 'companion-state-shift' &&
      n.sourceKind !== 'runtime-context' &&
      n.sourceKind !== 'compact-checkpoint',
  );

  return {
    extractSlice,
    foldRange: { startSeq, endSeq, sourceSeqs },
    isolatedCueSeqsToNeutralize: isolated,
  };
}

export class CompanionColdCompactor {
  async runColdMaintenance(params   
                                                                 
                                                                                                            
                                                                                                                                                           
                                               
                                        
                                   
                                        
                      
                              
                                  
                                            
                                             
      
                             
                                          
   )           
                             
                                 
                                            
                                         
                                                 
                                           
     {
    const session = isRealDshSession(params.session)
      ? adaptDshSessionForCompactor(params.session)
      : params.session;

    const plan = planColdCacheFold(session.surfaceNodes, {
      retainRecentTurns: params.retainRecentTurns,
      minFoldNodes: params.minFoldNodes,
    });

    let folded = false;
    let newWatermarkSeq                = null;
    let digestHandle                = null;
    let extractedHandles                    = [];
    let replacementSeq                = null;

    if (plan.foldRange !== null) {
      const { startSeq, endSeq, sourceSeqs } = plan.foldRange;
      const scope = params.scope;
      // No clock or generated text in the key. A failed append/flush can
      // replay the same immutable source events after a process restart.
      const key = 'v2_' + createHash('sha256').update(JSON.stringify([
        scope?.roleId, scope?.audienceId, scope?.visibility, scope?.ownerPersonId ?? null,
        session.id, startSeq, endSeq, sourceSeqs,
        plan.extractSlice.map(n => [n.seq, n.type, n.sourceKind, n.speakerId, n.text, n.hasToolCalls]),
      ])).digest('hex');
      const prior = params.storage?.getMemoryById('ep_' + key);
      if (prior && (prior.status !== 'active' && prior.status !== 'adopted')) {
        // Do not reintroduce withdrawn or expired content on an old replay.
        return { folded, cuesCleaned: 0, newWatermarkSeq, digestHandle, extractedHandles, replacementSeq };
      }
      // Step 1: Extract raw dialogue into LivingMemory BEFORE folding
      params.onStage?.('extract');
      if (!prior && plan.extractSlice.length > 0) {
        const extracted = await params.extractBeforeFold(plan.extractSlice);
        if (Array.isArray(extracted)) {
          extractedHandles = extracted;
        }
      }

      // Step 2: Summarize episode, register episode_digest + derived_from edges, then replace surface
      params.onStage?.('digest');
      const digest = prior
        ? { handle: 'ep/' + key, summary: String(prior.content) }
        : await params.summarizeEpisode(plan.extractSlice, key);
      const cleanSummary = digest.summary.trim();
      digestHandle = digest.handle.startsWith('ep/') ? digest.handle : `ep/${digest.handle}`;

      if (!prior && cleanSummary && params.storage && params.scope) {
        const nowIso = params.nowIso ?? new Date().toISOString();
        const registeredHandle = params.storage.registerEpisodeDigest({
          digestId: digestHandle.replace(/^ep\//, ''),
          roleId: params.scope.roleId,
          audienceId: params.scope.audienceId,
          visibility: params.scope.visibility,
          ownerPersonId: params.scope.ownerPersonId ?? null,
          title: `Episode ${plan.foldRange.startSeq}..${plan.foldRange.endSeq}`,
          summary: cleanSummary,
          sessionId: session.id,
          startSeq: plan.foldRange.startSeq,
          endSeq: plan.foldRange.endSeq,
          derivedMemoryHandles: extractedHandles,
          nowIso,
        });
        digestHandle = registeredHandle;

        // Index episode digest vector for semantic recall as well
        try {
          const embedder = params.embedder ?? createDefaultEmbeddingProvider();
          const emb = await embedder.embedOne(cleanSummary);
          const epMemId = `ep_${registeredHandle.replace(/^ep\//, '')}`;
          params.storage.upsertMemoryVecChunk({
            memId: epMemId,
            chunkSeq: 0,
            chunkText: cleanSummary,
            modelId: emb.modelId,
            embedding: emb.vector,
            contentHash: embeddingContentHash(cleanSummary),
          });
        } catch {
          // Non-fatal
        }
      }

      if (!cleanSummary) digestHandle = null;
      const digestText = cleanSummary
        ? `[Episode digest ${digestHandle} — background continuity only]\n${cleanSummary}`
        : '[No dialogue in this checkpoint]';

      params.onStage?.('surface');
      replacementSeq = session.append('user/message', {
        role: 'user',
        content: [{ type: 'text', text: digestText }],
        source: { kind: 'compact-checkpoint' },
        surfaceOp: {
          op: 'replace',
          startSeq: plan.foldRange.startSeq,
          endSeq: plan.foldRange.endSeq,
        },
        sourceEventSeqs: plan.foldRange.sourceSeqs,
      });
      folded = true;
      newWatermarkSeq = plan.foldRange.endSeq;
    }

    // Step 3: Clean up isolated expired <cue> nodes in retained tail via native single-seq replace
    params.onStage?.('cue-cleanup');
    for (const seq of plan.isolatedCueSeqsToNeutralize) {
      session.append('user/message', {
        role: 'user',
        content: [{ type: 'text', text: '[expired turn cue]' }],
        source: { kind: 'compact-checkpoint' },
        surfaceOp: {
          op: 'replace',
          startSeq: seq,
          endSeq: seq,
        },
        sourceEventSeqs: [seq],
      });
    }

    return {
      folded,
      cuesCleaned: plan.isolatedCueSeqsToNeutralize.length,
      newWatermarkSeq,
      digestHandle,
      extractedHandles,
      replacementSeq,
    };
  }
}


//# sourceURL=packages\memory\src\compactor.ts