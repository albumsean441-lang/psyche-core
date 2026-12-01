export { CompanionStorage, type ForkOverrides, type InsertMemoryInput } from './db.ts';
export { SCHEMA_DDL, SCHEMA_VERSION } from './schema.ts';
export {
  TOKENIZER_VERSION,
  buildFtsMatchExpr,
  tokenize,
  tokensToFtsDoc,
} from './tokenizer.ts';
