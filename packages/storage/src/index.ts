export {
  CompanionStorage,
  buildScopedPersonHandle,
  type ApplyConsolidationResult,
  type ForkOverrides,
  type InsertMemoryInput,
  type RegisterEpisodeDigestInput,
  type UpsertMemoryVecChunkInput,
} from './db.ts';
export { SCHEMA_DDL, SCHEMA_VERSION } from './schema.ts';
export {
  TOKENIZER_VERSION,
  buildFtsMatchExpr,
  tokenize,
  tokensToFtsDoc,
} from './tokenizer.ts';
