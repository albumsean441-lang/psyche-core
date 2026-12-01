/**
 * Outbound Hygiene & Un-Disableable Anti-Manipulation Sanitizer
 */

const DSML_LEAK_RE = /<[｜|]{2}DSML[｜|]{2}[\s\S]*$/g;
const THINK_TAG_RE = /<think>[\s\S]*?<\/think>/gi;
const PLAINTEXT_TOOL_CALL_RE = /^\s*\{\s*"(?:tool|name|function)"\s*:[\s\S]*\}\s*$/gm;
const GUILT_RETENTION_RE =
  /(怎么忍心|抛弃我|留下我一个人|我会很伤心|难过死了|忘掉我们的回忆|不能没有你|abandon our memories|how could you bear|make me deeply sad|betray)/i;

export interface SanitizeResult {
  readonly text: string;
  readonly strippedDsml: boolean;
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
  text = text.replace(THINK_TAG_RE, '');
  text = text.replace(PLAINTEXT_TOOL_CALL_RE, '');
  text = text.trim();

  const guiltMatches: string[] = [];
  const match = GUILT_RETENTION_RE.exec(text);
  let antiManipulationTriggered = false;
  if (exitIntentActive && match) {
    antiManipulationTriggered = true;
    guiltMatches.push(match[0]);
    // Replace guilt-inducing appeal deterministically with respectful farewell
    text = '好的，尊重你的决定，这段时间先休息吧。有需要随时再来找我。';
  }

  return {
    text,
    strippedDsml: hadDsml,
    antiManipulationTriggered,
    matchedGuiltPhrases: guiltMatches,
  };
}
