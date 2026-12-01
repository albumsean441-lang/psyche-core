/**
 * DeepSeek Harness Host Bundle Entry Point (`dsh-companion-lab`).
 *
 * Exposes standard Cordis 4 plugin surface (`name`, `inject`, `Config`, `apply`)
 * aligned with `bowenliang123/dsh-context` and `@deepseek-ai/dsh-base`.
 */

import {
  mountCompanionLab,
  type CompanionLabConfig,
  type DshContextLike,
} from './packages/core/src/index.ts';

export {
  Config,
  CompanionLabRuntime,
  buildCompanionConfigSchema,
  defaultCompanionLabConfig,
  formatContextBudgetReport,
  getCompanionRuntime,
  inject,
  inspectSessionEvents,
  inspectSessionJsonlFile,
  mountCompanionLab,
  name,
  resolveCompanionLabConfig,
  volatileField,
  type CompanionLabConfig,
  type ContextBudgetReport,
  type DshAgentLike,
  type DshContextLike,
} from './packages/core/src/index.ts';

/** Standard Cordis 4 plugin entry point (`apply(ctx, config) -> void`). */
export function apply(
  ctx: DshContextLike,
  rawConfig: CompanionLabConfig | Record<string, unknown> = {},
): void {
  mountCompanionLab(ctx, rawConfig);
}
