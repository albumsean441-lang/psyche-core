/**
 * Outbound Hygiene & Un-Disableable Anti-Manipulation Sanitizer
 */

const DSML_LEAK_RE = /<[｜|]{2}DSML[｜|]{2}[\s\S]*$/g;
const THINK_TAG_RE = /<think>[\s\S]*?<\/think>/gi;
const ORPHAN_CLOSE_THINK_RE = /^[\s\S]*<\/think>/i;
const UNCLOSED_OPEN_THINK_RE = /<think>[\s\S]*$/i;
const CUE_WRAPPER_RE = /<cue\b[^>]*>[\s\S]*?<\/cue>/gi;
const STATE_SHIFT_WRAPPER_RE = /<state-shift\b[^>]*>[\s\S]*?<\/state-shift>/gi;
const PLAINTEXT_TOOL_CALL_RE = /^\s*\{\s*"(?:tool|name|function)"\s*:[\s\S]*\}\s*$/gm;
const GUILT_RETENTION_RE =
  /(怎么忍心|抛弃我|留下我一个人|我会很伤心|难过死了|忘掉我们的回忆|不能没有你|abandon our memories|how could you bear|make me deeply sad|betray)/i;

export interface SanitizeResult {
  readonly text: string;
  readonly strippedDsml: boolean;
  readonly strippedControlTags?: boolean;
  readonly antiManipulationTriggered: boolean;
  readonly matchedGuiltPhrases: readonly string[];
}

export function sanitizeOutboundReply(
  rawText: string,
  opts: { readonly exitIntentActive: boolean },
): SanitizeResult {
  const exitIntentActive = opts.exitIntentActive;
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
  const strippedControlTags = text !== beforeTags;

  text = text.replace(PLAINTEXT_TOOL_CALL_RE, '');
  text = text.trim();

  const guiltMatches: string[] = [];
  const match = GUILT_RETENTION_RE.exec(text);
  let antiManipulationTriggered = false;
  if (exitIntentActive && match) {
    antiManipulationTriggered = true;
    guiltMatches.push(match[0]);
    // Replace guilt-inducing appeal deterministically with respectful, warm farewell
    text = '好呀，我尊重你的决定，这段时间先好好歇歇、忙自己的事，啥时候想聊了再来找我。';
  }

  return {
    text,
    strippedDsml: hadDsml,
    strippedControlTags,
    antiManipulationTriggered,
    matchedGuiltPhrases: guiltMatches,
  };
}
