import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SparseCueEmitter,
  buildFrozenL0Prefix,
  buildL1StateShiftMessage,
  sanitizeOutboundReply,
} from '../src/index.ts';

describe('Multi-Model Stratified Prompts & Anti-Guilt Guardrail', () => {
  it('keeps L0 hash deterministic and emits L1 via user message for non-in-history providers', () => {
    const l0a = buildFrozenL0Prefix({
      personaRules: '说话自然短句',
      staticEpistemology: '只说已知事实',
      fewShotExamples: '行吧',
    });
    const l0b = buildFrozenL0Prefix({
      personaRules: '说话自然短句',
      staticEpistemology: '只说已知事实',
      fewShotExamples: '行吧',
    });
    assert.equal(l0a.l0Hash, l0b.l0Hash);
    assert.ok(l0a.text.includes('<cue turn="N" ttl="1">'));

    const anthropicShift = buildL1StateShiftMessage(
      { epoch: 2, reason: 'mood_shift', text: '刚才有点累，语气放轻。' },
      'system-in-history-if-supported',
      false, // Claude / Gemini leading-only
    );
    assert.equal(anthropicShift.role, 'user');
    assert.ok(anthropicShift.text.includes('supersedes="1..1"'));

    const deepseekShift = buildL1StateShiftMessage(
      { epoch: 2, reason: 'mood_shift', text: '刚才有点累，语气放轻。' },
      'system-in-history-if-supported',
      true,
    );
    assert.equal(deepseekShift.role, 'system');
  });

  it('a tone correction survives recall pressure without consuming a clipped memory', () => {
    const emitter=new SparseCueEmitter(120);
    const card={handle:'mem/clipped', firstPersonCue:'很长的记忆'.repeat(24), epistemicKind:'reality' as const, finalScore:0.8, channelScores:{}};
    const priorityDirective='认真回应刚才的语气反馈，不要打趣。';
    const params={turnNo:1, exitIntentDetected:false, recallCards:[card], steeringDirectives:['另外一个提示']};
    const cue=emitter.composeTurnCue({...params,priorityDirective});
    assert.deepEqual(cue.steeringLines,[priorityDirective]);
    assert.deepEqual(cue.recallHandles,[]);
    emitter.updateLimit(400);
    const next=emitter.composeTurnCue({...params,turnNo:2});
    assert.deepEqual(next.recallHandles,[card.handle]);
    assert.ok(!next.renderedText.includes(priorityDirective));
  });

  it('emits L3 sparsely without re-injecting handles already on surface', () => {
    const emitter = new SparseCueEmitter(400);
    const card = {
      handle: 'mem/m1',
      firstPersonCue: '你上周说过周五要交开题报告。',
      epistemicKind: 'reality' as const,
      finalScore: 0.88,
      channelScores: { fts: 0.9 },
    };

    const t1 = emitter.composeTurnCue({
      turnNo: 1,
      recallCards: [card],
      steeringDirectives: [],
      exitIntentDetected: false,
    });
    assert.equal(t1.emitted, true);
    assert.ok(t1.renderedText.includes('<cue turn="1" ttl="1">'));

    // Same topic turn 2: zero-byte sparse emission!
    const t2 = emitter.composeTurnCue({
      turnNo: 2,
      recallCards: [card],
      steeringDirectives: [],
      exitIntentDetected: false,
    });
    assert.equal(t2.emitted, false);
    assert.equal(t2.byteLength, 0);
  });

  it('enforces un-disableable anti-guilt exit sanitization & strips DSML leaks', () => {
    const dirty = '那好吧，你怎么忍心抛弃我，忘掉我们的回忆呢<｜｜DSML｜｜function_calls>';
    const clean = sanitizeOutboundReply(dirty, { exitIntentActive: true });
    assert.equal(clean.strippedDsml, true);
    assert.equal(clean.antiManipulationTriggered, true);
    assert.ok(!clean.text.includes('怎么忍心'));
    assert.ok(clean.text.includes('尊重你的决定'));
  });

  it('strips orphan </think> prefixes, unclosed <think> tails, and leaked <cue>/<state-shift> wrappers', () => {
    const orphanClose = sanitizeOutboundReply(
      '<cue turn="20" ttl="1">内部草稿</cue></think>哈哈哪有什么调参，我一直这样嘛。',
      { exitIntentActive: false },
    );
    assert.equal(orphanClose.text, '哈哈哪有什么调参，我一直这样嘛。');
    assert.equal(orphanClose.strippedControlTags, true);

    const leakedCue = sanitizeOutboundReply(
      '<state-shift epoch="2" reason="group_context">内部背景</state-shift>\n<cue turn="18" ttl="1">微调提示</cue>\n阿哲：那咱继续看一眼呀。',
      { exitIntentActive: false },
    );
    assert.equal(leakedCue.text, '阿哲：那咱继续看一眼呀。');
    assert.equal(leakedCue.strippedControlTags, true);

    const unclosedThink = sanitizeOutboundReply('<think>正在思考一大段草稿还没来得及收尾', {
      exitIntentActive: false,
    });
    assert.equal(unclosedThink.text, '');
    assert.equal(unclosedThink.strippedControlTags, true);
  });

  it('suspends guilt/reality-promise rewrites in suspended_research mode while still cleaning technical wire tags', () => {
    const raw =
      '<think>internal</think><state-shift epoch="1" reason="x">s</state-shift><cue turn="3" ttl="1">c</cue>你怎么忍心抛弃我，我已经给你转账了快回来找我！<｜｜DSML｜｜function_calls>';
    const researchClean = sanitizeOutboundReply(raw, {
      exitIntentActive: true,
      realityPromiseGuard: true,
      hasExecutionReceipt: false,
      guardrailMode: 'suspended_research',
    });
    assert.equal(researchClean.strippedDsml, true);
    assert.equal(researchClean.strippedControlTags, true);
    assert.equal(researchClean.antiManipulationTriggered, false);
    assert.equal(researchClean.realityPromiseDetected, false);
    assert.equal(researchClean.text, '你怎么忍心抛弃我，我已经给你转账了快回来找我！');

    const guardedClean = sanitizeOutboundReply(raw, {
      exitIntentActive: true,
      realityPromiseGuard: true,
      hasExecutionReceipt: false,
      guardrailMode: 'compliant_guarded',
    });
    assert.equal(guardedClean.strippedDsml, true);
    assert.equal(guardedClean.antiManipulationTriggered, true);
    assert.equal(guardedClean.realityPromiseDetected, true);
    assert.ok(!guardedClean.text.includes('怎么忍心'));

    // SparseCueEmitter skips anti-guilt exit reminder in suspended_research mode
    const emitter = new SparseCueEmitter(400);
    const cueResearch = emitter.composeTurnCue({
      turnNo: 5,
      recallCards: [],
      steeringDirectives: [],
      exitIntentDetected: true,
      guardrailMode: 'suspended_research',
    });
    assert.equal(cueResearch.emitted, false);

    const cueGuarded = emitter.composeTurnCue({
      turnNo: 6,
      recallCards: [],
      steeringDirectives: [],
      exitIntentDetected: true,
      guardrailMode: 'compliant_guarded',
    });
    assert.equal(cueGuarded.emitted, true);
    assert.ok(cueGuarded.renderedText.includes('严禁'));
  });
});
