import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CompanionStorage, TOKENIZER_VERSION, buildFtsMatchExpr, tokenize } from '../src/index.ts';

describe('CompanionStorage & Single-Source Tokenizer', () => {
  it('tokenizes bilingual CJK/English text consistently for FTS5', () => {
    const tokens = tokenize('开题报告好焦虑，Python testing running');
    assert.ok(tokens.includes('开题'));
    assert.ok(tokens.includes('报告'));
    assert.ok(tokens.includes('python'));
    assert.ok(tokens.includes('test'));
    const expr = buildFtsMatchExpr(tokens);
    assert.ok(expr.includes('"开题"'));
    assert.equal(TOKENIZER_VERSION, 'ts-cjk-bigram-stem-v1');
  });

  it('inherits full L0/L1/sticky/controller state across DSH Fork lineage', () => {
    const storage = new CompanionStorage(':memory:');
    storage.open();
    const now = '2026-12-01T00:00:00Z';

    storage.upsertRole({
      roleId: 'psyche',
      displayName: 'Psyche',
      activeL0Rev: 3,
      configJson: '{}',
      createdAt: now,
      updatedAt: now,
    });
    storage.upsertPerson({
      personId: 'per_1',
      privacyHash: 'n_abc1234567',
      canonicalName: 'UserA',
      profileJson: '{}',
      createdAt: now,
      updatedAt: now,
    });
    storage.upsertAudience({
      audienceId: 'aud_priv_1',
      roleId: 'psyche',
      kind: 'private',
      visibilityPolicy: 'private_only',
      defaultPersonId: 'per_1',
      externalScope: 'dm:1',
      addressRulesJson: '{}',
      createdAt: now,
    });

    const parentController = JSON.stringify({
      quirkSchmittState: 'SUPPRESS_QUIRK',
      aionRetention: 0.72,
      psiSensitivity: 1.3,
    });

    storage.bindSession({
      sessionId: 'sess_parent',
      roleId: 'psyche',
      audienceId: 'aud_priv_1',
      lane: 'persona',
      lockedL0Rev: 3,
      l0Hash: 'l0_hash_v3',
      toolsHash: 'tools_hash_v1',
      l1Epoch: 4,
      stickyProvider: 'deepseek',
      stickyModel: 'deepseek-chat',
      experimentRunId: 'exp_1',
      experimentArm: 'control',
      lastCompactedSeq: 12,
      parentSessionId: null,
      forkFromSeq: null,
      controllerStateJson: parentController,
      forkInheritedAt: null,
      lastActiveAt: now,
    });

    const child = storage.forkSessionBinding('sess_parent', 'sess_child_arm_b', 18, {
      experimentArm: 'treatment_opaque',
      nowIso: '2026-12-01T01:00:00Z',
    });

    assert.equal(child.parentSessionId, 'sess_parent');
    assert.equal(child.forkFromSeq, 18);
    assert.equal(child.lockedL0Rev, 3);
    assert.equal(child.l0Hash, 'l0_hash_v3');
    assert.equal(child.l1Epoch, 4);
    assert.equal(child.stickyProvider, 'deepseek');
    assert.equal(child.experimentArm, 'treatment_opaque');
    assert.equal(child.controllerStateJson, parentController);

    storage.close();
  });
});
