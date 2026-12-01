/**
 * Cold-Cache Extract-Before-Fold & Native DSH `surfaceOp: { op: 'replace' }` Compactor.
 *
 * Engineering invariant:
 *   NEVER writes plugin-specific persistent @messageProjection event types into DSH logs.
 *   All cold-boundary folding and expired <cue> cleanup uses strictly standard DSH
 *   `user/message` replacement events (`surfaceOp: { op: 'replace', startSeq, endSeq }`),
 *   so unloading this plugin never bricks DSH replay or session reads.
 */

export interface DshSurfaceNodeView {
  readonly seq: number;
  readonly type: 'system/message' | 'developer/message' | 'user/message' | 'assistant/message' | 'tool/result';
  readonly sourceKind?: string;
  readonly text: string;
}

export interface DshSurfaceSessionLike {
  readonly id: string;
  readonly surfaceNodes: readonly DshSurfaceNodeView[];
  append(
    type: 'user/message',
    data: {
      readonly role: 'user';
      readonly content: readonly { readonly type: 'text'; readonly text: string }[];
      readonly source: { readonly kind: 'user' | 'compact-checkpoint'; readonly form?: string };
      readonly surfaceOp: { readonly op: 'replace'; readonly startSeq: number; readonly endSeq: number };
      readonly sourceEventSeqs: readonly number[];
    },
  ): number;
}

export interface FoldPlan {
  readonly extractSlice: readonly DshSurfaceNodeView[];
  readonly foldRange: { readonly startSeq: number; readonly endSeq: number; readonly sourceSeqs: readonly number[] } | null;
  readonly isolatedCueSeqsToNeutralize: readonly number[];
}

export function planColdCacheFold(
  nodes: readonly DshSurfaceNodeView[],
  opts: { readonly retainRecentTurns?: number; readonly minFoldNodes?: number } = {},
): FoldPlan {
  const retainCount = Math.max(2, opts.retainRecentTurns ?? 6);
  const minFoldNodes = Math.max(2, opts.minFoldNodes ?? 4);

  // Never touch surface node 0 (L0 frozen system/message)
  const nonHead = nodes.filter((n) => n.seq > 0);
  if (nonHead.length <= retainCount) {
    // Only neutralize isolated expired companion-cue nodes inside retained window (excluding very latest turn)
    const latestSeq = nonHead.at(-1)?.seq ?? -1;
    const isolated = nonHead
      .filter((n) => n.seq < latestSeq && n.sourceKind === 'companion-cue')
      .map((n) => n.seq);
    return {
      extractSlice: [],
      foldRange: null,
      isolatedCueSeqsToNeutralize: isolated,
    };
  }

  const cutIdx = nonHead.length - retainCount;
  const foldCandidates = nonHead.slice(0, cutIdx);
  const retainedTail = nonHead.slice(cutIdx);
  const latestTailSeq = retainedTail.at(-1)?.seq ?? -1;

  const isolated = retainedTail
    .filter((n) => n.seq < latestTailSeq && n.sourceKind === 'companion-cue')
    .map((n) => n.seq);

  if (foldCandidates.length < minFoldNodes) {
    return {
      extractSlice: [],
      foldRange: null,
      isolatedCueSeqsToNeutralize: isolated,
    };
  }

  const startSeq = foldCandidates[0].seq;
  const endSeq = foldCandidates[foldCandidates.length - 1].seq;
  const sourceSeqs = foldCandidates.map((n) => n.seq);
  const extractSlice = foldCandidates.filter(
    (n) => n.sourceKind !== 'companion-cue' && n.sourceKind !== 'runtime-context',
  );

  return {
    extractSlice,
    foldRange: { startSeq, endSeq, sourceSeqs },
    isolatedCueSeqsToNeutralize: isolated,
  };
}

export class CompanionColdCompactor {
  async runColdMaintenance(params: {
    readonly session: DshSurfaceSessionLike;
    readonly extractBeforeFold: (nodes: readonly DshSurfaceNodeView[]) => Promise<void>;
    readonly summarizeEpisode: (nodes: readonly DshSurfaceNodeView[]) => Promise<{ readonly handle: string; readonly summary: string }>;
    readonly retainRecentTurns?: number;
  }): Promise<{ readonly folded: boolean; readonly cuesCleaned: number; readonly newWatermarkSeq: number | null }> {
    const plan = planColdCacheFold(params.session.surfaceNodes, {
      retainRecentTurns: params.retainRecentTurns,
    });

    let folded = false;
    let newWatermarkSeq: number | null = null;

    if (plan.foldRange !== null) {
      // Step 1: Extract raw dialogue into LivingMemory BEFORE folding
      if (plan.extractSlice.length > 0) {
        await params.extractBeforeFold(plan.extractSlice);
      }

      // Step 2: Fold range via standard DSH native `surfaceOp: { op: 'replace' }`
      const digest = await params.summarizeEpisode(plan.extractSlice);
      const digestText = `[Episode digest ${digest.handle} — background continuity only]\n${digest.summary.trim()}`;

      params.session.append('user/message', {
        role: 'user',
        content: [{ type: 'text', text: digestText }],
        source: { kind: 'compact-checkpoint' },
        surfaceOp: {
          op: 'replace',
          startSeq: plan.foldRange.startSeq,
          endSeq: plan.foldRange.endSeq,
        },
        sourceEventSeqs: plan.foldRange.sourceSeqs,
      });
      folded = true;
      newWatermarkSeq = plan.foldRange.endSeq;
    }

    // Step 3: Clean up isolated expired <cue> nodes in retained tail via native single-seq replace
    for (const seq of plan.isolatedCueSeqsToNeutralize) {
      params.session.append('user/message', {
        role: 'user',
        content: [{ type: 'text', text: '[expired turn cue]' }],
        source: { kind: 'compact-checkpoint' },
        surfaceOp: {
          op: 'replace',
          startSeq: seq,
          endSeq: seq,
        },
        sourceEventSeqs: [seq],
      });
    }

    return {
      folded,
      cuesCleaned: plan.isolatedCueSeqsToNeutralize.length,
      newWatermarkSeq,
    };
  }
}
