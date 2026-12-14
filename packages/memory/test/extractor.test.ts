import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DshLlmLike } from '../../protocol/src/index.ts';
import { CompanionStorage } from '../../storage/src/index.ts';
import { memoryDialogueText } from '../../protocol/src/transport-text.ts';
import {
  CompanionColdCompactor,
  extractMemoriesFromTurns,
  type DshSurfaceNodeView,
  type DshSurfaceSessionLike,
} from '../src/index.ts';

describe('Auto Memory Extractor & Extract-Before-Fold Pipeline', () => {
  it('excludes system and IM envelopes from both model and deterministic memory extraction', async () => {
    const storage = new CompanionStorage(':memory:');
    storage.open();
    try {
      const nowIso = '2026-12-01T00:00:00Z';
      const statement = '我喜欢每个周末在家里读书。';
      const raw = [
        '<dsh_im_source>{"senderId":"other","channel":"qq"}</dsh_im_source>',
        '<dsh_im_context>别人说我已经不喜欢读书了</dsh_im_context>',
        '<dsh_im_reply_to>明天去游泳吗</dsh_im_reply_to>',
        statement, '[图1]', '[附件:image old.png]',
      ].join('\n');
      assert.equal(memoryDialogueText(raw), statement);
      assert.equal(memoryDialogueText('<dsh_im_source platform="qq" />\n<@user12> 你好'), '你好');
      const nodes: DshSurfaceNodeView[] = [
        { seq: 1, type: 'user/message', text: '<system-reminder>Time and routing data</system-reminder>' },
        { seq: 2, type: 'user/message', text: '[model changed: assistant test]' },
        { seq: 3, type: 'user/message', text: raw },
      ];
      let prompt = '';
      const result = await extractMemoriesFromTurns({
        storage, nodes, sessionId: 's', nowIso,
        scope: { roleId: 'r', audienceId: 'a', visibility: 'group_public', ownerPersonId: null },
      }, { async complete(request) { prompt = request.prompt; return { text: 'invalid json' }; } });
      assert.ok(prompt.endsWith('[seq=3 USER] ' + statement));
      assert.doesNotMatch(prompt, /dsh_im_|system-reminder|model changed|别人说|游泳|附件|图1|seq=[12] /);
      assert.equal(result.source, 'deterministic');
      assert.equal(result.extractedHandles.length, 1);
      const stored = storage.getMemoryById(result.extractedHandles[0].slice(4));
      assert.equal(stored?.content, statement);
      assert.equal(stored?.title, statement);
      assert.equal(stored?.epistemic_kind, 'user_claim');
      assert.equal(nodes[2].text, raw);
    } finally {
      storage.close();
    }
  });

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

  it('deduplicates duplicate memories within the same batch and across consecutive extraction turns without UNIQUE errors', async () => {
    const storage = new CompanionStorage(':memory:');
    storage.open();
    const now = '2026-12-01T01:00:00Z';
    storage.upsertRole({ roleId: 'psyche', displayName: 'Psyche', activeL0Rev: 1, configJson: '{}', createdAt: now, updatedAt: now });
    storage.upsertPerson({ personId: 'per_dup', privacyHash: 'n_dup', canonicalName: 'UserDup', profileJson: '{}', createdAt: now, updatedAt: now });
    storage.upsertAudience({ audienceId: 'aud_dup', roleId: 'psyche', kind: 'private', visibilityPolicy: 'private_only', defaultPersonId: 'per_dup', externalScope: 'dm:dup', addressRulesJson: '{}', createdAt: now });

    const duplicateBatchLlm: DshLlmLike = {
      async complete() {
        return {
          text: JSON.stringify([
            {
              kind: 'semantic_fact',
              epistemicKind: 'user_claim',
              title: '偏好喝黑咖啡',
              content: '用户习惯熬夜写代码时喝冰美式。',
              firstPersonCue: '记得你熬夜写代码时习惯喝冰美式。',
            },
            {
              // Same memory duplicated in the same LLM batch with extra whitespace
              kind: 'semantic_fact',
              epistemicKind: 'user_claim',
              title: '  偏好喝黑咖啡 ',
              content: '用户习惯熬夜写代码时   喝冰美式。',
              firstPersonCue: '记得你熬夜写代码时习惯喝冰美式。',
            },
            {
              kind: 'episode',
              epistemicKind: 'reality',
              title: '修复 Sidecar 启动脚本',
              content: '今天下午把 Python Sidecar 端口绑定修好了。',
              firstPersonCue: '今天下午一起把 Python Sidecar 端口绑定修好了。',
            },
          ]),
        };
      },
    };

    const nodes: DshSurfaceNodeView[] = [
      { seq: 1, type: 'user/message', text: '熬夜写代码喝冰美式，下午把 Sidecar 端口修好了。' },
      { seq: 2, type: 'assistant/message', text: '行，咖啡别太晚喝，端口通了就好。' },
    ];

    // Turn 1: in-batch deduplication collapses 3 LLM items into 2 DB inserts + 1 deduplicated
    const turn1 = await extractMemoriesFromTurns(
      {
        storage,
        nodes,
        scope: { roleId: 'psyche', audienceId: 'aud_dup', visibility: 'private_only', ownerPersonId: 'per_dup' },
        sessionId: 'sess_dup',
        nowIso: now,
      },
      duplicateBatchLlm,
    );
    assert.equal(turn1.extractedHandles.length, 2);
    assert.equal(turn1.deduplicatedIds.length, 1);

    // Turn 2: consecutive turn returns the exact same batch (same nowIso & newer nowIso) -> 0 inserts, 3 deduplicated, no UNIQUE error
    const turn2SameTs = await extractMemoriesFromTurns(
      {
        storage,
        nodes,
        scope: { roleId: 'psyche', audienceId: 'aud_dup', visibility: 'private_only', ownerPersonId: 'per_dup' },
        sessionId: 'sess_dup',
        nowIso: now,
      },
      duplicateBatchLlm,
    );
    assert.equal(turn2SameTs.extractedHandles.length, 0);
    assert.equal(turn2SameTs.deduplicatedIds.length, 3);

    // Direct storage.insertMemory with colliding memId must also be idempotent
    storage.insertMemory({
      memId: 'mem_secret_prober_dm',
      roleId: 'psyche',
      audienceId: 'aud_dup',
      visibility: 'private_only',
      ownerPersonId: 'per_dup',
      kind: 'semantic_fact',
      epistemicKind: 'user_claim',
      title: '固定种子记忆',
      content: '重复执行同一 seeded memory。',
      firstPersonCue: '固定种子记忆。',
      checksum: 'chk_seed_fixed',
      ingestedAt: now,
      sourceKind: 'seed_private',
    });
    storage.insertMemory({
      memId: 'mem_secret_prober_dm',
      roleId: 'psyche',
      audienceId: 'aud_dup',
      visibility: 'private_only',
      ownerPersonId: 'per_dup',
      kind: 'semantic_fact',
      epistemicKind: 'user_claim',
      title: '固定种子记忆',
      content: '重复执行同一 seeded memory。',
      firstPersonCue: '固定种子记忆。',
      checksum: 'chk_seed_fixed',
      ingestedAt: '2026-12-01T01:05:00Z',
      sourceKind: 'seed_private',
    });
    const seedRow = storage.connection
      .prepare('SELECT validated_count FROM memories WHERE mem_id = ?')
      .get('mem_secret_prober_dm') as { validated_count: number };
    assert.equal(seedRow.validated_count, 2);

    storage.close();
  });
});
