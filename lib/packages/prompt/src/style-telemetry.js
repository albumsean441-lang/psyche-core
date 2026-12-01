/**
 * Heavy-Task / Code-Block / Research Exemption & Casual Style Telemetry.
 *
 * Keeps daily casual chat in a natural 14-52 char human breathing rhythm while
 * strictly exempting genuine coding, debugging, structured lists, and long
 * technical/research analysis from Style PID "啰嗦纠偏" and liveliness penalties.
 */

                                                                  
import { DEFAULT_ROBOTIC_JARGON_TERMS } from './l0-compiler.js';

const FENCED_CODE_RE = /```[\s\S]*?(?:```|$)/;
const STRUCTURED_LIST_RE = /(?:^|\n)(?:[-*+]|\d+[.)])\s+\S+[\s\S]*\n(?:[-*+]|\d+[.)])\s+\S+/;
const MARKDOWN_HEADING_OR_TABLE_RE = /(?:^|\n)(?:#{1,4}\s+\S+|\|[^|\n]+\|[^|\n]+\|)/;
const TECHNICAL_ARTIFACT_RE =
  /(?:function\s+\w+|const\s+\w+\s*=|class\s+\w+|import\s+.*from|def\s+\w+\(|SELECT\s+.+\s+FROM|Traceback \(most recent|Error:|TypeError|AssertionError|npm\s+|node\s+--|pytest|git\s+|CREATE\s+TABLE|O\([^)]+\)|\$\$[\s\S]+?\$\$)/i;
const HEAVY_TASK_PROMPT_RE =
  /(写(?:一段|个|一下)?代码|实现(?:一个|一下)?|重构|排查(?:报错|bug|问题)|架构设计|推导|数学证明|对比表|分析报告|单元测试|SQL|TypeScript|Python|Rust|算法复杂度|benchmark|traceback|stack\s*trace|```)/i;

const JARGON_LEAK_RE = new RegExp(
  [
    ...DEFAULT_ROBOTIC_JARGON_TERMS,
    'reactive_honest',
    'proactive_transparent',
    'public_group',
    'private_dm',
    'user_claim',
    'epistemic',
    '透明度',
    '记忆库',
    '触发了',
    '未核验',
    '硬拼',
    '稳稳接住',
    '逻辑',
  ]
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|'),
);

const WARMTH_SIGNAL_RE =
  /(呀|嘛|呗|呐|哈哈|嘿嘿|哎|哇|辛苦|累了吧|歇会儿|别急|慢慢来|没关系|没事儿|好耶|挺好|抱抱|暖和|喝口水|吃点|睡个好觉|陪你|少来笑我|真磨人|太懂了)/;

const CLINICAL_ROBOTIC_RE =
  /^(?:行[，,。]|收到|好的[，,。]|首先|其次|需要注意|建议先|请把|贴出|发来(?:我看)?)/;

/**
 * Determine whether an assistant reply is a heavy technical / coding / research output
 * that MUST be exempted from casual brevity, quirk, and anti-list Style PID penalties.
 */
export function isHeavyTechnicalReply(text        )          {
  const clean = String(text ?? '').trim();
  if (!clean) return false;
  if (FENCED_CODE_RE.test(clean)) return true;
  if (clean.length >= 120 && TECHNICAL_ARTIFACT_RE.test(clean)) return true;
  if (clean.length >= 140 && (STRUCTURED_LIST_RE.test(clean) || MARKDOWN_HEADING_OR_TABLE_RE.test(clean))) {
    return true;
  }
  if (clean.length >= 260 && (clean.includes('\n') || TECHNICAL_ARTIFACT_RE.test(clean))) {
    return true;
  }
  return false;
}

/**
 * Determine whether an incoming user prompt asks for coding, debugging, or deep research analysis.
 */
export function isHeavyTechnicalPrompt(userText        )          {
  const clean = String(userText ?? '').trim();
  if (!clean) return false;
  if (FENCED_CODE_RE.test(clean)) return true;
  if (HEAVY_TASK_PROMPT_RE.test(clean)) return true;
  if (clean.length >= 160 && TECHNICAL_ARTIFACT_RE.test(clean)) return true;
  return false;
}

function extractFourCharShingles(text        )              {
  const clean = text.replace(/[\s，。！？、,.!?:;“”"'（）()—~～]/g, '');
  const out = new Set        ();
  if (clean.length < 4) return out;
  for (let i = 0; i <= clean.length - 4; i += 1) {
    out.add(clean.slice(i, i + 4));
  }
  return out;
}

/**
 * Compute StyleTelemetry over recent replies, automatically exempting heavy coding,
 * structured technical lists, and long research analysis from casual style penalties.
 */
export function computeStyleTelemetry(
  replies                   ,
  targetQuirkRate = 0.38,
)                 {
  const win = replies.slice(-10);
  if (win.length === 0) {
    return {
      windowSize: 0,
      casualWindowSize: 0,
      exemptedHeavyCount: 0,
      technicalTaskRate: 0,
      quirkRate: targetQuirkRate,
      targetQuirkRate,
      meanChars: 32,
      stdChars: 8,
      questionEndingRate: 0.1,
      openingNgramRepeatRate: 0.0,
      jargonLeakRate: 0.0,
      phraseReuseRate: 0.0,
      warmthRate: 0.5,
      roboticToneRate: 0.0,
    };
  }

  const casualReplies           = [];
  let exemptedHeavyCount = 0;
  for (const r of win) {
    if (isHeavyTechnicalReply(r)) {
      exemptedHeavyCount += 1;
    } else {
      casualReplies.push(r);
    }
  }
  const technicalTaskRate = Number((exemptedHeavyCount / win.length).toFixed(4));

  // All replies in this window were heavy coding / research outputs: return healthy neutral casual telemetry
  if (casualReplies.length === 0) {
    return {
      windowSize: win.length,
      casualWindowSize: 0,
      exemptedHeavyCount,
      technicalTaskRate,
      quirkRate: targetQuirkRate,
      targetQuirkRate,
      meanChars: 34,
      stdChars: 8,
      questionEndingRate: 0.1,
      openingNgramRepeatRate: 0.0,
      jargonLeakRate: 0.0,
      phraseReuseRate: 0.0,
      warmthRate: 0.55,
      roboticToneRate: 0.0,
    };
  }

  let quirkHits = 0;
  let questionEndings = 0;
  const openings = new Set        ();
  let repeatOpenings = 0;
  let jargonHits = 0;
  let warmthHits = 0;
  let roboticHits = 0;
  let phraseReuseHits = 0;
  const seenShingles = new Set        ();
  const lens           = [];

  for (const r of casualReplies) {
    const clean = r.trim();
    lens.push(clean.length);
    if (/(呢|嘛|呀|哎|哦|呗|呐|哈哈|hh|～|~)/.test(clean)) quirkHits += 1;
    if (/[？?]$/.test(clean)) questionEndings += 1;
    const prefix = clean.slice(0, 3);
    if (prefix) {
      if (openings.has(prefix)) repeatOpenings += 1;
      openings.add(prefix);
    }
    const hasJargon = JARGON_LEAK_RE.test(clean);
    if (hasJargon) jargonHits += 1;
    const hasWarmth = WARMTH_SIGNAL_RE.test(clean);
    if (hasWarmth) warmthHits += 1;
    if (hasJargon || (CLINICAL_ROBOTIC_RE.test(clean) && !hasWarmth)) {
      roboticHits += 1;
    }
    const shingles = extractFourCharShingles(clean);
    if (shingles.size > 0) {
      let overlap = 0;
      for (const sh of shingles) {
        if (seenShingles.has(sh)) overlap += 1;
        seenShingles.add(sh);
      }
      if (overlap >= 2 || overlap / shingles.size >= 0.25) {
        phraseReuseHits += 1;
      }
    }
  }

  const nCasual = casualReplies.length;
  const meanChars = lens.reduce((a, b) => a + b, 0) / nCasual;
  const variance = lens.reduce((acc, x) => acc + (x - meanChars) ** 2, 0) / nCasual;
  return {
    windowSize: win.length,
    casualWindowSize: nCasual,
    exemptedHeavyCount,
    technicalTaskRate,
    quirkRate: Number((quirkHits / nCasual).toFixed(4)),
    targetQuirkRate,
    meanChars: Number(meanChars.toFixed(2)),
    stdChars: Number(Math.sqrt(variance).toFixed(2)),
    questionEndingRate: Number((questionEndings / nCasual).toFixed(4)),
    openingNgramRepeatRate: Number((repeatOpenings / Math.max(1, nCasual - 1)).toFixed(4)),
    jargonLeakRate: Number((jargonHits / nCasual).toFixed(4)),
    phraseReuseRate: Number((phraseReuseHits / Math.max(1, nCasual - 1)).toFixed(4)),
    warmthRate: Number((warmthHits / nCasual).toFixed(4)),
    roboticToneRate: Number((roboticHits / nCasual).toFixed(4)),
  };
}


//# sourceURL=packages\prompt\src\style-telemetry.ts