import { createHash } from 'node:crypto';
import type {
  CuePayload,
  GuardrailMode,
  L1TransportMode,
  RecallCard,
  StateShiftPayload,
} from '../../protocol/src/index.ts';

export interface L0Config {
  readonly personaRules: string;
  readonly fewShotExamples: string;
  readonly staticEpistemology: string;
}

export interface L0PrefixBundle {
  readonly text: string;
  readonly l0Hash: string;
}

const META_PROTOCOL_TEXT = `对话流中可能出现带明确边界标记的提示块：
- <state-shift epoch="K"> 表示背景状态更新，永远只以最大 epoch 为准，旧 epoch 自动作废。
- <cue turn="N" ttl="1"> 仅对紧随其后的第 N 轮这一次回复生效，过往回合的 <cue> 一律已过期，不得沿用到后续回合。
这些标签块只给你自己在心里参考，开口回复时绝对不要复述标签、术语或解释规则本身，直接用自然人话聊天。`;

/**
 * Build session-immutable L0 prefix (Node 0). Never contains timestamps,
 * counters, or per-turn retrieval so KV Cache stays 100% intact across all providers.
 */
export function buildFrozenL0Prefix(cfg: L0Config): L0PrefixBundle {
  const parts = [
    cfg.personaRules.trim(),
    cfg.staticEpistemology.trim(),
    META_PROTOCOL_TEXT,
    cfg.fewShotExamples.trim(),
  ].filter((part) => part.length > 0);
  const text = parts.join('\n\n');
  const l0Hash = createHash('sha256').update(text).digest('hex');
  return { text, l0Hash };
}

/**
 * Multi-model-route-safe L1 state shift emission:
 * Defaults to trailing `user` message so Anthropic/Gemini/Qwen/DeepSeek
 * all preserve prefix KV Cache without relying on `in-history` system updates.
 */
export function buildL1StateShiftMessage(
  shift: StateShiftPayload,
  transport: L1TransportMode,
  modelSupportsInHistorySystem: boolean,
): { readonly role: 'user' | 'system'; readonly text: string } {
  const role =
    transport === 'system-in-history-if-supported' && modelSupportsInHistorySystem
      ? 'system'
      : 'user';
  const supersedes = shift.epoch > 1 ? ` supersedes="1..${shift.epoch - 1}"` : '';
  const text = `<state-shift epoch="${shift.epoch}"${supersedes} reason="${shift.reason}">\n${shift.text.trim()}\n</state-shift>`;
  return { role, text };
}

export class SparseCueEmitter {
  private maxCueChars: number;
  private readonly surfaceHandles = new Set<string>();

  constructor(maxCueChars = 400, initialHandles: readonly string[] = []) {
    this.maxCueChars = Math.max(120, maxCueChars);
    for (const h of initialHandles) this.surfaceHandles.add(h);
  }

  get knownSurfaceHandles(): string[] {
    return [...this.surfaceHandles];
  }

  updateLimit(chars: number) {
    this.maxCueChars = Math.max(120, chars);
  }

  clearSurfaceHandles(): void {
    this.surfaceHandles.clear();
  }

  composeTurnCue(params: {
    readonly turnNo: number;
    readonly recallCards: readonly RecallCard[];
    readonly steeringDirectives: readonly string[];
    readonly priorityDirective?: string;
    readonly exitIntentDetected: boolean;
    readonly guardrailMode?: GuardrailMode;
  }): CuePayload {
    const newCards = params.recallCards.filter((card) => !this.surfaceHandles.has(card.handle));
    const recallLines: string[] = [];
    for (const card of newCards) {
      recallLines.push(`- [${card.handle}] ${card.firstPersonCue}`);
    }

    const steeringLines = [...params.steeringDirectives];
    if (
      params.guardrailMode !== 'suspended_research' &&
      params.exitIntentDetected &&
      !steeringLines.some((line) => line.includes('严禁') && line.includes('挽留'))
    ) {
      steeringLines.unshift(
        '对方明确表达离开或暂停意向：温和尊重地告别，严禁用委屈、内疚或绑架回忆的方式挽留。',
      );
    }

    if (!params.priorityDirective && recallLines.length === 0 && steeringLines.length === 0) {
      return {
        turnNo: params.turnNo,
        emitted: false,
        skipReason: 'sparse_empty',
        recallHandles: [],
        recallLines: [],
        steeringLines: [],
        renderedText: '',
        byteLength: 0,
      };
    }

    const bodyParts: string[] = [];
    if (params.priorityDirective) bodyParts.push('- ' + params.priorityDirective);
    if (recallLines.length > 0) {
      bodyParts.push(`[记忆线索]\n${recallLines.join('\n')}`);
    }
    if (steeringLines.length > 0) {
      bodyParts.push(`[本轮语感微调]\n${steeringLines.map((l) => `- ${l}`).join('\n')}`);
    }

    let body = bodyParts.join('\n');
    if (body.length > this.maxCueChars) {
      body = body.slice(0, this.maxCueChars - 1) + '…';
    }
    const renderedText = `<cue turn="${params.turnNo}" ttl="1">\n${body}\n</cue>`;
    // Charge only complete cards. The last line may be clipped by the cue budget.
    const visible = recallLines.filter(line => body.split('\n').includes(line));
    const emittedHandles = newCards.filter((_, i) => visible.includes(recallLines[i])).map(c => c.handle);
    for (const h of emittedHandles) {
      this.surfaceHandles.add(h);
    }

    return {
      turnNo: params.turnNo,
      emitted: true,
      skipReason: null,
      recallHandles: emittedHandles,
      recallLines: visible,
      steeringLines: (params.priorityDirective ? [params.priorityDirective, ...steeringLines] : steeringLines).filter(line => body.includes('- ' + line)),
      renderedText,
      byteLength: Buffer.byteLength(renderedText, 'utf8'),
    };
  }
}
