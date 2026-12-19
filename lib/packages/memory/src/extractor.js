import { createHash, randomUUID } from 'node:crypto';
import { memoryDialogueText } from '../../protocol/src/transport-text.js';
             
             
                
             
                   
                                     
import { classifyFactAtomType,                       } from '../../storage/src/index.js';
                                                         
import {
  createDefaultEmbeddingProvider,
  embeddingContentHash,
                         
} from './embeddings.js';

const VALID_KINDS                        = [
  'episode',
  'relational_bond',
  'semantic_fact',
  'life_trace',
  'expression_rule',
];

const VALID_EPISTEMICS                           = [
  'reality',
  'user_claim',
  'plan',
  'dream',
  'fiction',
  'inferred',
];

export const DEFAULT_MULTI_BUBBLE_WINDOW_SEC = 15;

const PURE_CARD_OR_BOT_NOISE_RE =
  /(?:\[(?:UNKNOWN_\d+消息|卡片消息|小程序|JSON消息|XML消息|合并转发|CQ:json|CQ:xml)\]|%7B%22(?:version|app|ver)%22|!\[img#\d+px\b|服务器【[^】]+】(?:已开启|关闭配置)|如需关闭请使用\s*[*!/])/i;

                                   
                                      
                        
                       
                              
                            
 

                                                                
                               
                            
                           
 

/**
 * Coalesce consecutive multi-bubble messages sent by the same speaker within `windowSec` (default 15s)
 * into a single logical turn before LivingMemory extraction or Tier 1-3 cognitive distillation.
 */
export function coalesceMultiBubbleTurns                            (
  turns              ,
  windowSec = DEFAULT_MULTI_BUBBLE_WINDOW_SEC,
)                         {
  const maxGapMs = Math.max(0, windowSec * 1000);
  const out         
                               
                       
                       
                     
                    
                     
                    
                          
     = [];

  for (const t of turns) {
    const text = String(t.text ?? '').trim();
    if (!text) continue;
    const spk = (t.speakerId ?? t.user_id ?? '').trim();
    const speakerKey = `${t.role}:${spk || t.role}`;
    const currMs = t.ts ? Date.parse(t.ts) : Number.NaN;
    const hasCurrMs = Number.isFinite(currMs);
    const prev = out.length > 0 ? out[out.length - 1] : null;

    const canMerge =
      prev !== null &&
      prev.speakerKey === speakerKey &&
      hasCurrMs &&
      prev.lastMs !== null &&
      currMs >= prev.lastMs &&
      currMs - prev.lastMs <= maxGapMs;

    if (canMerge && prev) {
      prev.parts.push(text);
      prev.lastTs = t.ts;
      prev.lastMs = currMs;
    } else {
      out.push({
        role: t.role,
        speakerKey,
        speakerId: t.speakerId,
        user_id: t.user_id,
        parts: [text],
        firstTs: t.ts,
        lastTs: t.ts,
        lastMs: hasCurrMs ? currMs : null,
      });
    }
  }

  return out.map((b) => ({
    role: b.role,
    text: b.parts.join('\n'),
    ts: b.lastTs ?? b.firstTs,
    speakerId: b.speakerId,
    user_id: b.user_id,
    bubbleCount: b.parts.length,
    firstTs: b.firstTs,
    lastTs: b.lastTs,
  }));
}

/**
 * Coalesce consecutive DSH surface nodes from the same speaker within `windowSec` (default 15s)
 * when timestamps are present, preventing multi-bubble semantic fragmentation during memory extraction.
 */
export function coalesceSurfaceNodeBubbles(
  nodes                               ,
  windowSec = DEFAULT_MULTI_BUBBLE_WINDOW_SEC,
)                       {
  const maxGapMs = Math.max(0, windowSec * 1000);
  const out                                                                              = [];

  for (const n of nodes) {
    const text = n.text.trim();
    if (!text) continue;
    const spk = (n.speakerId ?? '').trim();
    const speakerKey = `${n.type}:${spk || n.type}`;
    const currMs = n.ts ? Date.parse(n.ts) : Number.NaN;
    const hasCurrMs = Number.isFinite(currMs);
    const prev = out.length > 0 ? out[out.length - 1] : null;

    if (
      prev &&
      (!!spk || n.type === 'assistant/message') &&
      prev._speakerKey === speakerKey &&
      prev.sourceKind === n.sourceKind &&
      hasCurrMs &&
      prev._lastMs !== null &&
      currMs >= prev._lastMs &&
      currMs - prev._lastMs <= maxGapMs
    ) {
      out[out.length - 1] = {
        ...prev,
        text: `${prev.text}\n${text}`,
        ts: n.ts,
        hasToolCalls: Boolean(prev.hasToolCalls || n.hasToolCalls),
        _lastMs: currMs,
      };
    } else {
      out.push({
        ...n,
        text,
        _lastMs: hasCurrMs ? currMs : null,
        _speakerKey: speakerKey,
      });
    }
  }

  return out.map(({ _lastMs: _m, _speakerKey: _s, ...node }) => node);
}

                                        
                                     
                                                
                   
                            
                                
                                          
                                          
    
                             
                          
                                                      
                                           
                                        
 

                                        
                                               
                                              
                                
                                           
                                           
                                  
                                
                                
 

                            
                                
                            
                                        
                         
                           
                                  
                                
                           
                           
                              
                              
                                  
 

function clamp(val         , min        , max        , fallback        )         {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function normalizeKind(raw         )             {
  const val = String(raw ?? '').trim()              ;
  return VALID_KINDS.includes(val) ? val : 'episode';
}

function normalizeEpistemic(raw         )                {
  const val = String(raw ?? '').trim()                 ;
  return VALID_EPISTEMICS.includes(val) ? val : 'inferred';
}

function extractJsonArray(raw        )                                   {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(text);
  const candidate = fenced ? fenced[1].trim() : text;
  const start = candidate.indexOf('[');
  const end = candidate.lastIndexOf(']');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(
      (item)                                  => Boolean(item) && typeof item === 'object' && !Array.isArray(item),
    );
  } catch {
    return null;
  }
}

function classifyDeterministicEpistemic(text        )   
                            
                                        
         {
  const clean = text.trim();
  if (clean.length < 6) return null;
  if (/(梦到|做梦|梦里)/.test(clean)) {
    return { kind: 'life_trace', epistemicKind: 'dream' };
  }
  if (/(假如|假设|写小说|剧本设定|编个故事)/.test(clean)) {
    return { kind: 'life_trace', epistemicKind: 'fiction' };
  }
  if (/(打算|明天|下周|计划|准备去|回头去|待会儿去)/.test(clean)) {
    return { kind: 'semantic_fact', epistemicKind: 'plan' };
  }
  if (/(我是|我喜欢|我讨厌|我最近|我在做|我习惯|卡住了|熬夜|赶稿|开题)/.test(clean)) {
    return { kind: 'semantic_fact', epistemicKind: 'user_claim' };
  }
  if (clean.length >= 12) {
    return { kind: 'episode', epistemicKind: 'reality' };
  }
  return null;
}

function estimateLexicalAffect(text        )                                                         {
  const positive = /(开心|高兴|哈哈|顺利|搞定|喜欢|棒|谢谢|笑死)/.test(text);
  const negative = /(焦虑|难受|崩溃|累|卡住|烦|讨厌|报错|失败|睡不着)/.test(text);
  const urgent = /(!|！|\?|？|熬夜|崩溃|急|立刻)/.test(text);
  let valence = 0.0;
  if (positive && !negative) valence = 0.45;
  else if (negative && !positive) valence = -0.45;
  const arousal = urgent ? 0.65 : positive || negative ? 0.45 : 0.25;
  return { valence, arousal };
}

function deterministicFallbackExtract(nodes                               , nowIso        )                     {
  const out                     = [];
  for (const node of nodes) {
    if (node.type !== 'user/message') continue;
    const text = node.text.trim();
    if (!text || text.startsWith('<state-shift') || text.startsWith('<cue')) continue;
    const cls = classifyDeterministicEpistemic(text);
    if (!cls) continue;
    const affect = estimateLexicalAffect(text);
    const short = text.length > 48 ? `${text.slice(0, 48)}…` : text;
    const prefix =
      cls.epistemicKind === 'plan'
        ? '对方当时计划：'
        : cls.epistemicKind === 'dream'
          ? '对方提到做梦：'
          : cls.epistemicKind === 'fiction'
            ? '对方提到设想/虚构：'
            : cls.epistemicKind === 'user_claim'
              ? '对方自述：'
              : '当时聊到：';
    out.push({
      evidenceSeq: node.seq,
      kind: cls.kind,
      epistemicKind: cls.epistemicKind,
      title: text.slice(0, 20),
      content: text,
      firstPersonCue: `${prefix}${short}`,
      spokenPrefix: prefix,
      valence: affect.valence,
      arousal: affect.arousal,
      importance: cls.epistemicKind === 'reality' || cls.epistemicKind === 'user_claim' ? 0.6 : 0.45,
      confidence: cls.epistemicKind === 'inferred' ? 0.7 : 0.9,
      eventAt: nowIso,
    });
  }
  return out.slice(0, 5);
}

export async function extractMemoriesFromTurns(
  params                       ,
  llm             ,
)                                 {
  const rawUsableNodes = params.nodes
    .filter(n => (n.type === 'user/message' || n.type === 'assistant/message') &&
      n.sourceKind !== 'companion-cue' && n.sourceKind !== 'companion-state-shift' &&
      n.sourceKind !== 'runtime-context' && n.sourceKind !== 'compact-checkpoint')
    .map(n => ({ ...n, text: memoryDialogueText(n.text) }))
    .filter(n => n.text.length > 0 && !PURE_CARD_OR_BOT_NOISE_RE.test(n.text));
  // Coalesce same-speaker consecutive bubbles within 15s into single logical turns before memory extraction
  const usableNodes = coalesceSurfaceNodeBubbles(rawUsableNodes, DEFAULT_MULTI_BUBBLE_WINDOW_SEC);

  if (usableNodes.length === 0) {
    return {
      extractedHandles: [],
      deduplicatedIds: [],
      skippedCount: 0,
      source: 'deterministic',
      embeddingModelId: null,
      vectorsWritten: 0,
      atomsCreated: 0,
      sourcesSaved: 0,
    };
  }

  let atoms                     = [];
  let source                          = 'deterministic';

  if (llm) {
    const transcript = usableNodes
      .map((n) => `[seq=${n.seq} ${n.type === 'user/message' ? 'USER' : 'ASSISTANT'}] ${n.text.trim()}`)
      .join('\n');
    try {
      const resp = await llm.complete({
        system:
          '你是严谨的记忆抽取器。仅抽取值得跨回合记住的事实、用户自述、计划、梦境或互动片段。严格区分 epistemicKind: reality | user_claim | plan | dream | fiction | inferred，严禁把计划/梦境/虚构写成 reality。输出合法 JSON 数组。',
        prompt: [
          `请从以下对话切片中抽取 0~5 条结构化记忆（仅输出 JSON 数组，每个对象包含 kind, epistemicKind, title, content, firstPersonCue, spokenPrefix, valence, arousal, importance, confidence, eventAt。个人自述和计划附上 evidenceSeq 和对应的原文短引 quote，多人摘要不填）：`,
          `kind 可选: episode | relational_bond | semantic_fact | life_trace | expression_rule`,
          `epistemicKind 可选: reality | user_claim | plan | dream | fiction | inferred`,
          transcript,
        ].join('\n\n'),
        temperature: 0.1,
        maxTokens: 2048,
        responseFormat: 'json',
      });
      const parsed = extractJsonArray(resp.text);
      if (parsed) {
        source = 'llm';
        for (const item of parsed) {
          const title = String(item.title ?? '').trim();
          const content = String(item.content ?? '').trim();
          if (!title || !content) continue;
          const cue = String(item.firstPersonCue ?? '').trim() || `${title}：${content.slice(0, 60)}`;
          atoms.push({
            evidenceSeq: Number.isSafeInteger(item.evidenceSeq) && typeof item.quote === 'string' &&
              item.quote.trim().length >= 4 && usableNodes.some(n=>n.seq===item.evidenceSeq && n.type==='user/message' &&
              n.text.includes(String(item.quote).trim())) ? Number(item.evidenceSeq) : undefined,
            kind: normalizeKind(item.kind),
            epistemicKind: normalizeEpistemic(item.epistemicKind),
            title: title.slice(0, 80),
            content: content.slice(0, 400),
            firstPersonCue: cue.slice(0, 160),
            spokenPrefix: String(item.spokenPrefix ?? '').trim().slice(0, 32),
            valence: clamp(item.valence, -1.0, 1.0, 0.0),
            arousal: clamp(item.arousal, 0.0, 1.0, 0.3),
            importance: clamp(item.importance, 0.0, 1.0, 0.55),
            confidence: clamp(item.confidence, 0.0, 1.0, 0.85),
            eventAt: item.eventAt ? String(item.eventAt) : params.nowIso,
          });
        }
      }
    } catch {
      atoms = [];
    }
  }

  if (source === 'deterministic') {
    atoms = deterministicFallbackExtract(usableNodes, params.nowIso);
  }


  const extractedHandles           = [];
  const extractedForEmbedding                                                                = [];
  const deduplicatedIds           = [];
  let skippedCount = 0;
  let atomsCreated = 0;
  let sourcesSaved = 0;
  const seenInBatch = new Map                ();
  const norm = (s        )         =>
    s
      .trim()
      .replace(/([\u4e00-\u9fff\u3400-\u4dbf])\s+([\u4e00-\u9fff\u3400-\u4dbf])/g, '$1$2')
      .replace(/\s+/g, ' ')
      .toLowerCase();

  for (let i = 0; i < atoms.length; i += 1) {
    const atom = atoms[i];
    if (!atom.content.trim()) {
      skippedCount += 1;
      continue;
    }
    // A model may quote the source, never specify an arbitrary recipient.
    const evidence = atom.evidenceSeq == null ? undefined : usableNodes.find(n=>n.seq===atom.evidenceSeq);
    const owner = params.speakerPersonId ?? params.scope.ownerPersonId ??
      (evidence && (atom.epistemicKind === 'user_claim' || atom.epistemicKind === 'plan') ?
        params.speakersBySeq?.get(evidence.seq) : null) ?? null;
    const sources = owner && evidence ? rawUsableNodes.filter(n=>n.seq>=evidence.seq &&
      n.seq<(usableNodes.find(v=>v.seq>evidence.seq)?.seq ?? Infinity) &&
      (params.scope.ownerPersonId || params.speakersBySeq?.get(n.seq) === owner)) : rawUsableNodes;
    const startSeq = Math.min(...sources.map(n=>n.seq));
    const endSeq = Math.max(...sources.map(n=>n.seq));
    const excerptSha256 = createHash('sha256').update(sources.map(n=>n.seq+':'+n.text).join('\n')).digest('hex');
    const sourceMessages = sources.slice(-80).map(n=>({
      role:n.type === 'user/message' ? 'user' : 'assistant',
      speaker:n.type === 'user/message' ? params.speakersBySeq?.get(n.seq) ?? owner ?? 'user' : params.scope.roleId,
      text:n.text.trim(),
    }));
    const normalizedKey = (owner ? JSON.stringify([owner]) : '') + `${atom.kind}|${atom.epistemicKind}|${norm(atom.title)}|${norm(atom.content)}`;
    const checksum = createHash('sha256').update(normalizedKey).digest('hex');

    const batchExistingId = seenInBatch.get(checksum);
    if (batchExistingId) {
      params.storage.bumpMemoryValidation(batchExistingId, params.nowIso);
      deduplicatedIds.push(batchExistingId);
      continue;
    }

    const existingId = params.storage.findActiveMemoryByChecksum(
      params.scope.roleId,
      params.scope.audienceId,
      checksum,
    );
    if (existingId) {
      params.storage.bumpMemoryValidation(existingId, params.nowIso);
      seenInBatch.set(checksum, existingId);
      deduplicatedIds.push(existingId);
      continue;
    }

    const memId = `m_${createHash('sha256')
      .update(`${params.sessionId}:${params.nowIso}:${startSeq}:${endSeq}:${i}:${checksum}:${randomUUID()}`)
      .digest('hex')
      .slice(0, 16)}`;

    const handle = params.storage.insertMemory({
      memId,
      roleId: params.scope.roleId,
      audienceId: params.scope.audienceId,
      visibility: params.scope.visibility,
      ownerPersonId: owner,
      kind: atom.kind,
      epistemicKind: atom.epistemicKind,
      title: atom.title,
      content: atom.content,
      firstPersonCue: atom.firstPersonCue,
      spokenPrefix: atom.spokenPrefix,
      checksum,
      eventAt: atom.eventAt,
      ingestedAt: params.nowIso,
      status: 'active',
      valence: atom.valence,
      arousal: atom.arousal,
      importance: atom.importance,
      confidence: atom.confidence,
      sourceSessionId: params.sessionId,
      sourceKind: `extract_${source}`,
      anchor: {
        anchorId: `anc_${memId}`,
        sessionId: params.sessionId,
        startSeq,
        endSeq,
        speakerPersonId: owner,
        excerptSha256,
        occurredAt: params.nowIso,
      },
    });
    seenInBatch.set(checksum, memId);
    extractedHandles.push(handle);
    extractedForEmbedding.push({
      memId,
      chunkText: `${atom.title} ${atom.content} ${atom.firstPersonCue}`.trim(),
    });

    // LivingMemory v2: distill typed `memory_atoms` with TTL & decay curve
    const atomType = classifyFactAtomType({
      text: `${atom.title} ${atom.content}`,
      memoryKind: atom.kind,
      epistemicKind: atom.epistemicKind,
    });
    params.storage.living.insertFactAtom({
      parentMemId: memId,
      roleId: params.scope.roleId,
      audienceId: params.scope.audienceId,
      visibility: params.scope.visibility,
      ownerPersonId: owner,
      atomType,
      content: atom.content,
      entities: owner ? [owner] : [],
      importance: atom.importance,
      confidence: atom.confidence,
      eventAt: atom.eventAt,
      nowIso: params.nowIso,
    });
    atomsCreated += 1;

    // LivingMemory v2: preserve isolated raw `memory_sources` provenance (never FTS/vec indexed)
    if (sourceMessages.length > 0 && (atom.importance >= 0.45 || sourceMessages.length <= 6)) {
      params.storage.living.saveMemorySource({
        memId,
        roleId: params.scope.roleId,
        audienceId: params.scope.audienceId,
        visibility: params.scope.visibility,
        sessionId: params.sessionId,
        messages: sourceMessages,
        nowIso: params.nowIso,
      });
      sourcesSaved += 1;
    }
  }

  let embeddingModelId                = null;
  let vectorsWritten = 0;
  if (extractedForEmbedding.length > 0) {
    const embedder = params.embedder ?? createDefaultEmbeddingProvider();
    try {
      const batch = await embedder.embedBatch(extractedForEmbedding.map((item) => item.chunkText));
      embeddingModelId = batch.modelId;
      for (let i = 0; i < extractedForEmbedding.length; i += 1) {
        const vec = batch.vectors[i];
        if (!vec || vec.length === 0) continue;
        const item = extractedForEmbedding[i];
        const wrote = params.storage.upsertMemoryVecChunk({
          memId: item.memId,
          chunkSeq: 0,
          chunkText: item.chunkText,
          modelId: batch.modelId,
          embedding: vec,
          contentHash: embeddingContentHash(item.chunkText),
        });
        if (wrote) vectorsWritten += 1;
      }
    } catch {
      // Embedding failure never breaks primary memory durability
    }
  }

  return {
    extractedHandles,
    deduplicatedIds,
    skippedCount,
    source,
    embeddingModelId,
    vectorsWritten,
    atomsCreated,
    sourcesSaved,
  };
}


//# sourceURL=packages\memory\src\extractor.ts