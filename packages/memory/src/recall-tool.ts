import type { VisibilityPolicy } from '../../protocol/src/index.ts';
import type { CompanionStorage } from '../../storage/src/index.ts';

export interface RecallReadRequest {
  readonly handle: string;
  readonly offset?: number;
  readonly limit?: number;
}

export interface RecallReadResult {
  readonly found: boolean;
  readonly handle: string;
  readonly preview?: string;
  readonly contentSlice?: string;
  readonly totalChars?: number;
  readonly nextOffset?: number | null;
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly linkedHandles?: readonly {
    readonly handle: string;
    readonly edgeType: string;
    readonly previewText: string;
  }[];
  readonly error?: string;
}

export function executeRecallRead(
  storage: CompanionStorage,
  scope: {
    readonly roleId: string;
    readonly audienceId: string;
    readonly allowedVisibilities: readonly VisibilityPolicy[];
  },
  req: RecallReadRequest,
): RecallReadResult {
  const found = storage.getRecallObjectWithAcl(req.handle, scope);
  if (!found) {
    return {
      found: false,
      handle: req.handle,
      error: 'Handle not found or outside authorized 3D scope',
    };
  }

  const fullText =
    found.detail && typeof found.detail.content === 'string'
      ? found.detail.content
      : found.object.previewText;
  const offset = Math.max(0, Math.floor(req.offset ?? 0));
  const limit = Math.max(200, Math.min(8000, Math.floor(req.limit ?? 4000)));
  const contentSlice = fullText.slice(offset, offset + limit);
  const nextOffset = offset + limit < fullText.length ? offset + limit : null;

  return {
    found: true,
    handle: found.object.handle,
    preview: found.object.previewText,
    contentSlice,
    totalChars: fullText.length,
    nextOffset,
    metadata: found.detail
      ? {
          kind: found.detail.kind,
          epistemicKind: found.detail.epistemic_kind,
          eventAt: found.detail.event_at,
          status: found.detail.status,
        }
      : undefined,
    linkedHandles: found.outgoingEdges.map((edge) => ({
      handle: String(edge.dst_handle),
      edgeType: String(edge.edge_type),
      previewText: String(edge.preview_text),
    })),
  };
}
