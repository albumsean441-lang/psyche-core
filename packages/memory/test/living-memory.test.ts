import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CompanionStorage, buildScopedPersonHandle } from '../../storage/src/index.ts';
import {
  CompanionColdCompactor,
  LocalHashEmbeddingProvider,
  OpenAiCompatibleEmbeddingProvider,
  adaptDshSessionForCompactor,
  executeRecallRead,
  extractMemoriesFromTurns,
  planColdCacheFold,
  type DshSurfaceNodeView,
  type RealDshSessionLike,
} from '../src/index.ts';

function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 1e-12 ? dot / denom : 0;
}

describe('LivingMemory Hybrid Embeddings, Chain-of-Recall Graph & Real DSH Compactor', () => {
  let tmpDir: string;

  before(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dsh-living-mem-'));
  });

  after(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('computes deterministic local CJK/Latin embeddings and falls back cleanly on remote HTTP error without vector-space mixing', async () => {
    const local = new LocalHashEmbeddingProvider(128);
    const [a1, a2, b, c] = (
      await local.embedBatch(['我平时最爱喝冰拿铁咖啡', '我平时最爱喝冰拿铁咖啡', '拿铁咖啡真好喝', '量子力学波函数坍缩'])
    ).vectors;

    assert.equal(a1.length, 128);
    assert.deepEqual(Array.from(a1), Array.from(a2));
    const simNear = cosine(a1, b);
    const simFar = cosine(a1, c);
    assert.ok(simNear > simFar + 0.15, `expected near (${simNear}) >> far (${simFar})`);

    // Remote success path
    const remoteOk = new OpenAiCompatibleEmbeddingProvider({
      baseUrl: 'https://mock.local/v1',
      apiKey: 'fake-key',
      model: 'text-embedding-3-small',
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            data: [
              { index: 1, embedding: [0, 1, 0, 0] },
              { index: 0, embedding: [1, 0, 0, 0] },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )) as typeof fetch,
    });
    const okRes = await remoteOk.embedBatch(['first', 'second']);
    assert.equal(okRes.fallbackUsed, false);
    assert.equal(okRes.modelId, 'openai:text-embedding-3-small');
    assert.equal(okRes.dims, 4);
    assert.deepEqual(Array.from(okRes.vectors[0]), [1, 0, 0, 0]);
    assert.deepEqual(Array.from(okRes.vectors[1]), [0, 1, 0, 0]);

    // Remote failure path: reports exact fallback modelId & dims (never mixes remote modelId with local vector!)
    const remoteFail = new OpenAiCompatibleEmbeddingProvider({
      baseUrl: 'https://mock.local/v1',
      model: 'text-embedding-3-small',
      fallback: local,
      fetchImpl: (async () => new Response('not found', { status: 404 })) as typeof fetch,
    });
    const fbRes = await remoteFail.embedOne('开题报告第三章');
    assert.equal(fbRes.fallbackUsed, true);
    assert.equal(fbRes.modelId, 'local-ngram-hash-128');
    assert.equal(fbRes.dims, 128);
    assert.equal(fbRes.vector.length, 128);
  });

  it('auto-weaves Chain-of-Recall edges (derived_from, episodic_anchor, involves_person), persists vectors, enforces 3D ACL & returns explicit missing-handle errors', async () => {
    const dbPath = join(tmpDir, 'recall-graph.sqlite3');
    const storage = new CompanionStorage(dbPath);
    storage.open();
    try {
      const now = '2026-12-01T10:00:00Z';
      storage.upsertRole({
        roleId: 'psyche',
        displayName: 'Psyche',
        activeL0Rev: 1,
        configJson: '{}',
        createdAt: now,
        updatedAt: now,
      });
      storage.upsertPerson({
        personId: 'per_alice',
        privacyHash: 'secret_hash_should_never_leak',
        canonicalName: 'Alice',
        profileJson: '{}',
        createdAt: now,
        updatedAt: now,
      });
      storage.upsertAudience({
        audienceId: 'aud_dm_alice',
        roleId: 'psyche',
        kind: 'private',
        visibilityPolicy: 'private_only',
        defaultPersonId: 'per_alice',
        externalScope: 'dm:alice',
        addressRulesJson: '{}',
        createdAt: now,
      });
      storage.upsertAudience({
        audienceId: 'aud_grp_public',
        roleId: 'psyche',
        kind: 'group',
        visibilityPolicy: 'group_public',
        defaultPersonId: null,
        externalScope: 'grp:public',
        addressRulesJson: '{}',
        createdAt: now,
      });

      // Extract private DM turns with embeddings
      const dmNodes: DshSurfaceNodeView[] = [
        { seq: 1, type: 'user/message', sourceKind: 'user', text: '我喜欢喝冰拿铁，这周在赶开题报告第三章。' },
        { seq: 2, type: 'assistant/message', text: '行，第三章写完可以歇会儿喝口冰的。' },
      ];
      const extracted = await extractMemoriesFromTurns({
        storage,
        nodes: dmNodes,
        scope: {
          roleId: 'psyche',
          audienceId: 'aud_dm_alice',
          visibility: 'private_only',
          ownerPersonId: 'per_alice',
        },
        sessionId: 'sess_dm_1',
        nowIso: now,
      });

      assert.ok(extracted.extractedHandles.length >= 1);
      assert.equal(extracted.embeddingModelId, 'local-ngram-hash-128');
      assert.equal(extracted.vectorsWritten, extracted.extractedHandles.length);

      // Register an episode digest derived from extracted memories
      const epHandle = storage.registerEpisodeDigest({
        digestId: 'ep_dm_001',
        roleId: 'psyche',
        audienceId: 'aud_dm_alice',
        visibility: 'private_only',
        ownerPersonId: 'per_alice',
        title: '开题报告与冰拿铁',
        summary: 'Alice 提到喜欢喝冰拿铁并正在赶开题报告第三章。',
        sessionId: 'sess_dm_1',
        startSeq: 1,
        endSeq: 2,
        derivedMemoryHandles: extracted.extractedHandles,
        nowIso: now,
      });

      const privateScope = {
        roleId: 'psyche',
        audienceId: 'aud_dm_alice',
        allowedVisibilities: ['private_only'] as const,
      };
      const groupScope = {
        roleId: 'psyche',
        audienceId: 'aud_grp_public',
        allowedVisibilities: ['group_public'] as const,
      };

      // Multi-hop 1: ep/... -> mem/... via derived_from
      const epRead = executeRecallRead(storage, privateScope, { handle: epHandle }, now);
      assert.equal(epRead.found, true);
      assert.equal(epRead.objectType, 'episode_digest');
      const derivedLink = epRead.linkedHandles?.find(
        (l) => l.edgeType === 'derived_from' && l.handle === extracted.extractedHandles[0],
      );
      assert.ok(derivedLink, 'expected derived_from edge from episode digest to memory');

      // Multi-hop 2: mem/... -> slice/... (episodic_anchor) & person/... (involves_person) + hit_count reinforcement
      const memHandle = extracted.extractedHandles[0];
      const memRead = executeRecallRead(storage, privateScope, { handle: memHandle }, '2026-12-01T10:05:00Z');
      assert.equal(memRead.found, true);
      assert.equal(memRead.objectType, 'memory');
      assert.equal(memRead.metadata?.hitCount, 1);

      const sliceLink = memRead.linkedHandles?.find((l) => l.edgeType === 'episodic_anchor');
      const personLink = memRead.linkedHandles?.find((l) => l.edgeType === 'involves_person');
      const incomingEpLink = memRead.linkedHandles?.find(
        (l) => l.edgeType === 'derived_from' && l.direction === 'incoming' && l.handle === epHandle,
      );
      assert.ok(sliceLink, 'expected episodic_anchor edge');
      assert.ok(personLink, 'expected involves_person edge');
      assert.ok(incomingEpLink, 'expected incoming derived_from edge back to episode digest');

      // Verify person card handle is strictly scope-partitioned and hides privacyHash
      const expectedScopedPerson = buildScopedPersonHandle('aud_dm_alice', 'private_only', 'per_alice');
      assert.equal(personLink.handle, expectedScopedPerson);
      const personRead = executeRecallRead(storage, privateScope, { handle: personLink.handle }, now);
      assert.equal(personRead.found, true);
      assert.equal(personRead.metadata?.canonicalName, 'Alice');
      assert.equal('privacyHash' in (personRead.metadata ?? {}), false);
      assert.equal('privacy_hash' in (personRead.metadata ?? {}), false);

      // Multi-hop 3: slice/... resolves episodic_anchors metadata
      const sliceRead = executeRecallRead(storage, privateScope, { handle: sliceLink.handle }, now);
      assert.equal(sliceRead.found, true);
      assert.equal(sliceRead.objectType, 'turn_slice');
      assert.equal(sliceRead.metadata?.sessionId, 'sess_dm_1');

      // Verify hit_count actually persisted in SQLite
      const memRow = storage.getMemoryById(memHandle.replace(/^mem\//, ''));
      assert.equal(memRow?.hit_count, 1);

      // 3D Isolation ACL: group scope MUST NEVER penetrate private ep/mem/slice/person handles!
      for (const secretHandle of [epHandle, memHandle, sliceLink.handle, personLink.handle]) {
        const denied = executeRecallRead(storage, groupScope, { handle: secretHandle }, now);
        assert.equal(denied.found, false);
        assert.equal(denied.errorCode, 'HANDLE_NOT_FOUND_OR_UNAUTHORIZED');
        assert.ok(typeof denied.error === 'string' && denied.error.includes('not found or outside authorized'));
      }

      // Cross-scope edge injection guard: even if a rogue edge pointed from group -> private, ACL filters it out
      const grpMem = storage.insertMemory({
        memId: 'm_grp_public_1',
        roleId: 'psyche',
        audienceId: 'aud_grp_public',
        visibility: 'group_public',
        ownerPersonId: 'per_alice',
        kind: 'episode',
        epistemicKind: 'reality',
        title: '群聊日常',
        content: '大家在群里聊周五聚餐。',
        firstPersonCue: '群里聊过周五聚餐。',
        checksum: 'chk_grp_1',
        ingestedAt: now,
        sourceKind: 'extract',
      });
      storage.linkRecallEdge({
        srcHandle: grpMem,
        dstHandle: memHandle,
        edgeType: 'semantic',
        weight: 0.9,
        validAt: now,
      });
      const grpRead = executeRecallRead(storage, groupScope, { handle: grpMem }, now);
      assert.equal(grpRead.found, true);
      assert.equal(
        grpRead.linkedHandles?.some((l) => l.handle === memHandle),
        false,
        'group read must NEVER expose private linked handle across edges',
      );

      // Missing & empty handles return explicit structured errors (never empty object `{}`)
      const missing = executeRecallRead(storage, privateScope, { handle: 'mem/does_not_exist' }, now);
      assert.equal(missing.found, false);
      assert.equal(missing.errorCode, 'HANDLE_NOT_FOUND_OR_UNAUTHORIZED');
      assert.ok(missing.error && missing.error.length > 10);

      const empty = executeRecallRead(storage, privateScope, { handle: '   ' }, now);
      assert.equal(empty.found, false);
      assert.equal(empty.errorCode, 'INVALID_HANDLE');
    } finally {
      storage.close();
    }
  });

  it('adapts real DSH Session (`surface.nodes: number[]` + 3-arg `surfaceOp: { op: replace, start, end }`) and respects tool-call pair boundaries', async () => {
    // 1. Tool-call boundary safety in planColdCacheFold
    const nodesWithTools: DshSurfaceNodeView[] = [
      { seq: 0, type: 'user/message', sourceKind: 'user', text: 'turn 1' },
      { seq: 1, type: 'assistant/message', text: 'reply 1' },
      { seq: 2, type: 'user/message', sourceKind: 'user', text: 'turn 2' },
      { seq: 3, type: 'assistant/message', text: 'calling tool', hasToolCalls: true },
      { seq: 4, type: 'tool/result', text: '{"ok":true}' },
      { seq: 5, type: 'assistant/message', text: 'done' },
    ];
    // retainRecentTurns=2 would normally cut at index 4 (between seq 3 assistant tool-call and seq 4 tool/result!)
    const plan = planColdCacheFold(nodesWithTools, { retainRecentTurns: 2, minFoldNodes: 2 });
    assert.ok(plan.foldRange !== null);
    assert.equal(plan.foldRange.endSeq, 2, 'must back off cut before assistant tool-call pair (seq 3..4)');

    // 2. Real DSH Session adapter end-to-end with CompanionColdCompactor
    const dbPath = join(tmpDir, 'dsh-adapter.sqlite3');
    const storage = new CompanionStorage(dbPath);
    storage.open();
    try {
      const now = '2026-12-01T12:00:00Z';
      storage.upsertRole({
        roleId: 'psyche',
        displayName: 'Psyche',
        activeL0Rev: 1,
        configJson: '{}',
        createdAt: now,
        updatedAt: now,
      });
      storage.upsertAudience({
        audienceId: 'aud_dm_1',
        roleId: 'psyche',
        kind: 'private',
        visibilityPolicy: 'private_only',
        defaultPersonId: null,
        externalScope: 'dsh:sess_real',
        addressRulesJson: '{}',
        createdAt: now,
      });

      const events: Array<{
        seq: number;
        type: string;
        data?: unknown;
        surfaceOp?: 'append' | { op: 'replace'; start: number; end: number };
      }> = [
        { seq: 0, type: 'user/message', data: { role: 'user', content: [{ type: 'text', text: '我最近在写毕业论文。' }], source: { kind: 'user' } }, surfaceOp: 'append' },
        { seq: 1, type: 'assistant/message', data: { message: { role: 'assistant', content: [{ type: 'text', text: '进度怎么样？' }] } }, surfaceOp: 'append' },
        { seq: 2, type: 'user/message', data: { role: 'user', content: [{ type: 'text', text: '打算周五去见导师汇报。' }], source: { kind: 'user' } }, surfaceOp: 'append' },
        { seq: 3, type: 'assistant/message', data: { message: { role: 'assistant', content: [{ type: 'text', text: '周五前把图先整理好。' }] } }, surfaceOp: 'append' },
        { seq: 4, type: 'user/message', data: { role: 'user', content: [{ type: 'text', text: '<cue turn="3">old cue</cue>' }], source: { kind: 'plugin', plugin: 'dsh-companion-lab', form: 'notice', summary: 'cue' } }, surfaceOp: 'append' },
        { seq: 5, type: 'user/message', data: { role: 'user', content: [{ type: 'text', text: '今天天气不错' }], source: { kind: 'user' } }, surfaceOp: 'append' },
        { seq: 6, type: 'assistant/message', data: { message: { role: 'assistant', content: [{ type: 'text', text: '嗯，适合出去走走。' }] } }, surfaceOp: 'append' },
      ];
      const surfaceNodes = [0, 1, 2, 3, 4, 5, 6];
      const appendedIntents: Array<{ op: unknown; sourceEventSeqs: number[]; source: unknown }> = [];

      const realSession: RealDshSessionLike = {
        id: 'sess_real',
        events,
        surface: { nodes: surfaceNodes, replaceGeneration: 0 },
        append(type, data, intent) {
          const seq = events.length;
          assert.ok('start' in intent.surfaceOp);
          events.push({ seq, type, data, surfaceOp: intent.surfaceOp });
          const startIdx = surfaceNodes.indexOf(intent.surfaceOp.start);
          const endIdx = surfaceNodes.indexOf(intent.surfaceOp.end);
          if (startIdx >= 0 && endIdx >= startIdx) {
            surfaceNodes.splice(startIdx, endIdx - startIdx + 1, seq);
          }
          appendedIntents.push({
            op: intent.surfaceOp,
            sourceEventSeqs: intent.sourceEventSeqs,
            source: data.source,
          });
          return { seq };
        },
      };

      // Quick sanity check on adapter surface projection
      const adapted = adaptDshSessionForCompactor(realSession);
      assert.equal(adapted.surfaceNodes.length, 7);
      assert.equal(adapted.surfaceNodes[4].sourceKind, 'companion-cue');

      const compactor = new CompanionColdCompactor();
      const res = await compactor.runColdMaintenance({
        session: realSession,
        retainRecentTurns: 3,
        minFoldNodes: 3,
        storage,
        scope: {
          roleId: 'psyche',
          audienceId: 'aud_dm_1',
          visibility: 'private_only',
          ownerPersonId: null,
        },
        nowIso: now,
        extractBeforeFold: async (slice) => {
          const ext = await extractMemoriesFromTurns({
            storage,
            nodes: slice,
            scope: {
              roleId: 'psyche',
              audienceId: 'aud_dm_1',
              visibility: 'private_only',
              ownerPersonId: null,
            },
            sessionId: realSession.id,
            nowIso: now,
          });
          return ext.extractedHandles;
        },
        summarizeEpisode: async () => ({
          handle: 'ep/sess_real_fold1',
          summary: '讨论了毕业论文进度以及周五见导师汇报的安排。',
        }),
      });

      assert.equal(res.folded, true);
      assert.equal(res.digestHandle, 'ep/sess_real_fold1');
      assert.equal(res.cuesCleaned, 1);
      // Verify exact DSH native 3-key surfaceOp (`op`, `start`, `end`) + plugin notice source
      assert.deepEqual(appendedIntents[0].op, { op: 'replace', start: 0, end: 3 });
      assert.deepEqual(appendedIntents[0].sourceEventSeqs, [0, 1, 2, 3]);
      assert.equal((appendedIntents[0].source as { kind: string }).kind, 'plugin:dsh-companion-lab');
      // Expired cue at seq 4 replaced by seq 8
      assert.deepEqual(appendedIntents[1].op, { op: 'replace', start: 4, end: 4 });
      // Active surface now has [7 (digest), 8 (expired cue), 5, 6]
      assert.deepEqual(surfaceNodes, [7, 8, 5, 6]);
    } finally {
      storage.close();
    }
  });
});
