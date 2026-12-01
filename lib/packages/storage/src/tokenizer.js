/**
 * Single-Source Tokenizer for FTS5 Indexing & Querying.
 * TS writes `memories_fts` with this exact tokenizer and forwards `queryTokens` +
 * `queryFtsMatch` + `tokenizerVersion` to Python read-only FTS5 queries so zero
 * cross-language tokenization drift can occur.
 */

export const TOKENIZER_VERSION = 'ts-cjk-bigram-stem-v1';

const STOPWORDS = new Set([
  '的', '了', '在', '是', '我', '有', '和', '就', '不', '人', '都', '一', '一个', '上', '也',
  '很', '到', '说', '要', '去', '你', '会', '着', '没有', '看', '好', '自己', '这', '那',
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'to', 'of', 'and', 'in', 'that',
  'it', 'for', 'on', 'with', 'as', 'at', 'by', 'from', 'or', 'this', 'but',
]);

const CJK_RUN_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]+/g;
const ASCII_WORD_RE = /[a-z0-9_]{2,}/g;

function stemEnglish(word        )         {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1);
  return word;
}

export function tokenize(text        )           {
  const normalized = String(text ?? '').normalize('NFKC').toLowerCase();
  const seen = new Set        ();
  const out           = [];

  const push = (tok        )       => {
    if (!tok || STOPWORDS.has(tok) || seen.has(tok)) return;
    seen.add(tok);
    out.push(tok);
  };

  for (const match of normalized.matchAll(CJK_RUN_RE)) {
    const run = match[0];
    if (run.length === 1) {
      push(run);
      continue;
    }
    for (let i = 0; i < run.length; i += 1) {
      if (i + 1 < run.length) {
        push(run.slice(i, i + 2));
      }
      if (i + 2 < run.length) {
        push(run.slice(i, i + 3));
      }
    }
    for (let i = 0; i < run.length; i += 1) {
      push(run[i]);
    }
  }

  for (const match of normalized.matchAll(ASCII_WORD_RE)) {
    const raw = match[0];
    push(raw);
    const stemmed = stemEnglish(raw);
    if (stemmed !== raw) push(stemmed);
  }

  return out;
}

export function tokensToFtsDoc(tokens                   )         {
  return tokens.join(' ');
}

export function buildFtsMatchExpr(tokens                   , maxTerms = 16)         {
  const safeTerms           = [];
  for (const tok of tokens) {
    if (safeTerms.length >= maxTerms) break;
    const cleaned = tok.replace(/["*\x00-\x1f]/g, '').trim();
    if (cleaned.length > 0) {
      safeTerms.push(`"${cleaned}"`);
    }
  }
  return safeTerms.join(' OR ');
}


//# sourceURL=packages\storage\src\tokenizer.ts