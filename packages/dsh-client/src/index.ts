import * as React from 'react';
import { ReviewPanel } from './review.ts';
import { ExpressionPanel } from './group-expression.ts';
import { ToolAccessPanel } from './tool-access.ts';

const h = React.createElement;

export const name = 'companion-lab-settings';
export const inject = ['slots', 'locale', 'remote', 'remote.session', 'configForms'];

const NAMESPACE = 'dsh-companion-lab';
const DECISION_SECTION_ID = 'dsh-companion-lab-decision';
const EMBEDDINGS_SECTION_ID = 'dsh-companion-lab-embeddings';
const STYLE_ELEMENT_ID = 'dsh-companion-lab-settings-styles';

type CompanionSectionPage = 'general' | 'decision' | 'embeddings' | 'tools' | 'all';

interface ConfigFormSnapshot {
  status: 'loading' | 'ready' | 'unavailable';
  value?: Record<string, any>;
  base?: Record<string, any>;
  user?: Record<string, any>;
  writable: boolean;
  revision?: number;
}

interface ConfigFormOp {
  op: 'set' | 'unset';
  path: string[];
  value?: unknown;
}

interface ConfigFormScope {
  getSnapshot(): ConfigFormSnapshot;
  subscribe(listener: () => void): () => void;
  mutate(ops: ConfigFormOp[], expectedRevision?: number): Promise<boolean>;
}

interface ModelCatalogChoice {
  provider: string;
  model: string;
  label: string;
}

function isZhLocale(ctx: any): boolean {
  try {
    const loc = ctx?.get?.('locale') ?? ctx?.locale;
    const current =
      loc?.getLocale?.()?.active ??
      loc?.getSnapshot?.()?.active ??
      (typeof loc?.current === 'function'
        ? loc.current()
        : typeof loc?.language === 'string'
          ? loc.language
          : typeof navigator !== 'undefined'
            ? navigator.language
            : 'zh-CN');
    return String(current || 'zh').toLowerCase().startsWith('zh');
  } catch {
    return true;
  }
}

function getNested(obj: Record<string, any> | undefined, path: readonly string[], fallback: any = ''): any {
  let cur: any = obj;
  for (const key of path) {
    if (cur == null || typeof cur !== 'object') return fallback;
    cur = cur[key];
  }
  return cur === undefined ? fallback : cur;
}

function cloneJson<T>(val: T): T {
  return JSON.parse(JSON.stringify(val ?? {})) as T;
}

function setNested(obj: Record<string, any>, path: readonly string[], value: unknown): Record<string, any> {
  const next = { ...obj };
  let cursor: Record<string, any> = next;
  for (let i = 0; i < path.length - 1; i += 1) {
    const k = path[i];
    const prev = cursor[k];
    cursor[k] = prev && typeof prev === 'object' && !Array.isArray(prev) ? { ...prev } : {};
    cursor = cursor[k];
  }
  cursor[path[path.length - 1]] = value;
  return next;
}

function parseUtterancesText(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function flattenModelCatalog(rawResult: any): ModelCatalogChoice[] {
  const groups = rawResult?.ok ? rawResult.value?.groups : rawResult?.groups;
  if (!Array.isArray(groups)) return [];
  const out: ModelCatalogChoice[] = [];
  for (const group of groups) {
    const providerId = String(group?.id ?? group?.provider ?? '').trim();
    const providerLabel = String(group?.label ?? group?.name ?? providerId).trim();
    const models = Array.isArray(group?.models) ? group.models : [];
    for (const m of models) {
      const modelId = String(typeof m === 'string' ? m : (m?.id ?? m?.model ?? '')).trim();
      if (!providerId || !modelId) continue;
      const modelLabel = String(typeof m === 'string' ? m : (m?.name ?? m?.label ?? modelId)).trim();
      out.push({
        provider: providerId,
        model: modelId,
        label: `${providerLabel} / ${modelLabel}`,
      });
    }
  }
  return out;
}

function installStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  let el = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ELEMENT_ID;
    el.textContent = `
      .dcl-settings-root {
        display: flex;
        flex-direction: column;
        gap: 16px;
        color: var(--dsw-alias-text-primary, inherit);
        font-size: 13px;
        line-height: 1.5;
        padding-bottom: 16px;
      }
      .dcl-banner {
        border: 1px solid var(--dsw-alias-border-subtle, rgba(128, 128, 148, 0.28));
        background: var(--dsw-alias-surface-secondary, rgba(120, 140, 220, 0.08));
        border-radius: 10px;
        padding: 12px 14px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .dcl-banner-title {
        font-weight: 600;
        font-size: 13px;
      }
      .dcl-banner-text {
        color: var(--dsw-alias-text-secondary, rgba(160, 165, 185, 0.95));
        font-size: 12px;
      }
      .dcl-card {
        border: 1px solid var(--dsw-alias-border-subtle, rgba(128, 128, 148, 0.25));
        background: var(--dsw-alias-surface-primary, rgba(255, 255, 255, 0.02));
        border-radius: 10px;
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .dcl-card-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 12px;
        border-bottom: 1px solid var(--dsw-alias-border-subtle, rgba(128, 128, 148, 0.16));
        padding-bottom: 8px;
      }
      .dcl-card-title {
        font-weight: 600;
        font-size: 14px;
      }
      .dcl-card-desc {
        font-size: 12px;
        color: var(--dsw-alias-text-secondary, rgba(160, 165, 185, 0.9));
      }
      .dcl-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 12px;
      }
      .dcl-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .dcl-field-full {
        grid-column: 1 / -1;
      }
      .dcl-label {
        font-weight: 500;
        font-size: 12px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .dcl-hint {
        font-size: 11px;
        color: var(--dsw-alias-text-secondary, rgba(155, 160, 180, 0.85));
      }
      .dcl-input, .dcl-select, .dcl-textarea {
        width: 100%;
        box-sizing: border-box;
        border-radius: 7px;
        border: 1px solid var(--dsw-alias-border-subtle, rgba(128, 128, 148, 0.32));
        background: var(--dsw-alias-input-bg, rgba(0, 0, 0, 0.14));
        color: inherit;
        padding: 6px 9px;
        font-size: 12px;
        font-family: inherit;
      }
      .dcl-textarea {
        min-height: 76px;
        resize: vertical;
        line-height: 1.45;
      }
      .dcl-toggle-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 6px 0;
      }
      .dcl-inline-row {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .dcl-btn {
        border-radius: 7px;
        border: 1px solid var(--dsw-alias-border-subtle, rgba(128, 128, 148, 0.35));
        background: transparent;
        color: inherit;
        padding: 6px 12px;
        font-size: 12px;
        cursor: pointer;
        font-weight: 500;
      }
      .dcl-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .dcl-btn-primary {
        background: var(--dsw-alias-accent-primary, #3b82f6);
        border-color: var(--dsw-alias-accent-primary, #3b82f6);
        color: #ffffff;
      }
      .dcl-btn-mini {
        padding: 3px 8px;
        font-size: 11px;
      }
      .dcl-footer {
        position: sticky;
        bottom: 0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 12px;
        border-radius: 10px;
        border: 1px solid var(--dsw-alias-border-subtle, rgba(128, 128, 148, 0.28));
        background: var(--dsw-alias-surface-elevated, rgba(22, 24, 30, 0.92));
        backdrop-filter: blur(8px);
        z-index: 4;
      }
      .dcl-status-ok {
        color: #22c55e;
        font-size: 12px;
      }
      .dcl-status-err {
        color: #ef4444;
        font-size: 12px;
      }
      .dcl-status-muted {
        color: var(--dsw-alias-text-secondary, rgba(160, 165, 185, 0.9));
        font-size: 12px;
      }
      .dcl-tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .dcl-tools { container-type: inline-size; }
      .dcl-tool-row {
        display: grid;
        gap: 10px;
        grid-template-columns: minmax(130px, 1.8fr) repeat(3, minmax(105px, 1fr));
        align-items: center;
        border-top: 1px solid var(--dsw-alias-border-subtle, rgba(128,128,148,.18));
        padding-top: 12px;
        overflow-wrap: anywhere;
      }
      .dcl-tool-head { font-size: 12px; }
      .dcl-tool-mobile { display: none; }
      .dcl-tool-cell { min-width: 0; }
      .dcl-tools .dcl-inline-row { flex-wrap: wrap; }
      @container (max-width: 535px) {
        .dcl-tool-row { grid-template-columns: minmax(0, 1fr); gap: 7px; }
        .dcl-tool-head { display: none; }
        .dcl-tool-mobile { display: block; }
        .dcl-tool-cell { display: grid; grid-template-columns: 1fr 1.8fr; align-items: center; }
      }
      .dcl-tab {
        border-radius: 7px;
        border: 1px solid var(--dsw-alias-border-subtle, rgba(128, 128, 148, 0.3));
        background: transparent;
        color: inherit;
        padding: 5px 12px;
        font-size: 12px;
        cursor: pointer;
      }
      .dcl-tab-active {
        background: var(--dsw-alias-accent-primary, #3b82f6);
        border-color: var(--dsw-alias-accent-primary, #3b82f6);
        color: #ffffff;
      }
    `;
    document.head.appendChild(el);
  }
  return () => {
    const existing = document.getElementById(STYLE_ELEMENT_ID);
    if (existing) existing.remove();
  };
}

interface CompanionPanelProps {
  ctx: any;
  form: ConfigFormScope;
  view?: string;
  page?: CompanionSectionPage;
}

const MIRRORED_TO_EXPERIMENT: ReadonlyArray<{
  readonly src: readonly string[];
  readonly dst: readonly string[];
  readonly transform?: (v: unknown) => unknown;
}> = [
  { src: ['decision', 'backend'], dst: ['experiment', 'decisionBackend'] },
  { src: ['decision', 'httpProtocol'], dst: ['experiment', 'decisionHttpProtocol'] },
  { src: ['decision', 'fallbackToDshOnError'], dst: ['experiment', 'decisionFallbackToDsh'] },
  { src: ['decision', 'groupReplyThreshold'], dst: ['experiment', 'decisionGroupThreshold'] },
  { src: ['decision', 'debounceCompleteThreshold'], dst: ['experiment', 'decisionDebounceThreshold'] },
  { src: ['decision', 'maxTokens'], dst: ['experiment', 'decisionMaxTokens'] },
  { src: ['decision', 'endpointUrl'], dst: ['experiment', 'decisionEndpointUrl'] },
  { src: ['sidecar', 'budgetMs'], dst: ['experiment', 'sidecarBudgetMs'] },
];

const GENERAL_PATHS: ReadonlyArray<readonly string[]> = [
  ['roleId'],
  ['llmRoute', 'provider'],
  ['llmRoute', 'model'],
  ['l0Persona', 'roleName'],
  ['l0Persona', 'personaBrief'],
  ['l0Persona', 'sampleUtterances'],
  ['l0Persona', 'autoCompileViaLlm'],
  ['debounce', 'enabled'],
  ['debounce', 'minMs'],
  ['debounce', 'maxMs'],
  ['debounce', 'totalCeilingMs'],
  ['debounce', 'maxMergedChars'],
  ['fastGate', 'privateClosingWindowSec'],
  ['fastGate', 'groupHighIntensityWindowSec'],
  ['fastGate', 'groupHighIntensityThreshold'],
  ['fastGate', 'groupHighIntensityCooldownSec'],
  ['fastGate', 'groupInterjectMinIntervalSec'],
  ['fastGate', 'groupInterjectMaxDaily'],
  ['fastGate', 'groupGlossaryMode'],
  ['fastGate', 'groupFeedbackWindowSec'],
  ['fastGate', 'groupFeedbackIgnoreTurns'],
  ['experiment', 'channelMemoryEnabled'],
  ['experiment', 'minUserSlots'],
  ['experiment', 'minChannelSlots'],
  ['experiment', 'guardrailMode'],
  ['experiment', 'strictPrivacyIsolation'],
  ['experiment', 'reasoningEffort'],
  ['experiment', 'highThinkingMaxTokensFloor'],
  ['experiment', 'evolutionMode'],
  ['experiment', 'scpMode'],
  ['experiment', 'temporalMode'],
  ['experiment', 'transparencyLevel'],
  ['experiment', 'l1Transport'],
  ['experiment', 'cueCleanupMode'],
  ['experiment', 'maxCueChars'],
  ['experiment', 'idleFoldMinutes'],
  ['experiment', 'mmrLambda'],
  ['experiment', 'dynamicRouteWeighting'],
  ['experiment', 'recallTraceEnabled'],
  ['sidecar', 'enabled'],
  ['sidecar', 'budgetMs'],
];

const DECISION_PATHS: ReadonlyArray<readonly string[]> = [
  ['decision', 'enabled'],
  ['decision', 'backend'],
  ['decision', 'httpProtocol'],
  ['decision', 'fallbackToDshOnError'],
  ['decision', 'dshProvider'],
  ['decision', 'dshModel'],
  ['decision', 'provider'],
  ['decision', 'model'],
  ['decision', 'groupReplyThreshold'],
  ['decision', 'debounceCompleteThreshold'],
  ['decision', 'maxTokens'],
  ['decision', 'timeoutMs'],
  ['decision', 'endpointUrl'],
  ['decision', 'apiKeyEnv'],
  ['decision', 'onnxModelPath'],
];

const EMBEDDING_PATHS: ReadonlyArray<readonly string[]> = [
  ['embeddings', 'protocol'],
  ['embeddings', 'baseUrl'],
  ['embeddings', 'model'],
  ['embeddings', 'apiKeyEnv'],
  ['embeddings', 'outputDims'],
  ['embeddings', 'timeoutMs'],
  ['embeddings', 'localDims'],
];

function buildOpsFromDraft(params: {
  page: CompanionSectionPage;
  baseValue: Record<string, any>;
  draft: Record<string, any>;
  decisionApiKeyInput: string;
  embeddingsApiKeyInput: string;
  clearDecisionApiKey: boolean;
  clearEmbeddingsApiKey: boolean;
}): ConfigFormOp[] {
  const ops: ConfigFormOp[] = [];
  const activePaths: Array<readonly string[]> = [];
  if (params.page === 'general' || params.page === 'all') activePaths.push(...GENERAL_PATHS);
  if (params.page === 'decision' || params.page === 'all') activePaths.push(...DECISION_PATHS);
  if (params.page === 'embeddings' || params.page === 'all') activePaths.push(...EMBEDDING_PATHS);
  if (['tools', 'all', 'general'].includes(params.page)) activePaths.push(['toolAccess']);

  for (const path of activePaths) {
    const prevVal = getNested(params.baseValue, path, undefined);
    const nextVal = getNested(params.draft, path, undefined);
    if (JSON.stringify(prevVal) !== JSON.stringify(nextVal) && nextVal !== undefined) {
      ops.push({ op: 'set', path: [...path], value: nextVal });
    }
  }
  for (const mirror of MIRRORED_TO_EXPERIMENT) {
    const scope = mirror.src[0];
    const shouldSync =
      params.page === 'all' ||
      (params.page === 'decision' && scope === 'decision') ||
      (params.page === 'general' && scope === 'sidecar');
    if (!shouldSync) continue;
    const prevVal = getNested(params.baseValue, mirror.src, undefined);
    const nextVal = getNested(params.draft, mirror.src, undefined);
    if (JSON.stringify(prevVal) !== JSON.stringify(nextVal) && nextVal !== undefined) {
      ops.push({
        op: 'set',
        path: [...mirror.dst],
        value: mirror.transform ? mirror.transform(nextVal) : nextVal,
      });
    }
  }
  if (params.page === 'decision' || params.page === 'all') {
    if (params.clearDecisionApiKey) {
      ops.push({ op: 'unset', path: ['decision', 'apiKey'] });
    } else if (params.decisionApiKeyInput.trim().length > 0) {
      ops.push({ op: 'set', path: ['decision', 'apiKey'], value: params.decisionApiKeyInput.trim() });
    }
  }
  if (params.page === 'embeddings' || params.page === 'all') {
    if (params.clearEmbeddingsApiKey) {
      ops.push({ op: 'unset', path: ['embeddings', 'apiKey'] });
    } else if (params.embeddingsApiKeyInput.trim().length > 0) {
      ops.push({ op: 'set', path: ['embeddings', 'apiKey'], value: params.embeddingsApiKeyInput.trim() });
    }
  }
  return ops;
}

function CompanionSettingsPanel(props: CompanionPanelProps) {
  const { ctx, form } = props;
  const pageMode: CompanionSectionPage = props.page ?? 'general';
  const zh = isZhLocale(ctx);

  const [snapshot, setSnapshot] = React.useState<ConfigFormSnapshot>(() => form.getSnapshot());
  const [draft, setDraft] = React.useState<Record<string, any>>(() => cloneJson(form.getSnapshot().value ?? {}));
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [statusMsg, setStatusMsg] = React.useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [decisionApiKeyInput, setDecisionApiKeyInput] = React.useState('');
  const [embeddingsApiKeyInput, setEmbeddingsApiKeyInput] = React.useState('');
  const [clearDecisionApiKey, setClearDecisionApiKey] = React.useState(false);
  const [clearEmbeddingsApiKey, setClearEmbeddingsApiKey] = React.useState(false);
  const [catalogChoices, setCatalogChoices] = React.useState<ModelCatalogChoice[]>([]);
  const [utterancesText, setUtterancesText] = React.useState('');
  const [activeTab, setActiveTab] = React.useState<Exclude<CompanionSectionPage, 'all'>>('general');
  const [showTools, setShowTools] = React.useState(false);

  const activePage: Exclude<CompanionSectionPage, 'all'> =
    pageMode === 'all' ? activeTab : pageMode;

  React.useEffect(() => {
    const syncFromForm = () => {
      const nextSnap = form.getSnapshot();
      // Retain the draft's base revision until saved or discarded. A remote
      // edit must not silently overwrite an administrator's new restrictions.
      if (!dirty || nextSnap.status !== 'ready' || !nextSnap.writable) setSnapshot(nextSnap);
      if (nextSnap.status === 'ready' && !dirty) {
        const cloned = cloneJson(nextSnap.value ?? {});
        setDraft(cloned);
        const samples = getNested(cloned, ['l0Persona', 'sampleUtterances'], []);
        setUtterancesText(Array.isArray(samples) ? samples.join('\n') : '');
      }
    };
    syncFromForm();
    return form.subscribe(syncFromForm);
  }, [form, dirty]);

  React.useEffect(() => {
    let active = true;
    try {
      const remoteSession = ctx?.['remote.session'] ?? ctx?.remote?.session ?? ctx?.get?.('remote.session');
      const fetchCatalog = remoteSession?.modelCatalog;
      if (typeof fetchCatalog === 'function') {
        Promise.resolve(fetchCatalog())
          .then((res) => {
            if (!active) return;
            setCatalogChoices(flattenModelCatalog(res));
          })
          .catch(() => {});
      }
    } catch {
      // Optional remote.session catalog unavailable in minimal test harnesses
    }
    return () => {
      active = false;
    };
  }, [ctx]);

  if (snapshot.status === 'loading') {
    return h('div', { className: 'dcl-settings-root' },
      h('div', { className: 'dcl-card' }, zh ? '正在加载陪伴引擎设置…' : 'Loading companion engine settings…'),
    );
  }

  if (snapshot.status === 'unavailable') {
    return h('div', { className: 'dcl-settings-root' },
      h('div', { className: 'dcl-card' },
        zh
          ? 'dsh-companion-lab 插件当前未启用或未加载，无法读取配置表单。'
          : 'dsh-companion-lab plugin is currently not loaded; settings are unavailable.',
      ),
    );
  }

  const readonly = !snapshot.writable;
  const updatePath = (path: readonly string[], value: unknown) => {
    setDraft((prev) => setNested(prev, path, value));
    setDirty(true);
    setStatusMsg(null);
  };

  const applyCatalogChoice = (targetPrefix: 'llmRoute' | 'decision', encoded: string) => {
    if (!encoded) return;
    const sep = encoded.indexOf('::');
    if (sep <= 0) return;
    const provider = encoded.slice(0, sep);
    const model = encoded.slice(sep + 2);
    if (targetPrefix === 'decision') {
      setDraft((prev) => {
        let next = setNested(setNested(prev, ['decision', 'dshProvider'], provider), ['decision', 'dshModel'], model);
        if ((getNested(prev, ['decision', 'backend'], 'dsh_llm') ?? 'dsh_llm') === 'dsh_llm') {
          next = setNested(setNested(next, ['decision', 'provider'], provider), ['decision', 'model'], model);
        }
        return next;
      });
    } else {
      setDraft((prev) => setNested(setNested(prev, [targetPrefix, 'provider'], provider), [targetPrefix, 'model'], model));
    }
    setDirty(true);
    setStatusMsg(null);
  };

  const handleSave = async () => {
    if (readonly || saving) return;
    const ops = buildOpsFromDraft({
      page: pageMode,
      baseValue: snapshot.value ?? {},
      draft,
      decisionApiKeyInput,
      embeddingsApiKeyInput,
      clearDecisionApiKey,
      clearEmbeddingsApiKey,
    });
    if (ops.length === 0) {
      setDirty(false);
      setStatusMsg({ kind: 'ok', text: zh ? '没有需要保存的变更。' : 'No changes to save.' });
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    try {
      const ok = await form.mutate(ops, snapshot.revision);
      if (ok) {
        setDirty(false);
        setDecisionApiKeyInput('');
        setEmbeddingsApiKeyInput('');
        setClearDecisionApiKey(false);
        setClearEmbeddingsApiKey(false);
        setStatusMsg({
          kind: 'ok',
          text: zh ? '已保存并热重载生效（无需重启 DSH）。' : 'Saved and hot-reloaded without restarting DSH.',
        });
      } else {
        setStatusMsg({
          kind: 'err',
          text: zh ? '后端拒绝了部分字段格式，请检查后重试。' : 'Deployment rejected these values; please review.',
        });
      }
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    const latest = form.getSnapshot();
    setSnapshot(latest);
    const cloned = cloneJson(latest.value ?? {});
    setDraft(cloned);
    const samples = getNested(cloned, ['l0Persona', 'sampleUtterances'], []);
    setUtterancesText(Array.isArray(samples) ? samples.join('\n') : '');
    setDecisionApiKeyInput('');
    setEmbeddingsApiKeyInput('');
    setClearDecisionApiKey(false);
    setClearEmbeddingsApiKey(false);
    setDirty(false);
    setStatusMsg(null);
  };

  const renderTextField = (opts: {
    label: string;
    path: readonly string[];
    hint?: string;
    placeholder?: string;
    full?: boolean;
  }) => {
    const val = String(getNested(draft, opts.path, '') ?? '');
    return h('div', { className: opts.full ? 'dcl-field dcl-field-full' : 'dcl-field' },
      h('label', { className: 'dcl-label' }, opts.label),
      h('input', {
        className: 'dcl-input',
        type: 'text',
        disabled: readonly,
        value: val,
        placeholder: opts.placeholder ?? '',
        onChange: (e: any) => updatePath(opts.path, e.target.value),
      }),
      opts.hint ? h('div', { className: 'dcl-hint' }, opts.hint) : null,
    );
  };

  const renderNumField = (opts: {
    label: string;
    path: readonly string[];
    min?: number;
    max?: number;
    step?: number;
    hint?: string;
  }) => {
    const raw = getNested(draft, opts.path, '');
    return h('div', { className: 'dcl-field' },
      h('label', { className: 'dcl-label' }, opts.label),
      h('input', {
        className: 'dcl-input',
        type: 'number',
        disabled: readonly,
        min: opts.min,
        max: opts.max,
        step: opts.step ?? 1,
        value: raw === undefined || raw === null ? '' : String(raw),
        onChange: (e: any) => {
          const parsed = Number(e.target.value);
          if (Number.isFinite(parsed)) {
            updatePath(opts.path, parsed);
          }
        },
      }),
      opts.hint ? h('div', { className: 'dcl-hint' }, opts.hint) : null,
    );
  };

  const renderSelectField = (opts: {
    label: string;
    path: readonly string[];
    options: ReadonlyArray<{ value: string; label: string }>;
    hint?: string;
  }) => {
    const val = String(getNested(draft, opts.path, opts.options[0]?.value ?? '') ?? '');
    return h('div', { className: 'dcl-field' },
      h('label', { className: 'dcl-label' }, opts.label),
      h('select', {
        className: 'dcl-select',
        disabled: readonly,
        value: val,
        onChange: (e: any) => updatePath(opts.path, e.target.value),
      },
        opts.options.map((opt) => h('option', { key: opt.value, value: opt.value }, opt.label)),
      ),
      opts.hint ? h('div', { className: 'dcl-hint' }, opts.hint) : null,
    );
  };

  const renderToggle = (opts: { label: string; path: readonly string[]; hint?: string }) => {
    const checked = Boolean(getNested(draft, opts.path, false));
    return h('div', { className: 'dcl-field dcl-field-full' },
      h('label', { className: 'dcl-toggle-row' },
        h('div', null,
          h('div', { style: { fontWeight: 500, fontSize: '12px' } }, opts.label),
          opts.hint ? h('div', { className: 'dcl-hint' }, opts.hint) : null,
        ),
        h('input', {
          type: 'checkbox',
          disabled: readonly,
          checked,
          onChange: (e: any) => updatePath(opts.path, Boolean(e.target.checked)),
        }),
      ),
    );
  };

  const renderModelQuickPick = (targetPrefix: 'llmRoute' | 'decision', label: string) => {
    if (catalogChoices.length === 0) return null;
    const curProvider = String(
      (targetPrefix === 'decision'
        ? getNested(draft, ['decision', 'dshProvider'], '') || getNested(draft, ['decision', 'provider'], '')
        : getNested(draft, [targetPrefix, 'provider'], '')) ?? '',
    );
    const curModel = String(
      (targetPrefix === 'decision'
        ? getNested(draft, ['decision', 'dshModel'], '') || getNested(draft, ['decision', 'model'], '')
        : getNested(draft, [targetPrefix, 'model'], '')) ?? '',
    );
    const curEncoded = curProvider && curModel ? `${curProvider}::${curModel}` : '';
    const hasCur = catalogChoices.some((c) => `${c.provider}::${c.model}` === curEncoded);
    return h('div', { className: 'dcl-field dcl-field-full' },
      h('label', { className: 'dcl-label' }, label),
      h('select', {
        className: 'dcl-select',
        disabled: readonly,
        value: hasCur ? curEncoded : '',
        onChange: (e: any) => applyCatalogChoice(targetPrefix, e.target.value),
      },
        h('option', { value: '' }, zh ? '— 从 DSH 已配置模型中快速填充 (可选) —' : '— Quick-pick from DSH model catalog —'),
        catalogChoices.map((c) =>
          h('option', { key: `${c.provider}::${c.model}`, value: `${c.provider}::${c.model}` }, c.label),
        ),
      ),
    );
  };

  const hasChanges = dirty || clearDecisionApiKey || clearEmbeddingsApiKey || decisionApiKeyInput.trim().length > 0 || embeddingsApiKeyInput.trim().length > 0;
  const selectedEmbProtocol = String(getNested(draft, ['embeddings', 'protocol'], 'auto') ?? 'auto');
  const embUrlPlaceholder =
    selectedEmbProtocol === 'ollama'
      ? 'http://127.0.0.1:11434'
      : selectedEmbProtocol === 'gemini'
        ? 'https://generativelanguage.googleapis.com/v1beta'
        : selectedEmbProtocol === 'dashscope'
          ? 'https://dashscope.aliyuncs.com'
          : selectedEmbProtocol === 'cohere'
            ? 'https://api.cohere.com/v2'
            : 'https://api.openai.com/v1';

  const selectedDecisionBackend = String(getNested(draft, ['decision', 'backend'], 'dsh_llm') ?? 'dsh_llm');
  const decisionEndpointPlaceholder =
    selectedDecisionBackend === 'ollama'
      ? 'http://127.0.0.1:11434'
      : selectedDecisionBackend === 'openai_chat'
        ? 'https://api.openai.com/v1'
        : 'https://your-classifier-host/v1/score (Laya / JEV / Rerank)';

  return h('div', { className: 'dcl-settings-root' },
    pageMode === 'all'
      ? h('div', { className: 'dcl-tabs' },
          h('button', {
            type: 'button',
            className: `dcl-tab ${activePage === 'general' ? 'dcl-tab-active' : ''}`,
            onClick: () => setActiveTab('general'),
          }, zh ? '核心与人设' : 'Core & Persona'),
          h('button', {
            type: 'button',
            className: `dcl-tab ${activePage === 'decision' ? 'dcl-tab-active' : ''}`,
            onClick: () => setActiveTab('decision'),
          }, zh ? '决策模型 (独立直连)' : 'Decision Model'),
          h('button', {
            type: 'button',
            className: `dcl-tab ${activePage === 'embeddings' ? 'dcl-tab-active' : ''}`,
            onClick: () => setActiveTab('embeddings'),
          }, zh ? '向量模型 (独立直连)' : 'Embedding Model'),
          h('button', {
            type: 'button',
            className: 'dcl-tab ' + (activePage === 'tools' ? 'dcl-tab-active' : ''),
            onClick: () => setActiveTab('tools'),
          }, zh ? '工具权限' : 'Tool permissions'),
        )
      : null,

    activePage === 'general' ? h(ReviewPanel, { zh, disabled: readonly || saving }) : null,
    activePage === 'general' ? h(ExpressionPanel, { zh, disabled: readonly || saving }) : null,
    pageMode === 'general' ? h('button', {
      className: 'dcl-btn', type: 'button', 'aria-expanded': showTools,
      onClick: () => setShowTools(v => !v),
    }, zh ? (showTools ? '收起工具权限' : '管理工具权限 · 群聊与私聊')
      : (showTools ? 'Hide tool permissions' : 'Manage group and DM tools')) : null,
    activePage === 'tools' || (pageMode === 'general' && showTools)
      ? h(ToolAccessPanel, { zh, value: draft.toolAccess, disabled: readonly || saving,
          onChange: rules => updatePath(['toolAccess'], rules) }) : null,

    activePage === 'general'
      ? h(React.Fragment, null,
          // Banner: Usage Guide & QQ Group Info & WebUI Monitor note
          h('div', { className: 'dcl-banner' },
            h('div', { className: 'dcl-banner-title' },
              zh ? '陪伴引擎用法与 QQ 群回复说明（WebUI 已设为纯监控台）' : 'Companion Guide & QQ Group Behavior (WebUI is Monitoring-Only)',
            ),
            h('div', { className: 'dcl-banner-text' },
              zh
                ? '1) 为什么 QQ 群里不经常主动说话：当前 QQ 官方机器人 (@xmanrui/dsh-im) 仅在群成员 @机器人 时投递事件，非 @ 的群消息不会发给 DSH，且官方限制被动回复次数。只有具备全量群消息权限的适配器才会触发决策模型自动插话。'
                : '1) Why QQ group speech stays quiet without @mentions: Official QQ Bot (@xmanrui/dsh-im) only delivers @bot messages and enforces passive reply caps.',
            ),
            h('div', { className: 'dcl-banner-text' },
              zh
                ? '2) 决策模型与向量模型已拆分为左侧独立配置页，支持直连外部常用协议（不走 DSH 核心管线）并可保留回退至 DSH 的路径；此处修改保存后即时热重载，WebUI (:3789) 仅作只读监控。'
                : '2) Decision Model and Embedding Model now have dedicated settings pages on the left (supporting direct protocols bypassing DSH core pipeline with DSH fallback). Changes hot-reload live; WebUI (:3789) is read-only.',
            ),
            h('div', { className: 'dcl-inline-row', style: { marginTop: '4px' } },
              h('a', {
                className: 'dcl-btn dcl-btn-mini',
                href: 'http://127.0.0.1:3789',
                target: '_blank',
                rel: 'noopener noreferrer',
                style: { textDecoration: 'none' },
              }, zh ? '打开 WebUI 监控台 (127.0.0.1:3789)' : 'Open WebUI Monitor (127.0.0.1:3789)'),
            ),
          ),

          // Main Dialogue Route Card
          h('div', { className: 'dcl-card' },
            h('div', { className: 'dcl-card-head' },
              h('div', { className: 'dcl-card-title' }, zh ? '主对话模型路由 (Main Dialogue Route)' : 'Main Dialogue Route'),
              h('div', { className: 'dcl-card-desc' }, zh ? '留空时跟随当前 DSH 会话默认模型' : 'Leave blank to follow active DSH session model'),
            ),
            h('div', { className: 'dcl-grid' },
              renderModelQuickPick('llmRoute', zh ? '主对话路由快捷选择 (可选)' : 'Main Route Quick-Pick (optional)'),
              renderTextField({ label: zh ? '主对话 Provider 覆盖' : 'Main Provider Override', path: ['llmRoute', 'provider'], placeholder: 'e.g. deepseek / openai' }),
              renderTextField({ label: zh ? '主对话 Model 覆盖' : 'Main Model Override', path: ['llmRoute', 'model'], placeholder: 'e.g. deepseek-chat' }),
            ),
          ),
        )
      : null,

    activePage === 'decision'
      ? h(React.Fragment, null,
          h('div', { className: 'dcl-banner' },
            h('div', { className: 'dcl-banner-title' },
              zh ? '独立决策模型配置（支持直连外部协议，不走 DSH 核心管线）' : 'Standalone Decision Model Config (Direct Protocols + DSH Fallback)',
            ),
            h('div', { className: 'dcl-banner-text' },
              zh
                ? '可独立直连 OpenAI 兼容小模型、Ollama 本地模型或 Laya / JEV / Reranker 专用打分分类器（直接由插件发起轻量 HTTP 请求，不经过 DSH 主管线）。默认回退至 DSH 轻量模型 (dsh_llm) 与 0ms 本地规则兜底。'
                : 'Directly invoke OpenAI-compatible small LLMs, Ollama, or dedicated Laya / JEV / Reranker HTTP classifiers without passing through DSH core pipeline, with optional fallback to DSH ctx.llm and 0ms rule gate.',
            ),
          ),
          h('div', { className: 'dcl-card' },
            h('div', { className: 'dcl-card-head' },
              h('div', { className: 'dcl-card-title' }, zh ? '协议与独立端点 (Direct Endpoint & Protocol)' : 'Protocol & Direct Endpoint'),
              h('div', { className: 'dcl-card-desc' }, zh ? '支持 dsh_llm / OpenAI Chat / Ollama / Laya / JEV / ONNX' : 'Supports dsh_llm, OpenAI Chat, Ollama, Laya, JEV & ONNX'),
            ),
            h('div', { className: 'dcl-grid' },
              renderToggle({
                label: zh ? '启用 Pre-Decision 决策门控' : 'Enable Pre-Decision Gate',
                path: ['decision', 'enabled'],
                hint: zh ? '在群聊未 @ 或连续碎句合并时预先打分过滤，避免误唤醒高思考主模型。' : 'Scores group willingness & burst completeness before waking the main LLM.',
              }),
              renderSelectField({
                label: zh ? '决策后端模式 (decision.backend)' : 'Decision Backend',
                path: ['decision', 'backend'],
                options: [
                  { value: 'dsh_llm', label: zh ? 'dsh_llm (默认：走 DSH 轻量路由并关闭思考)' : 'dsh_llm (Default: DSH route, thinking OFF)' },
                  { value: 'openai_chat', label: zh ? 'openai_chat (独立直连 OpenAI 兼容 /chat/completions)' : 'openai_chat (Direct OpenAI-compatible /chat/completions)' },
                  { value: 'ollama', label: zh ? 'ollama (独立直连本地 Ollama /api/chat)' : 'ollama (Direct Ollama /api/chat)' },
                  { value: 'http_classifier', label: zh ? 'http_classifier (外部专用分类器：Laya / JEV / Rerank)' : 'http_classifier (Laya / JEV / Rerank classifier)' },
                  { value: 'local_onnx', label: zh ? 'local_onnx (Python 边车 ONNX / 线性校准)' : 'local_onnx (Python Sidecar ONNX)' },
                  { value: 'rule_only', label: zh ? 'rule_only (0ms 纯本地规则)' : 'rule_only (0ms rule fallback)' },
                ],
              }),
              renderSelectField({
                label: zh ? 'HTTP 分类器协议适配 (decision.httpProtocol)' : 'Classifier Protocol (http_classifier)',
                path: ['decision', 'httpProtocol'],
                hint: zh ? '仅当后端为 http_classifier 时生效：自适应 Laya / JEV / Cross-Encoder 返回格式。' : 'Used when backend=http_classifier to adapt Laya, JEV, or Reranker payloads.',
                options: [
                  { value: 'auto', label: zh ? 'auto (自动兼容通用 JSON / HF / Laya / JEV)' : 'auto (Generic / HF / Laya / JEV)' },
                  { value: 'laya', label: zh ? 'laya (Laya / Jev System-1 /v1/systemone 协议)' : 'laya (Laya / Jev System-1 /v1/systemone protocol)' },
                  { value: 'jev', label: zh ? 'jev (JEV / Cross-Encoder 相关性打分协议)' : 'jev (JEV / Cross-Encoder scoring protocol)' },
                  { value: 'rerank', label: zh ? 'rerank (BGE / Jina / Cohere Reranker 协议)' : 'rerank (Reranker relevance_score protocol)' },
                ],
              }),
              renderToggle({
                label: zh ? '直连失败时回退到 DSH 管线 (fallbackToDshOnError)' : 'Fallback to DSH Pipeline on Error',
                path: ['decision', 'fallbackToDshOnError'],
                hint: zh ? '开启后，外部直连超时/报错时自动回退给 DSH 轻量模型打分，再退回 0ms 规则。' : 'When enabled, direct backend failures gracefully fall back to DSH ctx.llm before rule_only.',
              }),
              renderTextField({
                label: zh ? '独立直连 Endpoint / Base URL' : 'Direct Endpoint / Base URL',
                path: ['decision', 'endpointUrl'],
                placeholder: decisionEndpointPlaceholder,
                hint: zh ? 'OpenAI 填 https://host/v1；Ollama 填 http://127.0.0.1:11434；Laya 填基础地址（如 https://host/laya，自动补全 /v1/systemone）。' : 'Base URL for OpenAI/Ollama, or Laya base URL (auto-appends /v1/systemone).',
                full: true,
              }),
              renderTextField({
                label: zh ? '决策模型名称 (decision.model)' : 'Decision Model Name',
                path: ['decision', 'model'],
                placeholder: zh ? '例如 qwen2.5-0.5b / multilingual（Laya 留空默认 multilingual）' : 'e.g. qwen2.5-0.5b / multilingual (Laya defaults to multilingual)',
              }),
              h('div', { className: 'dcl-field' },
                h('label', { className: 'dcl-label' },
                  h('span', null, zh ? '独立接口 API Key (只写不回显)' : 'Decision API Key (write-only)'),
                  h('button', {
                    type: 'button',
                    className: 'dcl-btn dcl-btn-mini',
                    disabled: readonly,
                    onClick: () => {
                      setDecisionApiKeyInput('');
                      setClearDecisionApiKey((v) => !v);
                      setDirty(true);
                    },
                  }, clearDecisionApiKey ? (zh ? '已标记清除' : 'Will Clear') : (zh ? '清除已存 Key' : 'Clear Key')),
                ),
                h('input', {
                  className: 'dcl-input',
                  type: 'password',
                  disabled: readonly || clearDecisionApiKey,
                  value: decisionApiKeyInput,
                  placeholder: zh ? '留空则保留现有密钥' : 'Leave blank to keep stored secret',
                  onChange: (e: any) => {
                    setDecisionApiKeyInput(e.target.value);
                    setDirty(true);
                  },
                }),
              ),
              renderTextField({ label: zh ? 'API Key 环境变量名' : 'Decision Key Env Var', path: ['decision', 'apiKeyEnv'], placeholder: 'e.g. DECISION_API_KEY' }),
            ),
          ),
          h('div', { className: 'dcl-card' },
            h('div', { className: 'dcl-card-head' },
              h('div', { className: 'dcl-card-title' }, zh ? 'DSH 回退路由与门控阈值 (DSH Fallback & Thresholds)' : 'DSH Fallback Route & Thresholds'),
              h('div', { className: 'dcl-card-desc' }, zh ? '仅走 DSH 轻量路径或回退 DSH 时使用此处 Provider；阈值对所有模式生效' : 'DSH route fallback & scoring thresholds'),
            ),
            h('div', { className: 'dcl-grid' },
              renderModelQuickPick('decision', zh ? 'DSH 回退路由快捷填充 (不会覆盖上方直连模型的 Model 名称)' : 'DSH Fallback Route Quick-Pick'),
              renderTextField({ label: zh ? 'DSH 回退 Provider' : 'DSH Fallback Provider', path: ['decision', 'dshProvider'], placeholder: zh ? '例如 opencode-go（留空跟随主对话/旧字段）' : 'e.g. opencode-go' }),
              renderTextField({ label: zh ? 'DSH 回退 Model' : 'DSH Fallback Model', path: ['decision', 'dshModel'], placeholder: zh ? '例如 hy4-flash / deepseek-chat' : 'e.g. hy4-flash' }),
              renderNumField({ label: zh ? '群聊插话意愿阈值 (0~1)' : 'Group Reply Threshold (0..1)', path: ['decision', 'groupReplyThreshold'], min: 0, max: 1, step: 0.05, hint: zh ? '越低越容易主动插话' : 'Lower = more frequent interjections' }),
              renderNumField({ label: zh ? '防抖语义完整度阈值 (0~1)' : 'Debounce Completeness Threshold', path: ['decision', 'debounceCompleteThreshold'], min: 0, max: 1, step: 0.05 }),
              renderNumField({ label: zh ? '决策最大 Output Tokens' : 'Decision Max Tokens', path: ['decision', 'maxTokens'], min: 32, max: 128, step: 4 }),
              renderNumField({ label: zh ? '决策超时 (ms)' : 'Decision Timeout (ms)', path: ['decision', 'timeoutMs'], min: 100, max: 15000, step: 100 }),
              renderTextField({ label: zh ? '本地 ONNX 模型路径' : 'Local ONNX Path', path: ['decision', 'onnxModelPath'], placeholder: '/path/to/model.onnx', full: true }),
            ),
          ),
        )
      : null,

    activePage === 'embeddings'
      ? h(React.Fragment, null,
          h('div', { className: 'dcl-banner' },
            h('div', { className: 'dcl-banner-title' },
              zh ? '独立向量嵌入模型配置（多协议直连，不走 DSH 核心管线）' : 'Standalone Embedding Model Config (Multi-Protocol Direct)',
            ),
            h('div', { className: 'dcl-banner-text' },
              zh
                ? '插件按所选协议直接向向量服务端点发起编码请求用于 LivingMemory 混合检索，完全不走 DSH 核心推理管线。未配置或远端异常时自动切换为零依赖本地 CJK/Latin 哈希向量，并通过 modelId 隔离防止空间混用。'
                : 'Directly encodes memories via OpenAI, Ollama, Gemini, DashScope, or Cohere HTTP protocols without routing through DSH core pipeline. Degrades safely to local hash vectors with isolated modelId.',
            ),
          ),
          h('div', { className: 'dcl-card' },
            h('div', { className: 'dcl-card-head' },
              h('div', { className: 'dcl-card-title' }, zh ? '向量协议与独立连接参数 (Embeddings)' : 'Embedding Protocol & Connection'),
              h('div', { className: 'dcl-card-desc' }, zh ? '兼容 OpenAI / Ollama / Gemini / DashScope / Cohere / 本地哈希' : 'OpenAI, Ollama, Gemini, DashScope, Cohere & Local Hash'),
            ),
            h('div', { className: 'dcl-grid' },
              renderSelectField({
                label: zh ? '向量模型协议 (embeddings.protocol)' : 'Embedding Protocol',
                path: ['embeddings', 'protocol'],
                options: [
                  { value: 'auto', label: zh ? 'auto (自动按 URL 识别，无配置时本地哈希)' : 'auto (Infer from URL; local hash when blank)' },
                  { value: 'openai', label: 'openai (/embeddings：OpenAI / SiliconFlow / vLLM / OneAPI / Jina v1)' },
                  { value: 'ollama', label: 'ollama (Ollama /api/embed & /api/embeddings)' },
                  { value: 'gemini', label: 'gemini (Google Gemini :batchEmbedContents)' },
                  { value: 'dashscope', label: zh ? 'dashscope (阿里云百炼原生 Embeddings 接口)' : 'dashscope (Alibaba DashScope native API)' },
                  { value: 'cohere', label: 'cohere (Cohere v2 /embed)' },
                  { value: 'local_hash', label: zh ? 'local_hash (纯本地零依赖 CJK/Latin 哈希向量)' : 'local_hash (Offline deterministic hash)' },
                ],
              }),
              renderTextField({
                label: zh ? '向量模型名称 (embeddings.model)' : 'Embedding Model Name',
                path: ['embeddings', 'model'],
                placeholder: 'text-embedding-3-small / BAAI/bge-m3 / nomic-embed-text',
              }),
              renderTextField({
                label: zh ? 'API Base URL / Endpoint' : 'API Base URL / Endpoint',
                path: ['embeddings', 'baseUrl'],
                placeholder: embUrlPlaceholder,
                hint: zh ? '留空时若未选择特定协议或无模型，则自动回退到本地哈希；Ollama 默认 http://127.0.0.1:11434。' : 'Blank URL falls back to protocol default or local hash.',
                full: true,
              }),
              h('div', { className: 'dcl-field' },
                h('label', { className: 'dcl-label' },
                  h('span', null, zh ? 'Embedding API Key (只写不回显)' : 'Embedding API Key (write-only)'),
                  h('button', {
                    type: 'button',
                    className: 'dcl-btn dcl-btn-mini',
                    disabled: readonly,
                    onClick: () => {
                      setEmbeddingsApiKeyInput('');
                      setClearEmbeddingsApiKey((v) => !v);
                      setDirty(true);
                    },
                  }, clearEmbeddingsApiKey ? (zh ? '已标记清除' : 'Will Clear') : (zh ? '清除已存 Key' : 'Clear Key')),
                ),
                h('input', {
                  className: 'dcl-input',
                  type: 'password',
                  disabled: readonly || clearEmbeddingsApiKey,
                  value: embeddingsApiKeyInput,
                  placeholder: zh ? '留空则保留现有密钥' : 'Leave blank to keep stored secret',
                  onChange: (e: any) => {
                    setEmbeddingsApiKeyInput(e.target.value);
                    setDirty(true);
                  },
                }),
              ),
              renderTextField({ label: zh ? 'API Key 环境变量名' : 'API Key Env Var', path: ['embeddings', 'apiKeyEnv'], placeholder: 'OPENAI_API_KEY' }),
              renderNumField({ label: zh ? '目标输出维度 (0=模型默认)' : 'Output Dims (0 = native)', path: ['embeddings', 'outputDims'], min: 0, max: 8192, step: 64 }),
              renderNumField({ label: zh ? '请求超时 (ms)' : 'Timeout (ms)', path: ['embeddings', 'timeoutMs'], min: 200, max: 30000, step: 200 }),
              renderNumField({ label: zh ? '本地哈希回退维度' : 'Local Fallback Dims', path: ['embeddings', 'localDims'], min: 32, max: 4096, step: 32 }),
            ),
          ),
        )
      : null,

    activePage === 'general'
      ? h(React.Fragment, null,
          // Section 3: L0 Persona
          h('div', { className: 'dcl-card' },
      h('div', { className: 'dcl-card-head' },
        h('div', { className: 'dcl-card-title' }, zh ? '核心人设 L0 (Persona Identity)' : 'L0 Core Persona'),
        h('div', { className: 'dcl-card-desc' }, zh ? '定义稳定角色身份、说话底色与经典语料' : 'Frozen role prefix & style examples'),
      ),
      h('div', { className: 'dcl-grid' },
        renderTextField({ label: zh ? '默认角色 ID (roleId)' : 'Default Role ID', path: ['roleId'], placeholder: 'companion-default' }),
        renderTextField({ label: zh ? '角色显示名称' : 'Role Display Name', path: ['l0Persona', 'roleName'], placeholder: zh ? '例如：普赛珂' : 'e.g. Psyche' }),
        h('div', { className: 'dcl-field dcl-field-full' },
          h('label', { className: 'dcl-label' }, zh ? '人设核心简介 (Persona Brief)' : 'Persona Brief'),
          h('textarea', {
            className: 'dcl-textarea',
            disabled: readonly,
            value: String(getNested(draft, ['l0Persona', 'personaBrief'], '') ?? ''),
            placeholder: zh ? '描述角色性格、关系定位、表达习惯与禁忌…' : 'Core personality, voice, habits…',
            onChange: (e: any) => updatePath(['l0Persona', 'personaBrief'], e.target.value),
          }),
        ),
        h('div', { className: 'dcl-field dcl-field-full' },
          h('label', { className: 'dcl-label' }, zh ? '典型语料例句 (每行一句)' : 'Sample Utterances (one per line)'),
          h('textarea', {
            className: 'dcl-textarea',
            disabled: readonly,
            value: utterancesText,
            placeholder: zh ? '——嗯？你刚说完我才反应过来。\n……行吧，那你先忙。' : 'One utterance per line…',
            onChange: (e: any) => {
              const raw = String(e.target.value ?? '');
              setUtterancesText(raw);
              updatePath(['l0Persona', 'sampleUtterances'], parseUtterancesText(raw));
            },
          }),
        ),
        renderToggle({ label: zh ? '允许 LLM 自动编译扩展 L0' : 'Auto-compile L0 via LLM', path: ['l0Persona', 'autoCompileViaLlm'] }),
      ),
    ),

    // Section 4: Group Rhythm & Debounce
    h('div', { className: 'dcl-card' },
      h('div', { className: 'dcl-card-head' },
        h('div', { className: 'dcl-card-title' }, zh ? '群聊节奏与防抖合并 (FastGate & Debounce)' : 'Group Rhythm & Debounce'),
        h('div', { className: 'dcl-card-desc' }, zh ? '控制连发合并窗口、群聊插话上限与冷场降温' : 'Burst merging & social pacing'),
      ),
      h('div', { className: 'dcl-grid' },
        renderToggle({ label: zh ? '开启输入防抖合并' : 'Enable Input Debounce', path: ['debounce', 'enabled'] }),
        renderNumField({ label: zh ? '防抖最小静默 (ms)' : 'Debounce Min (ms)', path: ['debounce', 'minMs'], min: 0, step: 100 }),
        renderNumField({ label: zh ? '防抖最大静默 (ms)' : 'Debounce Max (ms)', path: ['debounce', 'maxMs'], min: 0, step: 100 }),
        renderNumField({ label: zh ? '防抖总等待上限 (ms)' : 'Debounce Ceiling (ms)', path: ['debounce', 'totalCeilingMs'], min: 0, step: 500 }),
        renderNumField({ label: zh ? '合并最大字符数' : 'Max Merged Chars', path: ['debounce', 'maxMergedChars'], min: 200, step: 200 }),
        renderNumField({ label: zh ? '群聊主动插话最小间隔 (秒)' : 'Group Interject Min Interval (s)', path: ['fastGate', 'groupInterjectMinIntervalSec'], min: 5, step: 5 }),
        renderSelectField({
          label: zh ? '本群用语学习' : 'Group glossary',
          path: ['fastGate', 'groupGlossaryMode'],
          hint: zh ? '每 15 天合并整理。仅在允许插话的群内，话题再次出现时才可问，每轮最多两个词。' : 'Review every 15 days. Ask about at most two recurring terms per eligible group and cycle.',
          options: [
            { value: 'ask', label: zh ? '先归纳，存疑时允许询问' : 'Learn and ask when uncertain' },
            { value: 'observe', label: zh ? '只观察，不询问或使用' : 'Observe only' },
            { value: 'off', label: zh ? '关闭' : 'Off' },
          ],
        }),
        renderNumField({ label: zh ? '群聊每日插话上限' : 'Group Interject Max Daily', path: ['fastGate', 'groupInterjectMaxDaily'], min: 1, step: 1 }),
        renderNumField({ label: zh ? '群高强连聊窗口 (秒)' : 'High Intensity Window (s)', path: ['fastGate', 'groupHighIntensityWindowSec'], min: 10, step: 10 }),
        renderNumField({ label: zh ? '群高强触发次数' : 'High Intensity Threshold', path: ['fastGate', 'groupHighIntensityThreshold'], min: 1, step: 1 }),
        renderNumField({ label: zh ? '群高强触发后冷却 (秒)' : 'High Intensity Cooldown (s)', path: ['fastGate', 'groupHighIntensityCooldownSec'], min: 10, step: 10 }),
        renderNumField({ label: zh ? '冷场反馈窗口 (秒)' : 'Feedback Window (s)', path: ['fastGate', 'groupFeedbackWindowSec'], min: 30, step: 30 }),
        renderNumField({ label: zh ? '连续无视降温轮数' : 'Ignore Cooldown Turns', path: ['fastGate', 'groupFeedbackIgnoreTurns'], min: 1, step: 1 }),
        renderNumField({ label: zh ? '私聊告别静默窗口 (秒)' : 'Private Closing Window (s)', path: ['fastGate', 'privateClosingWindowSec'], min: 0, step: 10 }),
        renderToggle({ label: zh ? '启用共享频道记忆槽位' : 'Enable Shared Channel Memory', path: ['experiment', 'channelMemoryEnabled'] }),
        renderNumField({ label: zh ? '每轮用户记忆最低槽位' : 'Min User Slots', path: ['experiment', 'minUserSlots'], min: 0, max: 10, step: 1 }),
        renderNumField({ label: zh ? '每轮频道记忆最低槽位' : 'Min Channel Slots', path: ['experiment', 'minChannelSlots'], min: 0, max: 10, step: 1 }),
      ),
    ),

    // Section 5: Cognitive Engine, Privacy & Sidecar
    h('div', { className: 'dcl-card' },
      h('div', { className: 'dcl-card-head' },
        h('div', { className: 'dcl-card-title' }, zh ? '认知引擎、护栏与边车 (Cognitive & Sidecar)' : 'Cognitive Engine, Guardrails & Sidecar'),
        h('div', { className: 'dcl-card-desc' }, zh ? '记忆检索、思维链预算、隐私隔离与 Python 边车' : 'RSI, recall, privacy & sidecar'),
      ),
      h('div', { className: 'dcl-grid' },
        renderSelectField({
          label: zh ? '护栏模式 (guardrailMode)' : 'Guardrail Mode',
          path: ['experiment', 'guardrailMode'],
          options: [
            { value: 'suspended_research', label: 'suspended_research (自然拟真实验模式)' },
            { value: 'compliant_guarded', label: 'compliant_guarded (合规防护+骚扰阶梯)' },
          ],
        }),
        renderToggle({ label: zh ? '严格隐私域隔离' : 'Strict Privacy Isolation', path: ['experiment', 'strictPrivacyIsolation'] }),
        renderSelectField({
          label: zh ? '推理深度 (reasoningEffort)' : 'Reasoning Effort',
          path: ['experiment', 'reasoningEffort'],
          options: [
            { value: 'off', label: 'off' },
            { value: 'low', label: 'low' },
            { value: 'medium', label: 'medium' },
            { value: 'high', label: 'high' },
            { value: 'max', label: 'max' },
          ],
        }),
        renderNumField({ label: zh ? '高思考 maxTokens 下限' : 'High Thinking Token Floor', path: ['experiment', 'highThinkingMaxTokensFloor'], min: 1024, step: 512 }),
        renderSelectField({
          label: zh ? '自我演化模式 (evolutionMode)' : 'Evolution Mode',
          path: ['experiment', 'evolutionMode'],
          options: [
            { value: 'off', label: 'off' },
            { value: 'observe', label: 'observe' },
            { value: 'auto', label: 'auto' },
          ],
        }),
        renderSelectField({
          label: 'SCP Mode',
          path: ['experiment', 'scpMode'],
          options: [
            { value: 'off', label: 'off' },
            { value: 'scp_idiographic', label: 'scp_idiographic' },
            { value: 'scp_pooled_ablation', label: 'scp_pooled_ablation' },
          ],
        }),
        renderSelectField({
          label: 'Temporal Mode',
          path: ['experiment', 'temporalMode'],
          options: [
            { value: 'off', label: 'off' },
            { value: 'chronos_only', label: 'chronos_only' },
            { value: 'aion_only', label: 'aion_only' },
            { value: 'chronos_aion_gated', label: 'chronos_aion_gated' },
          ],
        }),
        renderSelectField({
          label: zh ? '记忆透明度' : 'Transparency Level',
          path: ['experiment', 'transparencyLevel'],
          options: [
            { value: 'opaque', label: 'opaque' },
            { value: 'reactive_honest', label: 'reactive_honest' },
            { value: 'proactive_transparent', label: 'proactive_transparent' },
          ],
        }),
        renderSelectField({
          label: 'L1 Transport',
          path: ['experiment', 'l1Transport'],
          options: [
            { value: 'user-state-shift', label: 'user-state-shift' },
            { value: 'system-in-history-if-supported', label: 'system-in-history-if-supported' },
          ],
        }),
        renderSelectField({
          label: 'Cue Cleanup',
          path: ['experiment', 'cueCleanupMode'],
          options: [
            { value: 'cold-boundary', label: 'cold-boundary' },
            { value: 'every-turn-replace', label: 'every-turn-replace' },
          ],
        }),
        renderNumField({ label: zh ? 'L1 提示字符上限 (maxCueChars)' : 'Max Cue Chars', path: ['experiment', 'maxCueChars'], min: 120, max: 2000, step: 20 }),
        renderNumField({ label: zh ? '闲置折叠分钟数 (idleFoldMinutes)' : 'Idle Fold Minutes', path: ['experiment', 'idleFoldMinutes'], min: 1, max: 240, step: 1 }),
        renderNumField({ label: 'MMR Lambda (0.1~1.0)', path: ['experiment', 'mmrLambda'], min: 0.1, max: 1, step: 0.05 }),
        renderToggle({ label: zh ? '启用动态记忆路由权重' : 'Dynamic Route Weighting', path: ['experiment', 'dynamicRouteWeighting'] }),
        renderToggle({ label: zh ? '记录召回轨迹 (Recall Trace)' : 'Recall Trace Enabled', path: ['experiment', 'recallTraceEnabled'] }),
        renderToggle({ label: zh ? '启用 Python 认知边车' : 'Enable Python Sidecar', path: ['sidecar', 'enabled'] }),
        renderNumField({ label: zh ? '边车单轮预算 (ms)' : 'Sidecar Budget (ms)', path: ['sidecar', 'budgetMs'], min: 50, max: 5000, step: 25 }),
      ),
    ),
        )
      : null,

    // Sticky Footer
    h('div', { className: 'dcl-footer' },
      h('div', null,
        statusMsg
          ? h('span', { className: statusMsg.kind === 'ok' ? 'dcl-status-ok' : 'dcl-status-err' }, statusMsg.text)
          : h('span', { className: 'dcl-status-muted' },
              readonly
                ? (zh ? '当前部署为只读配置模式。' : 'Read-only deployment settings.')
                : hasChanges
                  ? (zh ? '有未保存更改，点击右侧保存后热重载。' : 'Unsaved changes pending.')
                  : (zh ? `已与 DSH 实时同步 (rev ${snapshot.revision ?? '-'})` : `Synced with DSH (rev ${snapshot.revision ?? '-'})`),
            ),
      ),
      h('div', { className: 'dcl-inline-row' },
        h('button', {
          type: 'button',
          className: 'dcl-btn',
          disabled: !hasChanges || saving || readonly,
          onClick: handleDiscard,
        }, zh ? '放弃更改' : 'Discard'),
        h('button', {
          type: 'button',
          className: 'dcl-btn dcl-btn-primary',
          disabled: !hasChanges || saving || readonly,
          onClick: handleSave,
        }, saving ? (zh ? '保存中…' : 'Saving…') : (zh ? '保存设置' : 'Save')),
      ),
    ),
  );
}

class CompanionSettingsErrorBoundary extends React.Component<
  { zh: boolean; children?: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { zh: boolean; children?: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  render() {
    if (this.state.error) {
      return h('div', { className: 'dcl-settings-root' },
        h('div', { className: 'dcl-card' },
          h('div', { className: 'dcl-card-title' },
            this.props.zh ? '陪伴引擎设置面板渲染异常' : 'Companion Engine Settings Render Error',
          ),
          h('div', { className: 'dcl-status-err' }, this.state.error.message),
        ),
      );
    }
    return this.props.children ?? null;
  }
}

export function apply(ctx: any) {
  ctx.effect?.(() => installStyles(), 'dsh-companion-lab: styles');

  const form: ConfigFormScope = ctx.configForms.get(NAMESPACE);
  const labelGeneral = () => (isZhLocale(ctx) ? '陪伴引擎' : 'Companion Engine');
  const labelDecision = () => (isZhLocale(ctx) ? '决策模型' : 'Decision Model');
  const labelEmbeddings = () => (isZhLocale(ctx) ? '向量模型' : 'Embedding Model');
  const labelTools = () => (isZhLocale(ctx) ? '陪伴工具权限' : 'Companion tools');

  const renderPage = (page: CompanionSectionPage) => (slotProps: any) =>
    h(CompanionSettingsErrorBoundary, { zh: isZhLocale(ctx) },
      h(CompanionSettingsPanel, {
        ctx,
        form,
        view: slotProps?.view,
        page,
      }),
    );

  const renderPluginItem = (slotProps: any) => {
    if (slotProps?.view === 'summary') {
      return isZhLocale(ctx)
        ? '陪伴引擎核心配置：L0 人设、群聊门控、认知演化，以及独立的决策模型与多协议向量嵌入模型。'
        : 'Companion Engine settings: L0 persona, group gates, cognitive engine, and standalone Decision & Embedding model pages.';
    }
    return h(CompanionSettingsErrorBoundary, { zh: isZhLocale(ctx) },
      h(CompanionSettingsPanel, { ctx, form, page: 'all' }),
    );
  };

  ctx.effect?.(() => {
    const stops = [
      ctx.slots.inject('settings.section', () =>
        ctx.slots.register(
          { name: 'settings.section', id: NAMESPACE, order: 22, label: labelGeneral },
          renderPage('general'),
        ),
      ),
      ctx.slots.inject('settings.section', () =>
        ctx.slots.register(
          { name: 'settings.section', id: DECISION_SECTION_ID, order: 23, label: labelDecision },
          renderPage('decision'),
        ),
      ),
      ctx.slots.inject('settings.section', () =>
        ctx.slots.register(
          { name: 'settings.section', id: EMBEDDINGS_SECTION_ID, order: 24, label: labelEmbeddings },
          renderPage('embeddings'),
        ),
      ),
      ctx.slots.inject('settings.section', () =>
        ctx.slots.register(
          { name: 'settings.section', id: NAMESPACE + '-tools', order: 25, label: labelTools },
          renderPage('tools'),
        ),
      ),
    ];
    return () => {
      for (const stop of stops) {
        if (typeof stop === 'function') stop();
      }
    };
  }, 'dsh-companion-lab: settings.section');

  ctx.effect?.(
    () =>
      ctx.configForms.whileServed([NAMESPACE], () =>
        ctx.slots.inject('plugins.item', () =>
          ctx.slots.register(
            {
              name: 'plugins.item',
              id: NAMESPACE,
              order: 30,
              label: labelGeneral,
            },
            renderPluginItem,
          ),
        ),
      ),
    'dsh-companion-lab: plugins.item',
  );
}
