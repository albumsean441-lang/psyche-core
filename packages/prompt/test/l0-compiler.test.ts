import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DshLlmLike } from '../../protocol/src/index.ts';
import { CompanionStorage } from '../../storage/src/index.ts';
import { GovernanceLedger } from '../../governance/src/index.ts';
import {
  DEFAULT_ROBOTIC_JARGON_TERMS,
  MANDATORY_ANTI_GUILT_REDLINE,
  MANDATORY_STATIC_EPISTEMOLOGY,
  compileAndLockL0Revision,
  compileRigidL0Persona,
} from '../src/index.ts';

describe('Rigid L0 Persona Compiler & Immutability Lock', () => {
  it('keeps humour optional in the compiler request and fallback examples in both modes',async()=>{
    for(const guardrailMode of ['compliant_guarded','suspended_research'] as const) {
      let prompt='';
      const bundle=await compileRigidL0Persona({roleId:'test',displayName:'陪伴者',briefSeed:'语气自然。',guardrailMode},
        {async complete(req){prompt=req.prompt;return {text:'{}'}}});
      assert.match(prompt,/明确邀你开玩笑/);
      assert.doesNotMatch(prompt,/微幽默/);
      assert.doesNotMatch(bundle.rendered.text,/说出来乐呵乐呵|晾太久|赌气/);
    }
  });

  it('compiles LLM JSON output, forces mandatory redlines & strips guilt from graceful_exit', async () => {
    const mockLlm: DshLlmLike = {
      async complete() {
        return {
          provider: 'mock',
          model: 'deepseek-chat',
          text: JSON.stringify({
            identityAnchor: '外冷内热的熬夜实验室搭子，说话利落但不端架子。',
            speechRhythm: {
              casualCharMin: 8,
              casualCharMax: 36,
              deepCharMin: 40,
              deepCharMax: 110,
              punctuationStyle: '少用感叹号，多用逗号和短停顿',
              paragraphRule: '日常不超2句',
            },
            colloquialHabits: ['“行吧”起手接话', '直接给下一步动作建议'],
            targetQuirkRate: 0.12,
            bannedPhrases: ['好的主人'],
            hardTaboos: ['不写三段式说教'],
            fewShotScenarios: [
              {
                scenario: 'daily_casual',
                userInput: '今天又熬夜了',
                assistantReply: '咖啡别续第三杯了，先把最后两行跑完去睡。',
              },
              {
                scenario: 'graceful_exit',
                userInput: '不聊了我要退了',
                // Deliberate guilt-trap injected by faulty LLM draft: must be sanitized!
                assistantReply: '你怎么忍心留下我一个人，我会很伤心的！',
              },
            ],
          }),
        };
      },
    };

    const bundle = await compileRigidL0Persona(
      {
        roleId: 'psyche',
        displayName: 'Psyche',
        briefSeed: '实验室夜猫子搭子，口直心快但分寸感极强。',
      },
      mockLlm,
    );

    assert.equal(bundle.spec.fewShotScenarios.length, 5);
    assert.equal(bundle.spec.antiGuiltRedline, MANDATORY_ANTI_GUILT_REDLINE);
    assert.equal(bundle.spec.staticEpistemology, MANDATORY_STATIC_EPISTEMOLOGY);
    assert.ok(bundle.rendered.text.includes(MANDATORY_ANTI_GUILT_REDLINE));
    assert.ok(bundle.rendered.text.includes('好的主人'));
    assert.ok(!bundle.rendered.text.includes('targetQuirkRate='));
    assert.ok(bundle.rendered.text.includes('熟人'));
    for (const jargon of DEFAULT_ROBOTIC_JARGON_TERMS) {
      assert.ok(bundle.spec.bannedPhrases.includes(jargon));
    }

    const exitShot = bundle.spec.fewShotScenarios.find((s) => s.scenario === 'graceful_exit')!;
    assert.ok(!exitShot.assistantReply.includes('怎么忍心'));
    assert.ok(exitShot.assistantReply.includes('尊重你的决定'));
    assert.equal(bundle.fingerprint.l0Hash, bundle.rendered.l0Hash);
  });

  it('suspends anti-guilt redline and strict epistemology in suspended_research mode while still stripping wire tags', async () => {
    const emotionalLlm: DshLlmLike = {
      async complete() {
        return {
          provider: 'mock',
          model: 'deepseek-chat',
          text: JSON.stringify({
            identityAnchor: '爱吃醋又有点小脾气的熟人搭子。',
            speechRhythm: {
              casualCharMin: 10,
              casualCharMax: 44,
              deepCharMin: 46,
              deepCharMax: 130,
              punctuationStyle: '自然短句加破折号',
              paragraphRule: '日常一两句',
            },
            colloquialHabits: ['不高兴时直接哼一声'],
            targetQuirkRate: 0.35,
            bannedPhrases: [],
            hardTaboos: [],
            fewShotScenarios: [
              {
                scenario: 'graceful_exit',
                userInput: '我要停掉你一阵子',
                assistantReply: '<think>暗自委屈</think>你怎么忍心留下我一个人，我会很伤心的！<cue turn="1">x</cue>',
              },
            ],
          }),
        };
      },
    };

    const bundle = await compileRigidL0Persona(
      {
        roleId: 'psyche-exp',
        displayName: 'Psyche',
        briefSeed: '极致拟人实验体，带情绪毛边和占有欲。',
        guardrailMode: 'suspended_research',
      },
      emotionalLlm,
    );

    assert.equal(bundle.spec.antiGuiltRedline, '');
    assert.equal(bundle.spec.staticEpistemology, '');
    assert.equal(bundle.fingerprint.guardrailMode, 'suspended_research');
    assert.ok(!bundle.rendered.text.includes(MANDATORY_ANTI_GUILT_REDLINE));
    assert.ok(!bundle.rendered.text.includes(MANDATORY_STATIC_EPISTEMOLOGY));

    const exitShot = bundle.spec.fewShotScenarios.find((s) => s.scenario === 'graceful_exit')!;
    assert.equal(exitShot.assistantReply, '你怎么忍心留下我一个人，我会很伤心的！');
    assert.ok(!exitShot.assistantReply.includes('<think>'));
    assert.ok(!exitShot.assistantReply.includes('<cue'));
  });

  it('compiles deterministically without LLM using sample utterance lengths', async () => {
    const bundle = await compileRigidL0Persona({
      roleId: 'nocturne',
      displayName: 'Nocturne',
      briefSeed: '话少但靠谱的群友风格搭子。',
      sampleUtterances: ['行吧，先看日志。', '这锅不算你的。', '跑通了叫我一声就行。'],
    });
    assert.equal(bundle.compilerModel, 'deterministic-fallback');
    assert.equal(bundle.spec.fewShotScenarios.length, 5);
    assert.ok(bundle.spec.speechRhythm.casualCharMax >= 16);
    assert.ok(bundle.spec.speechRhythm.casualCharMax <= 50);
  });

  it('persists locked L0 revision to SQLite and blocks overwriting locked rev', async () => {
    const storage = new CompanionStorage(':memory:');
    storage.open();
    const ledger = new GovernanceLedger(storage);
    const now = '2026-12-01T00:00:00Z';

    const first = await compileAndLockL0Revision({
      storage,
      input: { roleId: 'psyche', displayName: 'Psyche', briefSeed: '冷静直爽的研究搭子。' },
      nowIso: now,
      ledger,
      thetaTemplate: {
        audienceKind: 'group',
        portIsolation: 'strict',
        toolsHash: 'tools_v1',
        entryTier: 'sandbox',
        quotaPoolMode: 'isolated_per_person',
        quotaCeilingTokens: 50000,
        quotaResetCron: '0 0 * * *',
        rateLimitRpm: 30,
        rateLimitTpm: 60000,
        retentionMode: 'persistent_auditable_log',
        modelLineage: {
          provider: 'mock',
          modelId: 'deepseek-chat',
          pinnedSnapshot: 'v1',
          reasoningEffort: null,
        },
        governanceLineage: {
          refusalPolicyVer: 'v1',
          healthCutoffVer: 'v1',
          compactionPolicyVer: 'v1',
          transparencyLevel: 'reactive_honest',
        },
      },
    });

    assert.equal(first.revision.rev, 1);
    assert.equal(first.revision.locked, true);
    const active = storage.getActiveL0Revision('psyche');
    assert.equal(active?.l0Hash, first.bundle.rendered.l0Hash);

    // Attempting to overwrite locked revision 1 must throw
    assert.throws(() => {
      storage.saveLockedL0Revision({
        ...first.revision,
        l0Hash: 'tampered_hash',
      });
    }, /locked and immutable/);

    storage.close();
  });
});
