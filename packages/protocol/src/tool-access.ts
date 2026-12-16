// Shared by the DSH settings client and the host. Omission means automatic.
export const conversations = ['group', 'private', 'owner'] as const;
export type Conversation = typeof conversations[number];
export interface ToolRule {
  name: string;
  scope: Conversation;
  mode: 'allow' | 'deny';
  fingerprint: string;
}
export type ToolKind = 'utility' | 'memory' | 'social' | 'delegation' | 'code' | 'network' |
  'files' | 'skill' | 'external';
export interface ToolAssessment {
  kind: ToolKind;
  automatic: boolean;
  fingerprint: string;
}
export interface ToolCatalog {
  enforcement: 'guard' | 'pre-execute';
  unavailable: Conversation[];
  tools: Array<{ name: string; scopes: Partial<Record<Conversation, ToolAssessment>> }>;
}

export function readToolRules(value: unknown): ToolRule[] {
  if (!Array.isArray(value)) return [];
  const rules: ToolRule[] = [];
  for (const item of value) {
    if (!item || typeof item.name !== 'string' || !item.name || !conversations.includes(item.scope)) continue;
    rules.push({
      name: item.name, scope: item.scope, mode: item.mode === 'allow' ? 'allow' : 'deny',
      fingerprint: typeof item.fingerprint === 'string' ? item.fingerprint : '',
    });
  }
  return rules;
}

export function toolDecision(assessment: ToolAssessment, rules: readonly ToolRule[]) {
  if (!rules.length) return assessment.automatic ? 'auto-allow' : 'auto-deny';
  if (rules.some(r => r.mode !== 'allow')) return 'deny';
  if (!assessment.fingerprint || rules.some(r => r.fingerprint !== assessment.fingerprint)) return 'stale';
  return 'allow';
}
