import * as React from 'react';

const h = React.createElement;

export const name = 'companion-lab-settings';
export const inject = ['slots', 'locale', 'remote', 'remote.session', 'configForms'];

const NAMESPACE = 'dsh-companion-lab';
const STYLE_ELEMENT_ID = 'dsh-companion-lab-settings-styles';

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
}

const MIRRORED_TO_EXPERIMENT: ReadonlyArray<{
  readonly src: readonly string[];
  readonly dst: readonly string[];
  readonly transform?: (v: unknown) => unknown;
}> = [
  { src: ['decision', 'backend'], dst: ['experiment', 'decisionBackend'] },
  { src: ['decision', 'groupReplyThreshold'], dst: ['experiment', 'decisionGroupThreshold'] },
  { src: ['decision', 'debounceCompleteThreshold'], dst: ['experiment', 'decisionDebounceThreshold'] },
  { src: ['decision', 'maxTokens'], dst: ['experiment', 'decisionMaxTokens'] },
  { src: ['decision', 'endpointUrl'], dst: ['experiment', 'decisionEndpointUrl'] },
  { src: ['sidecar', 'budgetMs'], dst: ['experiment', 'sidecarBudgetMs'] },
];

const STANDARD_PATHS: ReadonlyArray<readonly string[]> = [
  ['roleId'],
  ['llmRoute', 'provider'],
  ['llmRoute', 'model'],
  ['decision', 'enabled'],
  ['decision', 'backend'],
  ['decision', 'provider'],
  ['decision', 'model'],
  ['decision', 'groupReplyThreshold'],
  ['decision', 'debounceCompleteThreshold'],
  ['decision', 'maxTokens'],
  ['decision', 'timeoutMs'],
  ['decision', 'endpointUrl'],
  ['decision', 'apiKeyEnv'],
  ['decision', 'onnxModelPath'],
  ['embeddings', 'baseUrl'],
  ['embeddings', 'model'],
  ['embeddings', 'apiKeyEnv'],
  ['embeddings', 'localDims'],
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

function buildOpsFromDraft(params: {
  baseValue: Record<string, any>;
  draft: Record<string, any>;
  decisionApiKeyInput: string;
  embeddingsApiKeyInput: string;
  clearDecisionApiKey: boolean;
  clearEmbeddingsApiKey: boolean;
}): ConfigFormOp[] {
  const ops: ConfigFormOp[] = [];
  for (const path of STANDARD_PATHS) {
    const prevVal = getNested(params.baseValue, path, undefined);
    const nextVal = getNested(params.draft, path, undefined);
    if (JSON.stringify(prevVal) !== JSON.stringify(nextVal) && nextVal !== undefined) {
      ops.push({ op: 'set', path: [...path], value: nextVal });
    }
  }
  for (const mirror of MIRRORED_TO_EXPERIMENT) {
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
  if (params.clearDecisionApiKey) {
    ops.push({ op: 'unset', path: ['decision', 'apiKey'] });
  } else if (params.decisionApiKeyInput.trim().length > 0) {
    ops.push({ op: 'set', path: ['decision', 'apiKey'], value: params.decisionApiKeyInput.trim() });
  }
  if (params.clearEmbeddingsApiKey) {
    ops.push({ op: 'unset', path: ['embeddings', 'apiKey'] });
  } else if (params.embeddingsApiKeyInput.trim().length > 0) {
    ops.push({ op: 'set', path: ['embeddings', 'apiKey'], value: params.embeddingsApiKeyInput.trim() });
  }
  return ops;
}

function CompanionSettingsPanel(props: CompanionPanelProps) {
  const { ctx, form } = props;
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

  React.useEffect(() => {
    const syncFromForm = () => {
      const nextSnap = form.getSnapshot();
      setSnapshot(nextSnap);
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
    setDraft((prev) => setNested(setNested(prev, [targetPrefix, 'provider'], provider), [targetPrefix, 'model'], model));
    setDirty(true);
    setStatusMsg(null);
  };

  const handleSave = async () => {
    if (readonly || saving) return;
    const ops = buildOpsFromDraft({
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
    const cloned = cloneJson(snapshot.value ?? {});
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
    const curProvider = String(getNested(draft, [targetPrefix, 'provider'], '') ?? '');
    const curModel = String(getNested(draft, [targetPrefix, 'model'], '') ?? '');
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

  return h('div', { className: 'dcl-settings-root' },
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
          ? '2) 所有模型与参数都在此保存后即时热重载；WebUI (:3789) 仅作只读监控（查看记忆谱系、上下文预算、社交场域与诊断日志）。'
          : '2) Changes saved here hot-reload live without restarting DSH. The WebUI (:3789) is strictly read-only telemetry.',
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

    // Section 1: Main Model & Decision Model
    h('div', { className: 'dcl-card' },
      h('div', { className: 'dcl-card-head' },
        h('div', { className: 'dcl-card-title' }, zh ? '主对话与决策模型 (Main & Decision)' : 'Main & Decision Models'),
        h('div', { className: 'dcl-card-desc' }, zh ? '配置主动意愿打分小模型与主对话路由' : 'Decision scorer & main route overrides'),
      ),
      h('div', { className: 'dcl-grid' },
        renderModelQuickPick('llmRoute', zh ? '主对话路由快捷选择 (留空则跟随当前会话/默认模型)' : 'Main Route Quick-Pick (blank = follow session)'),
        renderTextField({ label: zh ? '主对话 Provider 覆盖' : 'Main Provider Override', path: ['llmRoute', 'provider'], placeholder: 'e.g. deepseek / openai' }),
        renderTextField({ label: zh ? '主对话 Model 覆盖' : 'Main Model Override', path: ['llmRoute', 'model'], placeholder: 'e.g. deepseek-chat' }),

        renderToggle({
          label: zh ? '启用 Pre-Decision 决策门控' : 'Enable Pre-Decision Gate',
          path: ['decision', 'enabled'],
          hint: zh ? '在群聊未 @ 或连续碎句合并时使用决策模型打分，节省主模型开销。' : 'Scores group willingness & burst completeness before invoking main LLM.',
        }),
        renderSelectField({
          label: zh ? '决策后端 (decision.backend)' : 'Decision Backend',
          path: ['decision', 'backend'],
          options: [
            { value: 'dsh_llm', label: 'dsh_llm (DSH 轻量决策模型)' },
            { value: 'http_classifier', label: 'http_classifier (外部打分 API)' },
            { value: 'local_onnx', label: 'local_onnx (Python 边车 ONNX)' },
            { value: 'rule_only', label: 'rule_only (0ms 纯规则)' },
          ],
        }),
        renderModelQuickPick('decision', zh ? '专用决策模型快捷选择 (推荐 Flash / 0.5B-4B / Mini 模型)' : 'Decision Model Quick-Pick (fast/mini model recommended)'),
        renderTextField({ label: zh ? '决策模型 Provider' : 'Decision Provider', path: ['decision', 'provider'], placeholder: zh ? '留空跟随主路由/多角色路由' : 'blank = fallback route' }),
        renderTextField({ label: zh ? '决策模型 Model' : 'Decision Model', path: ['decision', 'model'], placeholder: zh ? '例如 deepseek-chat / gpt-4o-mini' : 'e.g. gpt-4o-mini' }),
        renderNumField({ label: zh ? '群聊插话意愿阈值 (0~1)' : 'Group Reply Threshold (0..1)', path: ['decision', 'groupReplyThreshold'], min: 0, max: 1, step: 0.05, hint: zh ? '越低越容易主动插话' : 'Lower = more frequent interjections' }),
        renderNumField({ label: zh ? '防抖语义完整度阈值 (0~1)' : 'Debounce Completeness Threshold', path: ['decision', 'debounceCompleteThreshold'], min: 0, max: 1, step: 0.05 }),
        renderNumField({ label: zh ? '决策最大 Output Tokens' : 'Decision Max Tokens', path: ['decision', 'maxTokens'], min: 32, max: 128, step: 4 }),
        renderNumField({ label: zh ? '决策超时 (ms)' : 'Decision Timeout (ms)', path: ['decision', 'timeoutMs'], min: 100, max: 15000, step: 100 }),
        renderTextField({ label: zh ? 'HTTP 分类器 Endpoint URL' : 'HTTP Classifier URL', path: ['decision', 'endpointUrl'], placeholder: 'https://...', full: true }),
        h('div', { className: 'dcl-field' },
          h('label', { className: 'dcl-label' },
            h('span', null, zh ? 'HTTP 分类器 API Key (只写不回显)' : 'Decision API Key (write-only)'),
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
        renderTextField({ label: zh ? 'HTTP 分类器 Key 环境变量' : 'Decision Key Env Var', path: ['decision', 'apiKeyEnv'], placeholder: 'e.g. DECISION_API_KEY' }),
        renderTextField({ label: zh ? '本地 ONNX 模型路径' : 'Local ONNX Path', path: ['decision', 'onnxModelPath'], placeholder: '/path/to/model.onnx', full: true }),
      ),
    ),

    // Section 2: Embeddings
    h('div', { className: 'dcl-card' },
      h('div', { className: 'dcl-card-head' },
        h('div', { className: 'dcl-card-title' }, zh ? '向量嵌入模型 (Embeddings)' : 'Embedding Model'),
        h('div', { className: 'dcl-card-desc' }, zh ? '配置长期记忆混合检索的语义向量模型' : 'Dense vector retrieval for LivingMemory'),
      ),
      h('div', { className: 'dcl-grid' },
        renderTextField({ label: zh ? 'Embedding API Base URL' : 'Embedding Base URL', path: ['embeddings', 'baseUrl'], placeholder: 'https://api.openai.com/v1', hint: zh ? '留空时自动降级为零依赖本地 CJK/Latin 哈希向量。' : 'Blank = zero-dep local hash embedder.', full: true }),
        renderTextField({ label: zh ? 'Embedding 模型名称' : 'Embedding Model', path: ['embeddings', 'model'], placeholder: 'text-embedding-3-small / BAAI/bge-m3' }),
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
        renderNumField({ label: zh ? '本地哈希回退维度' : 'Local Fallback Dims', path: ['embeddings', 'localDims'], min: 32, max: 4096, step: 32 }),
      ),
    ),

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
  const labelFn = () => (isZhLocale(ctx) ? '陪伴引擎' : 'Companion Engine');

  const renderSection = (slotProps: any) =>
    h(CompanionSettingsErrorBoundary, { zh: isZhLocale(ctx) },
      h(CompanionSettingsPanel, {
        ctx,
        form,
        view: slotProps?.view,
      }),
    );

  const renderPluginItem = (slotProps: any) => {
    if (slotProps?.view === 'summary') {
      return isZhLocale(ctx)
        ? '陪伴引擎核心配置：主模型 / 决策模型、向量嵌入、L0 人设、群聊门控与认知演化参数。'
        : 'Companion Engine settings: main/decision models, embeddings, L0 persona, group gates, and cognitive parameters.';
    }
    return h(CompanionSettingsErrorBoundary, { zh: isZhLocale(ctx) },
      h(CompanionSettingsPanel, { ctx, form }),
    );
  };

  ctx.effect?.(() => {
    const stopSettings = ctx.slots.inject('settings.section', () =>
      ctx.slots.register(
        {
          name: 'settings.section',
          id: NAMESPACE,
          order: 22,
          label: labelFn,
        },
        renderSection,
      ),
    );
    return () => {
      if (typeof stopSettings === 'function') stopSettings();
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
              label: labelFn,
            },
            renderPluginItem,
          ),
        ),
      ),
    'dsh-companion-lab: plugins.item',
  );
}
