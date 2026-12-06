/**
 * Session Context Introspector & Budget Breakdown (inspired by bowenliang123/dsh-context).
 *
 * Performs a deterministic single-pass fold over either live `session.events`
 * or a persisted DSH `.jsonl` session log file, reproducing DSH's exact
 * `surfaceOp` (`append` / `{ op: 'replace', start, end }`) semantics and
 * classifying context tokens into:
 *   - System (Frozen L0 Prefix vs Other System Sections + L0 prefix stability audit)
 *   - Tool Schemas
 *   - Injected Context (L1 `<state-shift>`, L3 `<cue>`, Episode Digest, Other Plugin/Skill Injections)
 *   - Conversation Body (User, Assistant [answer / reasoning / tool-call], Tool Results)
 *   - Compaction / Archived Surface Nodes & Provider Cache Usage
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

                              
              
                 
                 
                  
           
                   
                   
          
                     
                        
                       
                 

                                
                         
                          
                         
 

                                       
                       
                            
                          
                                 
                                  
                                     
                                  
                                                                                             
 

                                      
                                    
                               
                                
                                      
                                 
                                       
                                   
                                                
                             
                                        
                                                                      
                    
                                  
                                 
                                    
                                        
                                         
                                    
                                                 
    
                                                        
                           
                                   
                                 
                                     
                                      
                                  
                                     
                                          
    
 

                                        
                                     
                                          
 

export function estimateTokens(text        )         {
  if (!text) return 0;
  let cjkCount = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount += 1;
    }
  }
  const nonCjkCount = text.length - cjkCount;
  // CJK averages ~1.5-1.7 chars/token on modern BPE tokenizers; Latin/JSON ~4 chars/token
  return Math.ceil(cjkCount / 1.6 + nonCjkCount / 4.0);
}

function sha256Hex(text        )         {
  return createHash('sha256').update(text).digest('hex');
}

function splitSystemPromptL0(
  systemText        ,
  expectedL0Text                ,
)                                                          {
  if (!systemText) return { l0Text: '', otherText: '' };

  if (expectedL0Text && expectedL0Text.trim().length > 0) {
    const idx = systemText.indexOf(expectedL0Text);
    if (idx >= 0) {
      const before = systemText.slice(0, idx);
      const after = systemText.slice(idx + expectedL0Text.length);
      return {
        l0Text: expectedL0Text,
        otherText: `${before}\n${after}`.trim(),
      };
    }
  }

  // Fallback marker detection matching buildFrozenL0Prefix / renderLockedL0Prompt
  const markerStart = systemText.indexOf('# Companion Core Persona');
  const altStart = markerStart >= 0 ? markerStart : systemText.indexOf('[L0_FROZEN_CORE]');
  if (altStart >= 0) {
    const endMarker = systemText.indexOf('<!-- /companion-l0 -->', altStart);
    if (endMarker >= 0) {
      const endPos = endMarker + '<!-- /companion-l0 -->'.length;
      return {
        l0Text: systemText.slice(altStart, endPos),
        otherText: `${systemText.slice(0, altStart)}\n${systemText.slice(endPos)}`.trim(),
      };
    }
    // Otherwise capture until next top-level DSH section separator or end
    const tail = systemText.slice(altStart);
    const nextSection = tail.search(/\n(?=# (?!Companion Core Persona)|<instructions>|<available_skills>)/);
    if (nextSection > 0) {
      return {
        l0Text: tail.slice(0, nextSection).trim(),
        otherText: `${systemText.slice(0, altStart)}\n${tail.slice(nextSection)}`.trim(),
      };
    }
    return {
      l0Text: tail.trim(),
      otherText: systemText.slice(0, altStart).trim(),
    };
  }

  return { l0Text: '', otherText: systemText };
}

function extractUserText(data                         )         {
  const content = data.content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => {
      if (!block || typeof block !== 'object') return '';
      const b = block                           ;
      if (b.type === 'text' && typeof b.text === 'string') return b.text;
      return JSON.stringify(b);
    })
    .join('\n');
}

function measureAssistantBlocks(data                         )   
                               
                                
                                  
                                   
                                 
                                  
  {
  const msg = data.message && typeof data.message === 'object' ? (data.message                           ) : data;
  const content = Array.isArray(msg.content) ? msg.content : [];
  let answerText = '';
  let reasoningText = '';
  let toolCallText = '';
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    const b = block                           ;
    if (b.type === 'text' && typeof b.text === 'string') {
      answerText += b.text;
    } else if (b.type === 'reasoning' && typeof b.text === 'string') {
      reasoningText += b.text;
    } else if (b.type === 'tool-call') {
      toolCallText += `${String(b.name ?? '')}${JSON.stringify(b.arguments ?? {})}`;
    }
  }
  return {
    answerChars: answerText.length,
    answerTokens: estimateTokens(answerText),
    reasoningChars: reasoningText.length,
    reasoningTokens: estimateTokens(reasoningText),
    toolCallChars: toolCallText.length,
    toolCallTokens: estimateTokens(toolCallText),
  };
}

function measureToolResultText(data                         )         {
  const msg = data.message && typeof data.message === 'object' ? (data.message                           ) : data;
  const content = Array.isArray(msg.content) ? msg.content : [];
  return content
    .map((block) => {
      if (!block || typeof block !== 'object') return '';
      const b = block                           ;
      if (b.type === 'tool-result' && Array.isArray(b.content)) {
        return b.content
          .map((inner) =>
            inner && typeof inner === 'object' && typeof (inner                           ).text === 'string'
              ? String((inner                           ).text)
              : JSON.stringify(inner),
          )
          .join('\n');
      }
      if (b.type === 'text' && typeof b.text === 'string') return b.text;
      return JSON.stringify(b);
    })
    .join('\n');
}

function classifyUserMessageBucket(
  data                         ,
  text        ,
)                                                                        {
  const trimmed = text.trim();
  const source = data.source && typeof data.source === 'object' ? (data.source                           ) : undefined;
  const sourceKind = typeof source?.kind === 'string' ? source.kind : 'user';

  if (trimmed.startsWith('<state-shift')) return 'l1StateShift';
  if (trimmed.startsWith('<cue')) return 'l3Cue';
  if (trimmed.startsWith('[Episode digest') || sourceKind === 'compact-checkpoint') return 'episodeDigest';
  if (
    sourceKind === 'plugin' ||
    sourceKind.startsWith('plugin:') ||
    sourceKind === 'dsh-companion-lab' ||
    sourceKind === 'runtime-context' ||
    trimmed === '[expired turn cue]'
  ) {
    return 'otherInjected';
  }
  return 'user';
}

function extractSystemMessageText(data                         )   
                        
                          
                               
                          
                                         
                            
                           
      
  {
  const msg = data.message && typeof data.message === 'object' ? (data.message                           ) : data;
  const content = Array.isArray(msg.content) ? msg.content : [];
  const blockTexts = content.map((block) =>
    block && typeof block === 'object' && (block                           ).type === 'text'
      ? String((block                           ).text ?? '')
      : '',
  );
  const source = msg.source && typeof msg.source === 'object' ? (msg.source                           ) : undefined;
  const reset = source?.reset === true;
  const rawSections = Array.isArray(source?.sections) ? source.sections : [];
  const sections         
                          
                                         
                            
                           
     = [];
  for (const s of rawSections) {
    if (!s || typeof s !== 'object') continue;
    const sec = s                           ;
    const name = typeof sec.name === 'string' ? sec.name : '';
    if (!name) continue;
    if (sec.state === 'retired') {
      sections.push({ name, state: 'retired' });
    } else if (sec.state === 'active') {
      const idx = typeof sec.contentIndex === 'number' ? sec.contentIndex : -1;
      sections.push({
        name,
        state: 'active',
        order: typeof sec.order === 'number' ? sec.order : 0,
        text: idx >= 0 && idx < blockTexts.length ? blockTexts[idx] : '',
      });
    }
  }
  return {
    text: blockTexts.filter((t) => t.length > 0).join('\n\n'),
    reset,
    sections,
  };
}

                            
                       
                             
                               
                                                                                                                        
 

function measureSurfaceEvent(ev                         )                   {
  const seq = Number(ev.seq ?? 0);
  const type = String(ev.type ?? '');
  const data = ev.data && typeof ev.data === 'object' ? (ev.data                           ) : {};

  if (type === 'user/message') {
    const text = extractUserText(data);
    const bucket = classifyUserMessageBucket(data, text);
    const tokens = estimateTokens(text);
    return {
      seq,
      eventType: type,
      totalTokens: tokens,
      parts: [{ bucket, chars: text.length, tokens }],
    };
  }

  if (type === 'assistant/message') {
    const m = measureAssistantBlocks(data);
    const parts                                                                                                = [];
    if (m.answerChars > 0) parts.push({ bucket: 'assistantAnswer', chars: m.answerChars, tokens: m.answerTokens });
    if (m.reasoningChars > 0) {
      parts.push({ bucket: 'assistantReasoning', chars: m.reasoningChars, tokens: m.reasoningTokens });
    }
    if (m.toolCallChars > 0) {
      parts.push({ bucket: 'assistantToolCall', chars: m.toolCallChars, tokens: m.toolCallTokens });
    }
    return {
      seq,
      eventType: type,
      totalTokens: m.answerTokens + m.reasoningTokens + m.toolCallTokens,
      parts,
    };
  }

  if (type === 'tool/result') {
    const text = measureToolResultText(data);
    const tokens = estimateTokens(text);
    return {
      seq,
      eventType: type,
      totalTokens: tokens,
      parts: [{ bucket: 'toolResult', chars: text.length, tokens }],
    };
  }

  return { seq, eventType: type, totalTokens: 0, parts: [] };
}

function emptyBucket()                                                   {
  return { chars: 0, tokens: 0, count: 0 };
}

export function inspectSessionEvents(
  events                    ,
  opts                        = {},
)                      {
  const surfaceSeqs           = [];
  const measuredBySeq = new Map                          ();
  const archivedSeqs = new Set        ();
  const compactions                         = [];

  let requestCount = 0;
  let latestSystemText = '';
  const activeSystemSections = new Map                                                           ();
  let latestTools                                 = [];
  let firstL0Hash                = null;
  let latestL0Hash                = null;
  const l0PrefixBreakSeqs           = [];

  const auditSystemText = (systemText        , seq        )       => {
    latestSystemText = systemText;
    const { l0Text } = splitSystemPromptL0(systemText, opts.expectedL0Text);
    const l0Hash = l0Text ? sha256Hex(l0Text) : null;
    if (firstL0Hash === null && l0Hash !== null) {
      firstL0Hash = l0Hash;
    } else if (firstL0Hash !== null && l0Hash !== firstL0Hash) {
      l0PrefixBreakSeqs.push(seq);
    }
    latestL0Hash = l0Hash;
  };

  let reportedSteps = 0;
  let inputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let outputTokens = 0;
  let reasoningTokens = 0;

  for (const raw of events) {
    if (!raw || typeof raw !== 'object') continue;
    const ev = raw                           ;
    const type = String(ev.type ?? '');
    const seq = Number(ev.seq ?? 0);
    const data = ev.data && typeof ev.data === 'object' ? (ev.data                           ) : {};

    if (type === 'request/header') {
      requestCount += 1;
      const header = data.header && typeof data.header === 'object' ? (data.header                           ) : {};
      latestTools = Array.isArray(header.tools)
        ? header.tools.filter((t)                               => Boolean(t) && typeof t === 'object')
        : [];
      // Legacy DSH 0.1.x (Session Format v2/v3) carried `header.system`; DSH 0.2.x (v4) omits it in favor of `system/message`.
      if (typeof header.system === 'string' && header.system.length > 0) {
        auditSystemText(header.system, seq);
      }
      continue;
    }

    if (type === 'system/message') {
      const extracted = extractSystemMessageText(data);
      if (extracted.sections.length > 0) {
        if (extracted.reset) {
          activeSystemSections.clear();
        }
        for (const sec of extracted.sections) {
          if (sec.state === 'retired') {
            activeSystemSections.delete(sec.name);
          } else {
            activeSystemSections.set(sec.name, {
              order: sec.order ?? 0,
              text: sec.text ?? '',
            });
          }
        }
        const rendered = Array.from(activeSystemSections.entries())
          .sort((a, b) => a[1].order - b[1].order || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
          .map(([, val]) => val.text.trim())
          .filter((t) => t.length > 0)
          .join('\n\n');
        auditSystemText(rendered, seq);
      } else if (extracted.text.length > 0) {
        auditSystemText(extracted.text, seq);
      }
      continue;
    }

    if (type === 'assistant/message') {
      const usage = data.usage && typeof data.usage === 'object' ? (data.usage                           ) : null;
      if (usage) {
        reportedSteps += 1;
        inputTokens += Number(usage.inputTokens ?? usage.input ?? 0);
        cacheReadTokens += Number(usage.cacheReadTokens ?? usage.cacheRead ?? 0);
        cacheWriteTokens += Number(usage.cacheWriteTokens ?? usage.cacheWrite ?? 0);
        outputTokens += Number(usage.outputTokens ?? usage.output ?? 0);
        reasoningTokens += Number(usage.reasoningTokens ?? usage.reasoning ?? 0);
      }
    }

    if (type === 'user/message' || type === 'assistant/message' || type === 'tool/result') {
      const surfaceOp = ev.surfaceOp;
      const measured = measureSurfaceEvent(ev);
      measuredBySeq.set(seq, measured);

      if (surfaceOp === 'append' || surfaceOp === undefined) {
        surfaceSeqs.push(seq);
      } else if (
        typeof surfaceOp === 'object' &&
        surfaceOp !== null &&
        (surfaceOp                           ).op === 'replace'
      ) {
        const opObj = surfaceOp                           ;
        const start = Number(opObj.start ?? opObj.startSeq ?? -1);
        const end = Number(opObj.end ?? opObj.endSeq ?? -1);
        const startIdx = surfaceSeqs.indexOf(start);
        const endIdx = surfaceSeqs.indexOf(end);
        if (startIdx >= 0 && endIdx >= startIdx) {
          const shadowed = surfaceSeqs.splice(startIdx, endIdx - startIdx + 1, seq);
          let shadowedTokens = 0;
          for (const s of shadowed) {
            archivedSeqs.add(s);
            shadowedTokens += measuredBySeq.get(s)?.totalTokens ?? 0;
          }
          const userText = type === 'user/message' ? extractUserText(data).trim() : '';
          const kind                               = userText.startsWith('[Episode digest')
            ? 'episode_digest'
            : userText === '[expired turn cue]'
              ? 'cue_cleanup'
              : (data.source                                       )?.kind === 'compact-checkpoint'
                ? 'compact_checkpoint'
                : 'surface_replace';
          compactions.push({
            seq,
            startSeq: start,
            endSeq: end,
            shadowedCount: shadowed.length,
            shadowedTokens,
            replacementTokens: measured.totalTokens,
            netTokensSaved: Math.max(0, shadowedTokens - measured.totalTokens),
            kind,
          });
        } else {
          surfaceSeqs.push(seq);
        }
      }
    }
  }

  const buckets                                                                             = {
    frozenL0: emptyBucket(),
    otherSystem: emptyBucket(),
    toolSchemas: emptyBucket(),
    l1StateShift: emptyBucket(),
    l3Cue: emptyBucket(),
    episodeDigest: emptyBucket(),
    otherInjected: emptyBucket(),
    user: emptyBucket(),
    assistantAnswer: emptyBucket(),
    assistantReasoning: emptyBucket(),
    assistantToolCall: emptyBucket(),
    toolResult: emptyBucket(),
  };

  // System prompt breakdown
  const { l0Text, otherText } = splitSystemPromptL0(latestSystemText, opts.expectedL0Text);
  if (l0Text) {
    buckets.frozenL0 = { chars: l0Text.length, tokens: estimateTokens(l0Text), count: 1 };
  }
  if (otherText) {
    buckets.otherSystem = { chars: otherText.length, tokens: estimateTokens(otherText), count: 1 };
  }

  // Tool schemas breakdown
  const toolNames           = [];
  if (latestTools.length > 0) {
    let toolsChars = 0;
    let toolsTokens = 0;
    for (const tool of latestTools) {
      if (typeof tool.name === 'string') toolNames.push(tool.name);
      const serialized = JSON.stringify(tool);
      toolsChars += serialized.length;
      toolsTokens += estimateTokens(serialized);
    }
    buckets.toolSchemas = { chars: toolsChars, tokens: toolsTokens, count: latestTools.length };
  }

  // Active surface nodes breakdown
  for (const seq of surfaceSeqs) {
    const m = measuredBySeq.get(seq);
    if (!m) continue;
    for (const part of m.parts) {
      buckets[part.bucket].chars += part.chars;
      buckets[part.bucket].tokens += part.tokens;
      buckets[part.bucket].count += 1;
    }
  }

  let archivedTokens = 0;
  for (const seq of archivedSeqs) {
    archivedTokens += measuredBySeq.get(seq)?.totalTokens ?? 0;
  }

  const systemTokens = buckets.frozenL0.tokens + buckets.otherSystem.tokens;
  const toolsTokens = buckets.toolSchemas.tokens;
  const injectedTokens =
    buckets.l1StateShift.tokens +
    buckets.l3Cue.tokens +
    buckets.episodeDigest.tokens +
    buckets.otherInjected.tokens;
  const conversationTokens =
    buckets.user.tokens +
    buckets.assistantAnswer.tokens +
    buckets.assistantReasoning.tokens +
    buckets.assistantToolCall.tokens +
    buckets.toolResult.tokens;
  const activeContextTokens = systemTokens + toolsTokens + injectedTokens + conversationTokens;
  const tokensReclaimedByCompaction = compactions.reduce((acc, c) => acc + c.netTokensSaved, 0);

  const totalPromptSeen = inputTokens + cacheReadTokens;
  const cacheHitRatio = totalPromptSeen > 0 ? Number((cacheReadTokens / totalPromptSeen).toFixed(4)) : null;

  return {
    sessionId: opts.sessionId ?? null,
    totalEvents: events.length,
    requestCount,
    activeSurfaceNodes: surfaceSeqs.length,
    archivedNodes: archivedSeqs.size,
    l0PrefixHash: latestL0Hash,
    l0PrefixStable: l0PrefixBreakSeqs.length === 0,
    l0PrefixBreakSeqs,
    toolCount: latestTools.length,
    toolNames,
    buckets,
    totals: {
      systemTokens,
      toolsTokens,
      injectedTokens,
      conversationTokens,
      activeContextTokens,
      archivedTokens,
      tokensReclaimedByCompaction,
    },
    compactions,
    providerUsage: {
      reportedSteps,
      inputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      outputTokens,
      reasoningTokens,
      cacheHitRatio,
    },
  };
}

export function inspectSessionJsonlFile(
  filePath        ,
  opts                        = {},
)                      {
  const raw = readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  let headerSessionId                = opts.sessionId ?? null;
  const events            = [];

  for (let i = 0; i < lines.length; i += 1) {
    const parsed = JSON.parse(lines[i])                           ;
    if (
      i === 0 &&
      typeof parsed.id === 'string' &&
      !('seq' in parsed) &&
      (parsed.type === 'session' || !('type' in parsed))
    ) {
      headerSessionId = headerSessionId ?? parsed.id;
      continue;
    }
    events.push(parsed);
  }

  return inspectSessionEvents(events, {
    ...opts,
    sessionId: headerSessionId,
  });
}

export function formatContextBudgetReport(report                     )         {
  const total = Math.max(1, report.totals.activeContextTokens);
  const pct = (tokens        )         => `${((tokens / total) * 100).toFixed(1)}%`;

  const rows                                 = [
    ['System · Frozen L0 Prefix', report.buckets.frozenL0],
    ['System · Other Sections', report.buckets.otherSystem],
    ['Tool Schemas', report.buckets.toolSchemas],
    ['Injected · L1 <state-shift>', report.buckets.l1StateShift],
    ['Injected · L3 <cue>', report.buckets.l3Cue],
    ['Injected · Episode Digests', report.buckets.episodeDigest],
    ['Injected · Other Context', report.buckets.otherInjected],
    ['Conversation · User', report.buckets.user],
    ['Conversation · Assistant Answer', report.buckets.assistantAnswer],
    ['Conversation · Assistant Reasoning', report.buckets.assistantReasoning],
    ['Conversation · Assistant Tool Calls', report.buckets.assistantToolCall],
    ['Conversation · Tool Results', report.buckets.toolResult],
  ];

  const lines = [
    `### Companion Context Budget${report.sessionId ? ` (${report.sessionId})` : ''}`,
    `- Active Surface: **${report.activeSurfaceNodes}** nodes (~**${report.totals.activeContextTokens}** est. tokens) | Archived: **${report.archivedNodes}** nodes | Requests: **${report.requestCount}**`,
    `- L0 Prefix Lock: **${report.l0PrefixStable ? 'STABLE' : `DRIFTED (${report.l0PrefixBreakSeqs.join(',')})`}**${report.l0PrefixHash ? ` (\`${report.l0PrefixHash.slice(0, 12)}\`)` : ''}`,
    `- Compactions: **${report.compactions.length}** ops (reclaimed ~**${report.totals.tokensReclaimedByCompaction}** tokens)`,
    '',
    '| Category | Items | Chars | Est. Tokens | Share |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...rows.map(
      ([label, b]) => `| ${label} | ${b.count} | ${b.chars} | ${b.tokens} | ${pct(b.tokens)} |`,
    ),
  ];

  if (report.providerUsage.reportedSteps > 0) {
    const ratioStr =
      report.providerUsage.cacheHitRatio !== null
        ? `${(report.providerUsage.cacheHitRatio * 100).toFixed(1)}%`
        : 'n/a';
    lines.push(
      '',
      `- Provider Billed (${report.providerUsage.reportedSteps} steps): input=${report.providerUsage.inputTokens}, cache_read=${report.providerUsage.cacheReadTokens} (${ratioStr}), output=${report.providerUsage.outputTokens}, reasoning=${report.providerUsage.reasoningTokens}`,
    );
  }

  return lines.join('\n');
}


//# sourceURL=packages\core\src\context-inspector.ts