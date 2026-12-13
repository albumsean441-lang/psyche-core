import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  planDeliveryPacing,
  sanitizeOutboundReply,
  segmentReply,
  suppressToolRoundProse,
  truncateUnconfirmedSegments,
} from '../src/index.ts';

describe('Anthropomorphic Output Orchestrator & Extended Outbound Hygiene', () => {
  it('preserves the full reply when a channel has fewer bubbles than requested', () => {
    for (const separator of ['{{split}}', '\n\n', '\r\n\r\n']) {
      const raw = ['第一条', '第二条', '结尾'].join(separator);
      assert.deepEqual(segmentReply(raw, { maxBubbles: 2 }), ['第一条', '第二条\n\n结尾']);
      assert.deepEqual(segmentReply(raw, { maxBubbles: 1 }), ['第一条\n\n第二条\n\n结尾']);
    }
  });

  it('segments natural prose while strictly protecting URLs, code blocks, decimals, quotes, and coalescing punctuation', () => {
    const withProtected =
      '你可以看看 https://example.org/docs/v1.2?a=1&b=2 这篇说明，里面写到“千万别把引文硬拆成两段！不然看着很怪。”还有版本号 3.14 别改错了！另外 e.g. 这种缩写也不用切。最后记得早点歇着？！';
    const bubbles = segmentReply(withProtected, { maxBubbleChars: 48, maxBubbles: 4 });
    assert.ok(bubbles.length >= 2 && bubbles.length <= 4);
    assert.ok(
      bubbles.some((b) => b.includes('https://example.org/docs/v1.2?a=1&b=2')),
      'URL must stay intact inside one bubble',
    );
    assert.ok(
      bubbles.some((b) => b.includes('“千万别把引文硬拆成两段！不然看着很怪。”')),
      'quoted text must never be split mid-quote',
    );
    assert.ok(
      bubbles.some((b) => b.includes('3.14')),
      'decimal number must stay intact',
    );
    assert.ok(
      bubbles.every((b) => !/^[？！。！?]/.test(b)),
      'punctuation must never detach into the start of a bubble',
    );

    // Explicit {{split}} marker outside code block
    const explicit = segmentReply('先喝口水{{split}}代码在这：\n```ts\nconst x = "{{split}}";\n```', {
      maxBubbleChars: 120,
    });
    assert.equal(explicit.length, 2);
    assert.equal(explicit[0], '先喝口水');
    assert.ok(explicit[1].includes('const x = "{{split}}";'));
  });

  it('couples logarithmic typing pacing to live role energy/sleep state and truncates unconfirmed bubbles on interruption', () => {
    const segments = ['第一句很快发出去。', '第二句稍微长一点点，用来测对数打字节奏。', '第三句收尾。'];
    const awakePlan = planDeliveryPacing(segments, {
      mode: 'log',
      energy: 90,
      sleepState: 'awake',
      seed: 'seed-1',
    });
    const sleepyPlan = planDeliveryPacing(segments, {
      mode: 'log',
      energy: 20,
      sleepState: 'paused_wake',
      seed: 'seed-1',
    });

    assert.equal(awakePlan.bubbles[0].delayMs, 0);
    assert.ok(awakePlan.pacingFactor < 1.0);
    assert.ok(sleepyPlan.pacingFactor > 1.2);
    assert.ok(sleepyPlan.totalDelayMs > awakePlan.totalDelayMs);

    // Mid-delivery user interruption after only 1 bubble was confirmed sent
    const truncated = truncateUnconfirmedSegments(awakePlan, 1);
    assert.equal(truncated.interrupted, true);
    assert.equal(truncated.deliveredCount, 1);
    assert.equal(truncated.droppedCount, 2);
    assert.equal(truncated.confirmedText, '第一句很快发出去。');
    assert.equal(truncated.outcomeCode, 'DELIVERED_INTERRUPTED');
  });

  it('suppresses intermediate tool-round filler prose and blocks unfounded reality promises + duplicate paragraphs', () => {
    const toolRound = suppressToolRoundProse([
      { type: 'text', text: '好的，我先帮你查一下记忆库...' },
      { type: 'tool-call', name: 'recall_read', arguments: { handle: 'mem/1' } },
    ]);
    assert.equal(toolRound.hasToolCalls, true);
    assert.equal(toolRound.visibleText, '');
    assert.ok(toolRound.suppressedProse.includes('查一下'));

    const finalRound = suppressToolRoundProse([{ type: 'text', text: '翻到了，你上次说改喝热美式。' }]);
    assert.equal(finalRound.hasToolCalls, false);
    assert.equal(finalRound.visibleText, '翻到了，你上次说改喝热美式。');

    // Reality-promise guard blocks fabricated real-world action without receipt
    const badPromise = sanitizeOutboundReply('我已经给你转账了，快查收一下。<pc_closing/>', {
      exitIntentActive: false,
      realityPromiseGuard: true,
      hasExecutionReceipt: false,
    });
    assert.equal(badPromise.realityPromiseDetected, true);
    assert.equal(badPromise.strippedControlTags, true);
    assert.ok(!badPromise.text.includes('我已经给你转账了'));

    // With explicit execution receipt, reality claim is permitted
    const backed = sanitizeOutboundReply('我已经给你转账了', {
      exitIntentActive: false,
      realityPromiseGuard: true,
      hasExecutionReceipt: true,
    });
    assert.equal(backed.realityPromiseDetected, false);

    // Duplicate paragraph dedup preserves normal reduplication
    const dup = sanitizeOutboundReply('哈哈哈哈真巧\n\n哈哈哈哈真巧', { exitIntentActive: false });
    assert.equal(dup.dedupedParagraphs, true);
    assert.equal(dup.text, '哈哈哈哈真巧');
  });
});
