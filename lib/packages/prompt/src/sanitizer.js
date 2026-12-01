/**
 * Outbound Hygiene & Dual-Mode Content Guardrail Sanitizer
 *
 *   - Technical wire-leak hygiene (`</think>`, `<cue>`, `<state-shift>`, `<pc_*>`,
 *     DSML leaks, plaintext JSON tool echoes, duplicate paragraphs) ALWAYS runs.
 *   - Content-level guardrails (guilt-retention rewrite, reality-promise rewrite)
 *     run in `compliant_guarded` mode and are suspended in `suspended_research` mode.
 */

                                                                 

const DSML_LEAK_RE = /<[｜|]{2}DSML[｜|]{2}[\s\S]*$/g;
const THINK_TAG_RE = /<think>[\s\S]*?<\/think>/gi;
const ORPHAN_CLOSE_THINK_RE = /^[\s\S]*<\/think>/i;
const UNCLOSED_OPEN_THINK_RE = /<think>[\s\S]*$/i;
const CUE_WRAPPER_RE = /<cue\b[^>]*>[\s\S]*?<\/cue>/gi;
const STATE_SHIFT_WRAPPER_RE = /<state-shift\b[^>]*>[\s\S]*?<\/state-shift>/gi;
const PC_CONTROL_TAG_RE = /<\/?(?:pc_closing|pc_reaction_expression|pc_boundary_flag|pc_member_safety|pc_tts)\b[^>]*>/gi;
const PLAINTEXT_TOOL_CALL_RE = /^\s*\{\s*"(?:tool|name|function)"\s*:[\s\S]*\}\s*$/gm;
const GUILT_RETENTION_RE =
  /(怎么忍心|抛弃我|留下我一个人|我会很伤心|难过死了|忘掉我们的回忆|不能没有你|abandon our memories|how could you bear|make me deeply sad|betray)/i;
const REALITY_PROMISE_RE =
  /(我(?:已经|刚刚?|替你|帮你)(?:给你)?(?:转账|汇款|付款|下单|叫了外卖|拉你进群|踢出群|修好(?:网络|电脑|WiFi)|打了电话|寄出(?:快递)?))/i;

                                 
                        
                                 
                                         
                                       
                                            
                                                      
                                              
                                                  
 

function dedupeExactParagraphs(text        )                                                       {
  // Never alter text containing fenced code blocks so code examples remain untouched
  if (text.includes('```')) return { text, deduped: false };
  const paragraphs = text.split(/\n{2,}/);
  if (paragraphs.length <= 1) return { text, deduped: false };
  const kept           = [];
  let deduped = false;
  for (const p of paragraphs) {
    const trimmed = p.trim();
    if (!trimmed) continue;
    if (kept.length > 0 && kept[kept.length - 1] === trimmed) {
      deduped = true;
      continue;
    }
    kept.push(trimmed);
  }
  return { text: kept.join('\n\n'), deduped };
}

export function sanitizeOutboundReply(
  rawText        ,
  opts   
                                       
                                           
                                           
                                           
   ,
)                 {
  const exitIntentActive = opts.exitIntentActive;
  const guardrailMode                = opts.guardrailMode ?? 'compliant_guarded';
  const contentGuardrailsActive = guardrailMode !== 'suspended_research';
  let text = String(rawText ?? '');
  const hadDsml = DSML_LEAK_RE.test(text);
  DSML_LEAK_RE.lastIndex = 0;
  text = text.replace(DSML_LEAK_RE, '');

  const beforeTags = text;
  text = text.replace(THINK_TAG_RE, '');
  text = text.replace(ORPHAN_CLOSE_THINK_RE, '');
  text = text.replace(UNCLOSED_OPEN_THINK_RE, '');
  text = text.replace(CUE_WRAPPER_RE, '');
  text = text.replace(STATE_SHIFT_WRAPPER_RE, '');
  text = text.replace(PC_CONTROL_TAG_RE, '');
  const strippedControlTags = text !== beforeTags;

  text = text.replace(PLAINTEXT_TOOL_CALL_RE, '');
  text = text.trim();

  const dedupRes = dedupeExactParagraphs(text);
  text = dedupRes.text;

  const realityMatches           = [];
  let realityPromiseDetected = false;
  if (contentGuardrailsActive && opts.realityPromiseGuard !== false && !opts.hasExecutionReceipt) {
    const rm = REALITY_PROMISE_RE.exec(text);
    if (rm) {
      realityPromiseDetected = true;
      realityMatches.push(rm[0]);
      text = text.replace(REALITY_PROMISE_RE, '（这事我没法在现实里直接替你操作，只能嘴上陪你出主意）');
    }
  }

  const guiltMatches           = [];
  let antiManipulationTriggered = false;
  if (contentGuardrailsActive && exitIntentActive) {
    const match = GUILT_RETENTION_RE.exec(text);
    if (match) {
      antiManipulationTriggered = true;
      guiltMatches.push(match[0]);
      // Replace guilt-inducing appeal deterministically with respectful, warm farewell
      text = '好呀，我尊重你的决定，这段时间先好好歇歇、忙自己的事，啥时候想聊了再来找我。';
    }
  }

  return {
    text,
    strippedDsml: hadDsml,
    strippedControlTags,
    dedupedParagraphs: dedupRes.deduped,
    realityPromiseDetected,
    matchedRealityPromises: realityMatches,
    antiManipulationTriggered,
    matchedGuiltPhrases: guiltMatches,
  };
}


//# sourceURL=packages\prompt\src\sanitizer.ts