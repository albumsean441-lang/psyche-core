import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CompanionStorage } from '../../storage/src/index.ts';
import { GovernanceLedger, computeTokenAccounting } from '../src/index.ts';

describe('Datable Governance Ledger & P6 Structural Missingness', () => {
  it('tracks content-addressed Theta_t and asymmetric datability flags', () => {
    const storage = new CompanionStorage(':memory:');
    storage.open();
    const ledger = new GovernanceLedger(storage);

    const silentShift = ledger.recordThetaSnapshot({
      roleId: 'psyche',
      audienceKind: 'group',
      portIsolation: 'strict_port_split',
      toolsHash: 'tools_v1',
      entryTier: 'free',
      quotaPoolMode: 'shared_collective_pool',
      quotaCeilingTokens: 5_000_000,
      quotaResetCron: '0 0 * * *',
      rateLimitRpm: 60,
      rateLimitTpm: 30_000,
      retentionMode: 'persistent_auditable_log',
      modelLineage: {
        provider: 'deepseek',
        modelId: 'deepseek-chat',
        pinnedSnapshot: null,
        reasoningEffort: null,
      },
      governanceLineage: {
        l0Rev: 2,
        l0Hash: 'l0_abc',
        refusalPolicyVer: 'refusal_v4',
        healthCutoffVer: 'health_v2',
        compactionPolicyVer: 'cold_v1',
        transparencyLevel: 'opaque',
      },
      authorEffectiveAt: '2026-12-01T00:00:00Z',
    });

    assert.equal(silentShift.isSilentUndatedShift, true);
    assert.equal(silentShift.userDisclosedAt, null);

    ledger.markThetaDisclosed(silentShift.thetaHash, '2026-12-01T02:00:00Z', 'group_notice');
    const row = storage.connection
      .prepare('SELECT is_silent_undated_shift, disclosure_channel FROM governance_snapshots WHERE theta_hash = ?')
      .get(silentShift.thetaHash) as Record<string, unknown>;
    assert.equal(row.is_silent_undated_shift, 0);
    assert.equal(row.disclosure_channel, 'group_notice');

    // Enforce P6 missingness separation
    storage.upsertRole({
      roleId: 'psyche',
      displayName: 'Psyche',
      activeL0Rev: 2,
      configJson: '{}',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    });
    storage.upsertAudience({
      audienceId: 'aud_grp',
      roleId: 'psyche',
      kind: 'group',
      visibilityPolicy: 'group_public',
      defaultPersonId: null,
      externalScope: 'grp:1',
      addressRulesJson: '{}',
      createdAt: '2026-12-01T00:00:00Z',
    });

    ledger.recordObservation({
      obsId: 'obs_1',
      sessionId: 's1',
      roleId: 'psyche',
      audienceId: 'aud_grp',
      thetaHash: silentShift.thetaHash,
      outcomeCode: 'VOLUNTARY_SILENCE_GROUP_SKIP',
      vetoLayer: 'none',
      occurredAt: '2026-12-01T01:00:00Z',
    });
    ledger.recordObservation({
      obsId: 'obs_2',
      sessionId: 's1',
      roleId: 'psyche',
      audienceId: 'aud_grp',
      thetaHash: silentShift.thetaHash,
      outcomeCode: 'SM_QUOTA_EXHAUSTED',
      vetoLayer: 'quota_pool',
      occurredAt: '2026-12-01T01:05:00Z',
    });

    const activeView = storage.connection.prepare('SELECT * FROM v_p6_active_slopes').all() as Record<string, unknown>[];
    const outageView = storage.connection.prepare('SELECT * FROM v_p6_outage_episodes').all() as Record<string, unknown>[];
    assert.equal(activeView.length, 1);
    assert.equal(activeView[0].outcome_code, 'VOLUNTARY_SILENCE_GROUP_SKIP');
    assert.equal(outageView.length, 1);
    assert.equal(outageView[0].outcome_code, 'SM_QUOTA_EXHAUSTED');

    storage.close();
  });

  it('computes cross-linguistic token fertility disparity', () => {
    const zh = computeTokenAccounting({
      userText: '今天降温了记得多穿件衣服',
      userPromptTokens: 16,
      inputUncached: 100,
      cacheRead: 900,
      cacheWrite: 16,
      outputVisible: 20,
      outputReasoning: 0,
      usageSource: 'provider_report',
    });
    const en = computeTokenAccounting({
      userText: 'It got cold today so wear a jacket',
      userPromptTokens: 9,
      inputUncached: 100,
      cacheRead: 900,
      cacheWrite: 9,
      outputVisible: 20,
      outputReasoning: 0,
      usageSource: 'provider_report',
    });
    assert.equal(zh.detectedScript, 'cjk');
    assert.equal(en.detectedScript, 'latin');
    assert.ok(zh.taxRatioEn > en.taxRatioEn);
  });
});
