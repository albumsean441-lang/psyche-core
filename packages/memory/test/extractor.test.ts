import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DshLlmLike } from '../../protocol/src/index.ts';
import { CompanionStorage } from '../../storage/src/index.ts';
import {
  CompanionColdCompactor,
  extractMemoriesFromTurns,
  type DshSurfaceNodeView,
  type DshSurfaceSessionLike,
} from '../src/index.ts';

describe('Auto Memory Extractor & Extract-Before-Fold Pipeline', () => {
  it('extracts memories via ctx.llm preserving epistemic kinds and deduplicating repeats', async () => {
    const storage = new CompanionStorage(':memory:');
    storage.open();
    const now = '2026-12-01T00:00:00Z';
    storage.upsertRole({ roleId: 'psyche', displayName: 'Psyche', activeL0Rev: 1, configJson: '{}', createdAt: now, updatedAt: now });
    storage.upsertPerson({ personId: 'per_1', privacyHash: 'n_1', canonicalName: 'UserA', profileJson: '{}', createdAt: now, updatedAt: now });
    storage.upsertAudience({ audienceId: 'aud_dm_1', roleId: 'psyche', kind: 'private', visibilityPolicy: 'private_only', defaultPersonId: 'per_1', externalScope: 'dm:1', addressRulesJson: '{}', createdAt: now });

    const mockLlm: DshLlmLike = {
      async complete() {
        return {
          text: JSON.stringify([
            {
              kind: 'semantic_fact',
              epistemicKind: 'plan',
              title: '明天去图书馆改开题',
              content: '用户打算明天一早去图书馆修改开题报告第三章。',
              firstPersonCue: '记得你打算明天去图书馆改开题报告第三章。',
              spokenPrefix: '记得你打算',
              valence: -0.1,
              arousal: 0.4,
              importance: 0.7,
              confidence: 0.9,
              eventAt: now,
            },
            {
              kind: 'life_trace',
              epistemicKind: 'dream',
              title: '梦到潜艇漏水',
              content: '用户梦到在潜艇里找不到阀门。',
              firstPersonCue: '之前你说梦到在潜艇里找阀门。',
              spokenPrefix: '你之前梦过',
              valence: 0.0,
              arousal: 0.5,
              importance: 0.35,
              confidence: 0.95,
              eventAt: now,
            },
          ]),
        };
      },
    };

    const nodes: DshSurfaceNodeView[] = [
      { seq: 1, type: 'user/message', text: '我打算明天一早去图书馆改开题报告第三章，昨晚还梦到潜艇里找不到阀门。' },
      { seq: 2, type: 'assistant/message', text: '行，先睡饱，明天早点去占个窗边位置。' },
    ];

    const first = await extractMemoriesFromTurns(
      {
        storage,
        nodes,
        scope: { roleId: 'psyche', audienceId: 'aud_dm_1', visibility: 'private_only', ownerPersonId: 'per_1' },
        sessionId: 'sess_1',
        nowIso: now,
      },
      mockLlm,
    );

    assert.equal(first.source, 'llm');
    assert.equal(first.extractedHandles.length, 2);

    // Check epistemic separation & episodic anchor created
    const memRows = storage.connection.prepare('SELECT mem_id, epistemic_kind, validated_count FROM memories ORDER BY epistemic_kind').all() as Record<string, unknown>[];
    assert.deepEqual(
      memRows.map((r) => r.epistemic_kind),
      ['dream', 'plan'],
    );
    const anchorCount = (storage.connection.prepare('SELECT COUNT(*) AS c FROM episodic_anchors').get() as { c: number }).c;
    assert.equal(anchorCount, 2);

    // Second pass over identical turns should deduplicate instead of inserting copies
    const second = await extractMemoriesFromTurns(
      {
        storage,
        nodes,
        scope: { roleId: 'psyche', audienceId: 'aud_dm_1', visibility: 'private_only', ownerPersonId: 'per_1' },
        sessionId: 'sess_1',
        nowIso: '2026-12-01T00:10:00Z',
      },
      mockLlm,
    );
    assert.equal(second.extractedHandles.length, 0);
    assert.equal(second.deduplicatedIds.length, 2);

    const bumped = storage.connection.prepare('SELECT validated_count FROM memories').all() as { validated_count: number }[];
    assert.ok(bumped.every((r) => r.validated_count === 2));

    storage.close();
  });

  it('wires offline fallback extraction seamlessly into Extract-Before-Fold cold maintenance', async () => {
    const storage = new CompanionStorage(':memory:');
    storage.open();
    const now = '2026-12-01T00:00:00Z';
    storage.upsertRole({ roleId: 'psyche', displayName: 'Psyche', activeL0Rev: 1, configJson: '{}', createdAt: now, updatedAt: now });
    storage.upsertPerson({ personId: 'per_1', privacyHash: 'n_1', canonicalName: 'UserA', profileJson: '{}', createdAt: now, updatedAt: now });
    storage.upsertAudience({ audienceId: 'aud_dm_1', roleId: 'psyche', kind: 'private', visibilityPolicy: 'private_only', defaultPersonId: 'per_1', externalScope: 'dm:1', addressRulesJson: '{}', createdAt: now });

    const appendedOps: unknown[] = [];
    const session: DshSurfaceSessionLike = {
      id: 'sess_fold_extract',
      surfaceNodes: [
        { seq: 0, type: 'system/message', text: 'L0' },
        { seq: 1, type: 'user/message', text: '我最近一直在赶博士毕业论文，每天都熬夜好焦虑。' },
        { seq: 2, type: 'assistant/message', text: '别死磕深夜效率，明天列个两小时能做完的小块。' },
        { seq: 3, type: 'user/message', text: '打算明天先写完第三章实验分析部分。' },
        { seq: 4, type: 'assistant/message', text: '嗯，第三章先把图表摆上去会顺很多。' },
        { seq: 5, type: 'user/message', text: '收到' },
        { seq: 6, type: 'assistant/message', text: '早点休息' },
      ],
      append(_type, data) {
        appendedOps.push(data);
        return 99;
      },
    };

    const compactor = new CompanionColdCompactor();
    let extractedCount = 0;
    const res = await compactor.runColdMaintenance({
      session,
      retainRecentTurns: 2,
      async extractBeforeFold(extractSlice) {
        const out = await extractMemoriesFromTurns({
          storage,
          nodes: extractSlice,
          scope: { roleId: 'psyche', audienceId: 'aud_dm_1', visibility: 'private_only', ownerPersonId: 'per_1' },
          sessionId: session.id,
          nowIso: now,
        });
        extractedCount = out.extractedHandles.length;
      },
      async summarizeEpisode() {
        return { handle: 'ep/1', summary: '讨论论文第三章推进计划。' };
      },
    });

    assert.equal(res.folded, true);
    assert.ok(extractedCount >= 2);
    assert.equal(appendedOps.length, 1);

    storage.close();
  });
});
