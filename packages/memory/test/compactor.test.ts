import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CompanionStorage } from '../../storage/src/index.ts';
import { CompanionColdCompactor, executeRecallRead, type DshSurfaceNodeView, type DshSurfaceSessionLike } from '../src/index.ts';

describe('Cold-Cache Native SurfaceOp Compactor & 3D ACL Recall', () => {
  it('folds old turns & neutralizes expired cues using strictly native user/message surfaceOp replace', async () => {
    const appended: Array<{ type: string; data: Record<string, unknown> }> = [];
    const nodes: DshSurfaceNodeView[] = [
      { seq: 0, type: 'system/message', text: 'L0 frozen' },
      { seq: 1, type: 'user/message', sourceKind: 'companion-cue', text: '<cue turn="1" ttl="1">old</cue>' },
      { seq: 2, type: 'user/message', sourceKind: 'user', text: '早上好' },
      { seq: 3, type: 'assistant/message', text: '早安呀' },
      { seq: 4, type: 'user/message', sourceKind: 'user', text: '今天要写开题' },
      { seq: 5, type: 'assistant/message', text: '加油' },
      { seq: 6, type: 'user/message', sourceKind: 'companion-cue', text: '<cue turn="4" ttl="1">mid</cue>' },
      { seq: 7, type: 'user/message', sourceKind: 'user', text: '喝了杯美式' },
      { seq: 8, type: 'assistant/message', text: '别空腹喝太多' },
      { seq: 9, type: 'user/message', sourceKind: 'user', text: '晚上吃火锅' },
    ];

    const fakeSession: DshSurfaceSessionLike = {
      id: 'sess_1',
      surfaceNodes: nodes,
      append(type, data) {
        appended.push({ type, data: data as unknown as Record<string, unknown> });
        return nodes.length + appended.length;
      },
    };

    let extractedSeqs: number[] = [];
    const compactor = new CompanionColdCompactor();
    const result = await compactor.runColdMaintenance({
      session: fakeSession,
      retainRecentTurns: 4,
      extractBeforeFold: async (slice) => {
        extractedSeqs = slice.map((n) => n.seq);
      },
      summarizeEpisode: async () => ({
        handle: 'ep/20261201_1',
        summary: '早上打招呼并聊到写开题报告。',
      }),
    });

    assert.equal(result.folded, true);
    assert.equal(result.cuesCleaned, 1); // seq 6 in retained tail
    // Old cue (seq 1) excluded from LLM memory extraction slice
    assert.deepEqual(extractedSeqs, [2, 3, 4, 5]);
    // Every appended event is strictly standard 'user/message' with surfaceOp: 'replace' (zero custom persistent events!)
    assert.equal(appended.length, 2);
    for (const ev of appended) {
      assert.equal(ev.type, 'user/message');
      assert.deepEqual((ev.data.surfaceOp as { op: string }).op, 'replace');
    }
  });

  it('enforces 3D Scope ACL inside recall_read tool', () => {
    const storage = new CompanionStorage(':memory:');
    storage.open();
    const now = '2026-12-01T00:00:00Z';
    storage.upsertRole({ roleId: 'psyche', displayName: 'Psyche', activeL0Rev: 1, configJson: '{}', createdAt: now, updatedAt: now });
    storage.upsertAudience({ audienceId: 'aud_priv', roleId: 'psyche', kind: 'private', visibilityPolicy: 'private_only', defaultPersonId: null, externalScope: 'dm', addressRulesJson: '{}', createdAt: now });
    storage.upsertAudience({ audienceId: 'aud_grp', roleId: 'psyche', kind: 'group', visibilityPolicy: 'group_public', defaultPersonId: null, externalScope: 'grp', addressRulesJson: '{}', createdAt: now });

    const hPriv = storage.insertMemory({
      memId: 'm_secret',
      roleId: 'psyche',
      audienceId: 'aud_priv',
      visibility: 'private_only',
      kind: 'episode',
      epistemicKind: 'reality',
      title: '私聊秘密',
      content: '只有私聊能看到的内容',
      firstPersonCue: '私聊秘密线索',
      checksum: 'chk1',
      ingestedAt: now,
      sourceKind: 'extract',
    });

    const denied = executeRecallRead(
      storage,
      { roleId: 'psyche', audienceId: 'aud_grp', allowedVisibilities: ['group_public'] },
      { handle: hPriv },
    );
    assert.equal(denied.found, false);

    const allowed = executeRecallRead(
      storage,
      { roleId: 'psyche', audienceId: 'aud_priv', allowedVisibilities: ['private_only'] },
      { handle: hPriv },
    );
    assert.equal(allowed.found, true);
    assert.equal(allowed.contentSlice, '只有私聊能看到的内容');
    storage.close();
  });
});
