export {
  executeRecallRead,
  type RecallLinkedHandle,
  type RecallReadRequest,
  type RecallReadResult,
} from './recall-tool.ts';
export {
  CompanionColdCompactor,
  adaptDshSessionForCompactor,
  isRealDshSession,
  planColdCacheFold,
  projectDshSessionSurface,
  type DshSurfaceNodeView,
  type DshSurfaceSessionLike,
  type FoldPlan,
  type RealDshSessionLike,
} from './compactor.ts';
export {
  extractMemoriesFromTurns,
  type ExtractMemoriesParams,
  type ExtractMemoriesResult,
} from './extractor.ts';
export {
  LocalHashEmbeddingProvider,
  OpenAiCompatibleEmbeddingProvider,
  computeLocalHashEmbedding,
  createDefaultEmbeddingProvider,
  embeddingContentHash,
  type EmbeddingBatchResult,
  type EmbeddingProvider,
  type OpenAiEmbeddingConfig,
} from './embeddings.ts';
