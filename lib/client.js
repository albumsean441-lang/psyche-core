window.__ModuleLoader__.load({
  id: "dsh-companion-lab",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// packages/dsh-client/src/index.ts
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject,
  name: () => name
});
module.exports = __toCommonJS(index_exports);
var React = __toESM(require("react"), 1);
var h = React.createElement;
var name = "companion-lab-settings";
var inject = ["slots", "locale", "remote", "remote.session", "configForms"];
var NAMESPACE = "dsh-companion-lab";
var DECISION_SECTION_ID = "dsh-companion-lab-decision";
var EMBEDDINGS_SECTION_ID = "dsh-companion-lab-embeddings";
var STYLE_ELEMENT_ID = "dsh-companion-lab-settings-styles";
function isZhLocale(ctx) {
  try {
    const loc = ctx?.get?.("locale") ?? ctx?.locale;
    const current = loc?.getLocale?.()?.active ?? loc?.getSnapshot?.()?.active ?? (typeof loc?.current === "function" ? loc.current() : typeof loc?.language === "string" ? loc.language : typeof navigator !== "undefined" ? navigator.language : "zh-CN");
    return String(current || "zh").toLowerCase().startsWith("zh");
  } catch {
    return true;
  }
}
function getNested(obj, path, fallback = "") {
  let cur = obj;
  for (const key of path) {
    if (cur == null || typeof cur !== "object") return fallback;
    cur = cur[key];
  }
  return cur === void 0 ? fallback : cur;
}
function cloneJson(val) {
  return JSON.parse(JSON.stringify(val ?? {}));
}
function setNested(obj, path, value) {
  const next = { ...obj };
  let cursor = next;
  for (let i = 0; i < path.length - 1; i += 1) {
    const k = path[i];
    const prev = cursor[k];
    cursor[k] = prev && typeof prev === "object" && !Array.isArray(prev) ? { ...prev } : {};
    cursor = cursor[k];
  }
  cursor[path[path.length - 1]] = value;
  return next;
}
function parseUtterancesText(raw) {
  return raw.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
}
function flattenModelCatalog(rawResult) {
  const groups = rawResult?.ok ? rawResult.value?.groups : rawResult?.groups;
  if (!Array.isArray(groups)) return [];
  const out = [];
  for (const group of groups) {
    const providerId = String(group?.id ?? group?.provider ?? "").trim();
    const providerLabel = String(group?.label ?? group?.name ?? providerId).trim();
    const models = Array.isArray(group?.models) ? group.models : [];
    for (const m of models) {
      const modelId = String(typeof m === "string" ? m : m?.id ?? m?.model ?? "").trim();
      if (!providerId || !modelId) continue;
      const modelLabel = String(typeof m === "string" ? m : m?.name ?? m?.label ?? modelId).trim();
      out.push({
        provider: providerId,
        model: modelId,
        label: `${providerLabel} / ${modelLabel}`
      });
    }
  }
  return out;
}
function installStyles() {
  if (typeof document === "undefined") return () => {
  };
  let el = document.getElementById(STYLE_ELEMENT_ID);
  if (!el) {
    el = document.createElement("style");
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
var MIRRORED_TO_EXPERIMENT = [
  { src: ["decision", "backend"], dst: ["experiment", "decisionBackend"] },
  { src: ["decision", "httpProtocol"], dst: ["experiment", "decisionHttpProtocol"] },
  { src: ["decision", "fallbackToDshOnError"], dst: ["experiment", "decisionFallbackToDsh"] },
  { src: ["decision", "groupReplyThreshold"], dst: ["experiment", "decisionGroupThreshold"] },
  { src: ["decision", "debounceCompleteThreshold"], dst: ["experiment", "decisionDebounceThreshold"] },
  { src: ["decision", "maxTokens"], dst: ["experiment", "decisionMaxTokens"] },
  { src: ["decision", "endpointUrl"], dst: ["experiment", "decisionEndpointUrl"] },
  { src: ["sidecar", "budgetMs"], dst: ["experiment", "sidecarBudgetMs"] }
];
var GENERAL_PATHS = [
  ["roleId"],
  ["llmRoute", "provider"],
  ["llmRoute", "model"],
  ["l0Persona", "roleName"],
  ["l0Persona", "personaBrief"],
  ["l0Persona", "sampleUtterances"],
  ["l0Persona", "autoCompileViaLlm"],
  ["debounce", "enabled"],
  ["debounce", "minMs"],
  ["debounce", "maxMs"],
  ["debounce", "totalCeilingMs"],
  ["debounce", "maxMergedChars"],
  ["fastGate", "privateClosingWindowSec"],
  ["fastGate", "groupHighIntensityWindowSec"],
  ["fastGate", "groupHighIntensityThreshold"],
  ["fastGate", "groupHighIntensityCooldownSec"],
  ["fastGate", "groupInterjectMinIntervalSec"],
  ["fastGate", "groupInterjectMaxDaily"],
  ["fastGate", "groupGlossaryMode"],
  ["fastGate", "groupFeedbackWindowSec"],
  ["fastGate", "groupFeedbackIgnoreTurns"],
  ["experiment", "channelMemoryEnabled"],
  ["experiment", "minUserSlots"],
  ["experiment", "minChannelSlots"],
  ["experiment", "guardrailMode"],
  ["experiment", "strictPrivacyIsolation"],
  ["experiment", "reasoningEffort"],
  ["experiment", "highThinkingMaxTokensFloor"],
  ["experiment", "evolutionMode"],
  ["experiment", "scpMode"],
  ["experiment", "temporalMode"],
  ["experiment", "transparencyLevel"],
  ["experiment", "l1Transport"],
  ["experiment", "cueCleanupMode"],
  ["experiment", "maxCueChars"],
  ["experiment", "idleFoldMinutes"],
  ["experiment", "mmrLambda"],
  ["experiment", "dynamicRouteWeighting"],
  ["experiment", "recallTraceEnabled"],
  ["sidecar", "enabled"],
  ["sidecar", "budgetMs"]
];
var DECISION_PATHS = [
  ["decision", "enabled"],
  ["decision", "backend"],
  ["decision", "httpProtocol"],
  ["decision", "fallbackToDshOnError"],
  ["decision", "dshProvider"],
  ["decision", "dshModel"],
  ["decision", "provider"],
  ["decision", "model"],
  ["decision", "groupReplyThreshold"],
  ["decision", "debounceCompleteThreshold"],
  ["decision", "maxTokens"],
  ["decision", "timeoutMs"],
  ["decision", "endpointUrl"],
  ["decision", "apiKeyEnv"],
  ["decision", "onnxModelPath"]
];
var EMBEDDING_PATHS = [
  ["embeddings", "protocol"],
  ["embeddings", "baseUrl"],
  ["embeddings", "model"],
  ["embeddings", "apiKeyEnv"],
  ["embeddings", "outputDims"],
  ["embeddings", "timeoutMs"],
  ["embeddings", "localDims"]
];
function buildOpsFromDraft(params) {
  const ops = [];
  const activePaths = [];
  if (params.page === "general" || params.page === "all") activePaths.push(...GENERAL_PATHS);
  if (params.page === "decision" || params.page === "all") activePaths.push(...DECISION_PATHS);
  if (params.page === "embeddings" || params.page === "all") activePaths.push(...EMBEDDING_PATHS);
  for (const path of activePaths) {
    const prevVal = getNested(params.baseValue, path, void 0);
    const nextVal = getNested(params.draft, path, void 0);
    if (JSON.stringify(prevVal) !== JSON.stringify(nextVal) && nextVal !== void 0) {
      ops.push({ op: "set", path: [...path], value: nextVal });
    }
  }
  for (const mirror of MIRRORED_TO_EXPERIMENT) {
    const scope = mirror.src[0];
    const shouldSync = params.page === "all" || params.page === "decision" && scope === "decision" || params.page === "general" && scope === "sidecar";
    if (!shouldSync) continue;
    const prevVal = getNested(params.baseValue, mirror.src, void 0);
    const nextVal = getNested(params.draft, mirror.src, void 0);
    if (JSON.stringify(prevVal) !== JSON.stringify(nextVal) && nextVal !== void 0) {
      ops.push({
        op: "set",
        path: [...mirror.dst],
        value: mirror.transform ? mirror.transform(nextVal) : nextVal
      });
    }
  }
  if (params.page === "decision" || params.page === "all") {
    if (params.clearDecisionApiKey) {
      ops.push({ op: "unset", path: ["decision", "apiKey"] });
    } else if (params.decisionApiKeyInput.trim().length > 0) {
      ops.push({ op: "set", path: ["decision", "apiKey"], value: params.decisionApiKeyInput.trim() });
    }
  }
  if (params.page === "embeddings" || params.page === "all") {
    if (params.clearEmbeddingsApiKey) {
      ops.push({ op: "unset", path: ["embeddings", "apiKey"] });
    } else if (params.embeddingsApiKeyInput.trim().length > 0) {
      ops.push({ op: "set", path: ["embeddings", "apiKey"], value: params.embeddingsApiKeyInput.trim() });
    }
  }
  return ops;
}
function CompanionSettingsPanel(props) {
  const { ctx, form } = props;
  const pageMode = props.page ?? "general";
  const zh = isZhLocale(ctx);
  const [snapshot, setSnapshot] = React.useState(() => form.getSnapshot());
  const [draft, setDraft] = React.useState(() => cloneJson(form.getSnapshot().value ?? {}));
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [statusMsg, setStatusMsg] = React.useState(null);
  const [decisionApiKeyInput, setDecisionApiKeyInput] = React.useState("");
  const [embeddingsApiKeyInput, setEmbeddingsApiKeyInput] = React.useState("");
  const [clearDecisionApiKey, setClearDecisionApiKey] = React.useState(false);
  const [clearEmbeddingsApiKey, setClearEmbeddingsApiKey] = React.useState(false);
  const [catalogChoices, setCatalogChoices] = React.useState([]);
  const [utterancesText, setUtterancesText] = React.useState("");
  const [activeTab, setActiveTab] = React.useState("general");
  const activePage = pageMode === "all" ? activeTab : pageMode;
  React.useEffect(() => {
    const syncFromForm = () => {
      const nextSnap = form.getSnapshot();
      setSnapshot(nextSnap);
      if (nextSnap.status === "ready" && !dirty) {
        const cloned = cloneJson(nextSnap.value ?? {});
        setDraft(cloned);
        const samples = getNested(cloned, ["l0Persona", "sampleUtterances"], []);
        setUtterancesText(Array.isArray(samples) ? samples.join("\n") : "");
      }
    };
    syncFromForm();
    return form.subscribe(syncFromForm);
  }, [form, dirty]);
  React.useEffect(() => {
    let active = true;
    try {
      const remoteSession = ctx?.["remote.session"] ?? ctx?.remote?.session ?? ctx?.get?.("remote.session");
      const fetchCatalog = remoteSession?.modelCatalog;
      if (typeof fetchCatalog === "function") {
        Promise.resolve(fetchCatalog()).then((res) => {
          if (!active) return;
          setCatalogChoices(flattenModelCatalog(res));
        }).catch(() => {
        });
      }
    } catch {
    }
    return () => {
      active = false;
    };
  }, [ctx]);
  if (snapshot.status === "loading") {
    return h(
      "div",
      { className: "dcl-settings-root" },
      h("div", { className: "dcl-card" }, zh ? "\u6B63\u5728\u52A0\u8F7D\u966A\u4F34\u5F15\u64CE\u8BBE\u7F6E\u2026" : "Loading companion engine settings\u2026")
    );
  }
  if (snapshot.status === "unavailable") {
    return h(
      "div",
      { className: "dcl-settings-root" },
      h(
        "div",
        { className: "dcl-card" },
        zh ? "dsh-companion-lab \u63D2\u4EF6\u5F53\u524D\u672A\u542F\u7528\u6216\u672A\u52A0\u8F7D\uFF0C\u65E0\u6CD5\u8BFB\u53D6\u914D\u7F6E\u8868\u5355\u3002" : "dsh-companion-lab plugin is currently not loaded; settings are unavailable."
      )
    );
  }
  const readonly = !snapshot.writable;
  const updatePath = (path, value) => {
    setDraft((prev) => setNested(prev, path, value));
    setDirty(true);
    setStatusMsg(null);
  };
  const applyCatalogChoice = (targetPrefix, encoded) => {
    if (!encoded) return;
    const sep = encoded.indexOf("::");
    if (sep <= 0) return;
    const provider = encoded.slice(0, sep);
    const model = encoded.slice(sep + 2);
    if (targetPrefix === "decision") {
      setDraft((prev) => {
        let next = setNested(setNested(prev, ["decision", "dshProvider"], provider), ["decision", "dshModel"], model);
        if ((getNested(prev, ["decision", "backend"], "dsh_llm") ?? "dsh_llm") === "dsh_llm") {
          next = setNested(setNested(next, ["decision", "provider"], provider), ["decision", "model"], model);
        }
        return next;
      });
    } else {
      setDraft((prev) => setNested(setNested(prev, [targetPrefix, "provider"], provider), [targetPrefix, "model"], model));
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
      clearEmbeddingsApiKey
    });
    if (ops.length === 0) {
      setDirty(false);
      setStatusMsg({ kind: "ok", text: zh ? "\u6CA1\u6709\u9700\u8981\u4FDD\u5B58\u7684\u53D8\u66F4\u3002" : "No changes to save." });
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    try {
      const ok = await form.mutate(ops, snapshot.revision);
      if (ok) {
        setDirty(false);
        setDecisionApiKeyInput("");
        setEmbeddingsApiKeyInput("");
        setClearDecisionApiKey(false);
        setClearEmbeddingsApiKey(false);
        setStatusMsg({
          kind: "ok",
          text: zh ? "\u5DF2\u4FDD\u5B58\u5E76\u70ED\u91CD\u8F7D\u751F\u6548\uFF08\u65E0\u9700\u91CD\u542F DSH\uFF09\u3002" : "Saved and hot-reloaded without restarting DSH."
        });
      } else {
        setStatusMsg({
          kind: "err",
          text: zh ? "\u540E\u7AEF\u62D2\u7EDD\u4E86\u90E8\u5206\u5B57\u6BB5\u683C\u5F0F\uFF0C\u8BF7\u68C0\u67E5\u540E\u91CD\u8BD5\u3002" : "Deployment rejected these values; please review."
        });
      }
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text: err instanceof Error ? err.message : String(err)
      });
    } finally {
      setSaving(false);
    }
  };
  const handleDiscard = () => {
    const cloned = cloneJson(snapshot.value ?? {});
    setDraft(cloned);
    const samples = getNested(cloned, ["l0Persona", "sampleUtterances"], []);
    setUtterancesText(Array.isArray(samples) ? samples.join("\n") : "");
    setDecisionApiKeyInput("");
    setEmbeddingsApiKeyInput("");
    setClearDecisionApiKey(false);
    setClearEmbeddingsApiKey(false);
    setDirty(false);
    setStatusMsg(null);
  };
  const renderTextField = (opts) => {
    const val = String(getNested(draft, opts.path, "") ?? "");
    return h(
      "div",
      { className: opts.full ? "dcl-field dcl-field-full" : "dcl-field" },
      h("label", { className: "dcl-label" }, opts.label),
      h("input", {
        className: "dcl-input",
        type: "text",
        disabled: readonly,
        value: val,
        placeholder: opts.placeholder ?? "",
        onChange: (e) => updatePath(opts.path, e.target.value)
      }),
      opts.hint ? h("div", { className: "dcl-hint" }, opts.hint) : null
    );
  };
  const renderNumField = (opts) => {
    const raw = getNested(draft, opts.path, "");
    return h(
      "div",
      { className: "dcl-field" },
      h("label", { className: "dcl-label" }, opts.label),
      h("input", {
        className: "dcl-input",
        type: "number",
        disabled: readonly,
        min: opts.min,
        max: opts.max,
        step: opts.step ?? 1,
        value: raw === void 0 || raw === null ? "" : String(raw),
        onChange: (e) => {
          const parsed = Number(e.target.value);
          if (Number.isFinite(parsed)) {
            updatePath(opts.path, parsed);
          }
        }
      }),
      opts.hint ? h("div", { className: "dcl-hint" }, opts.hint) : null
    );
  };
  const renderSelectField = (opts) => {
    const val = String(getNested(draft, opts.path, opts.options[0]?.value ?? "") ?? "");
    return h(
      "div",
      { className: "dcl-field" },
      h("label", { className: "dcl-label" }, opts.label),
      h(
        "select",
        {
          className: "dcl-select",
          disabled: readonly,
          value: val,
          onChange: (e) => updatePath(opts.path, e.target.value)
        },
        opts.options.map((opt) => h("option", { key: opt.value, value: opt.value }, opt.label))
      ),
      opts.hint ? h("div", { className: "dcl-hint" }, opts.hint) : null
    );
  };
  const renderToggle = (opts) => {
    const checked = Boolean(getNested(draft, opts.path, false));
    return h(
      "div",
      { className: "dcl-field dcl-field-full" },
      h(
        "label",
        { className: "dcl-toggle-row" },
        h(
          "div",
          null,
          h("div", { style: { fontWeight: 500, fontSize: "12px" } }, opts.label),
          opts.hint ? h("div", { className: "dcl-hint" }, opts.hint) : null
        ),
        h("input", {
          type: "checkbox",
          disabled: readonly,
          checked,
          onChange: (e) => updatePath(opts.path, Boolean(e.target.checked))
        })
      )
    );
  };
  const renderModelQuickPick = (targetPrefix, label) => {
    if (catalogChoices.length === 0) return null;
    const curProvider = String(
      (targetPrefix === "decision" ? getNested(draft, ["decision", "dshProvider"], "") || getNested(draft, ["decision", "provider"], "") : getNested(draft, [targetPrefix, "provider"], "")) ?? ""
    );
    const curModel = String(
      (targetPrefix === "decision" ? getNested(draft, ["decision", "dshModel"], "") || getNested(draft, ["decision", "model"], "") : getNested(draft, [targetPrefix, "model"], "")) ?? ""
    );
    const curEncoded = curProvider && curModel ? `${curProvider}::${curModel}` : "";
    const hasCur = catalogChoices.some((c) => `${c.provider}::${c.model}` === curEncoded);
    return h(
      "div",
      { className: "dcl-field dcl-field-full" },
      h("label", { className: "dcl-label" }, label),
      h(
        "select",
        {
          className: "dcl-select",
          disabled: readonly,
          value: hasCur ? curEncoded : "",
          onChange: (e) => applyCatalogChoice(targetPrefix, e.target.value)
        },
        h("option", { value: "" }, zh ? "\u2014 \u4ECE DSH \u5DF2\u914D\u7F6E\u6A21\u578B\u4E2D\u5FEB\u901F\u586B\u5145 (\u53EF\u9009) \u2014" : "\u2014 Quick-pick from DSH model catalog \u2014"),
        catalogChoices.map(
          (c) => h("option", { key: `${c.provider}::${c.model}`, value: `${c.provider}::${c.model}` }, c.label)
        )
      )
    );
  };
  const hasChanges = dirty || clearDecisionApiKey || clearEmbeddingsApiKey || decisionApiKeyInput.trim().length > 0 || embeddingsApiKeyInput.trim().length > 0;
  const selectedEmbProtocol = String(getNested(draft, ["embeddings", "protocol"], "auto") ?? "auto");
  const embUrlPlaceholder = selectedEmbProtocol === "ollama" ? "http://127.0.0.1:11434" : selectedEmbProtocol === "gemini" ? "https://generativelanguage.googleapis.com/v1beta" : selectedEmbProtocol === "dashscope" ? "https://dashscope.aliyuncs.com" : selectedEmbProtocol === "cohere" ? "https://api.cohere.com/v2" : "https://api.openai.com/v1";
  const selectedDecisionBackend = String(getNested(draft, ["decision", "backend"], "dsh_llm") ?? "dsh_llm");
  const decisionEndpointPlaceholder = selectedDecisionBackend === "ollama" ? "http://127.0.0.1:11434" : selectedDecisionBackend === "openai_chat" ? "https://api.openai.com/v1" : "https://your-classifier-host/v1/score (Laya / JEV / Rerank)";
  return h(
    "div",
    { className: "dcl-settings-root" },
    pageMode === "all" ? h(
      "div",
      { className: "dcl-tabs" },
      h("button", {
        type: "button",
        className: `dcl-tab ${activePage === "general" ? "dcl-tab-active" : ""}`,
        onClick: () => setActiveTab("general")
      }, zh ? "\u6838\u5FC3\u4E0E\u4EBA\u8BBE" : "Core & Persona"),
      h("button", {
        type: "button",
        className: `dcl-tab ${activePage === "decision" ? "dcl-tab-active" : ""}`,
        onClick: () => setActiveTab("decision")
      }, zh ? "\u51B3\u7B56\u6A21\u578B (\u72EC\u7ACB\u76F4\u8FDE)" : "Decision Model"),
      h("button", {
        type: "button",
        className: `dcl-tab ${activePage === "embeddings" ? "dcl-tab-active" : ""}`,
        onClick: () => setActiveTab("embeddings")
      }, zh ? "\u5411\u91CF\u6A21\u578B (\u72EC\u7ACB\u76F4\u8FDE)" : "Embedding Model")
    ) : null,
    activePage === "general" ? h(
      React.Fragment,
      null,
      // Banner: Usage Guide & QQ Group Info & WebUI Monitor note
      h(
        "div",
        { className: "dcl-banner" },
        h(
          "div",
          { className: "dcl-banner-title" },
          zh ? "\u966A\u4F34\u5F15\u64CE\u7528\u6CD5\u4E0E QQ \u7FA4\u56DE\u590D\u8BF4\u660E\uFF08WebUI \u5DF2\u8BBE\u4E3A\u7EAF\u76D1\u63A7\u53F0\uFF09" : "Companion Guide & QQ Group Behavior (WebUI is Monitoring-Only)"
        ),
        h(
          "div",
          { className: "dcl-banner-text" },
          zh ? "1) \u4E3A\u4EC0\u4E48 QQ \u7FA4\u91CC\u4E0D\u7ECF\u5E38\u4E3B\u52A8\u8BF4\u8BDD\uFF1A\u5F53\u524D QQ \u5B98\u65B9\u673A\u5668\u4EBA (@xmanrui/dsh-im) \u4EC5\u5728\u7FA4\u6210\u5458 @\u673A\u5668\u4EBA \u65F6\u6295\u9012\u4E8B\u4EF6\uFF0C\u975E @ \u7684\u7FA4\u6D88\u606F\u4E0D\u4F1A\u53D1\u7ED9 DSH\uFF0C\u4E14\u5B98\u65B9\u9650\u5236\u88AB\u52A8\u56DE\u590D\u6B21\u6570\u3002\u53EA\u6709\u5177\u5907\u5168\u91CF\u7FA4\u6D88\u606F\u6743\u9650\u7684\u9002\u914D\u5668\u624D\u4F1A\u89E6\u53D1\u51B3\u7B56\u6A21\u578B\u81EA\u52A8\u63D2\u8BDD\u3002" : "1) Why QQ group speech stays quiet without @mentions: Official QQ Bot (@xmanrui/dsh-im) only delivers @bot messages and enforces passive reply caps."
        ),
        h(
          "div",
          { className: "dcl-banner-text" },
          zh ? "2) \u51B3\u7B56\u6A21\u578B\u4E0E\u5411\u91CF\u6A21\u578B\u5DF2\u62C6\u5206\u4E3A\u5DE6\u4FA7\u72EC\u7ACB\u914D\u7F6E\u9875\uFF0C\u652F\u6301\u76F4\u8FDE\u5916\u90E8\u5E38\u7528\u534F\u8BAE\uFF08\u4E0D\u8D70 DSH \u6838\u5FC3\u7BA1\u7EBF\uFF09\u5E76\u53EF\u4FDD\u7559\u56DE\u9000\u81F3 DSH \u7684\u8DEF\u5F84\uFF1B\u6B64\u5904\u4FEE\u6539\u4FDD\u5B58\u540E\u5373\u65F6\u70ED\u91CD\u8F7D\uFF0CWebUI (:3789) \u4EC5\u4F5C\u53EA\u8BFB\u76D1\u63A7\u3002" : "2) Decision Model and Embedding Model now have dedicated settings pages on the left (supporting direct protocols bypassing DSH core pipeline with DSH fallback). Changes hot-reload live; WebUI (:3789) is read-only."
        ),
        h(
          "div",
          { className: "dcl-inline-row", style: { marginTop: "4px" } },
          h("a", {
            className: "dcl-btn dcl-btn-mini",
            href: "http://127.0.0.1:3789",
            target: "_blank",
            rel: "noopener noreferrer",
            style: { textDecoration: "none" }
          }, zh ? "\u6253\u5F00 WebUI \u76D1\u63A7\u53F0 (127.0.0.1:3789)" : "Open WebUI Monitor (127.0.0.1:3789)")
        )
      ),
      // Main Dialogue Route Card
      h(
        "div",
        { className: "dcl-card" },
        h(
          "div",
          { className: "dcl-card-head" },
          h("div", { className: "dcl-card-title" }, zh ? "\u4E3B\u5BF9\u8BDD\u6A21\u578B\u8DEF\u7531 (Main Dialogue Route)" : "Main Dialogue Route"),
          h("div", { className: "dcl-card-desc" }, zh ? "\u7559\u7A7A\u65F6\u8DDF\u968F\u5F53\u524D DSH \u4F1A\u8BDD\u9ED8\u8BA4\u6A21\u578B" : "Leave blank to follow active DSH session model")
        ),
        h(
          "div",
          { className: "dcl-grid" },
          renderModelQuickPick("llmRoute", zh ? "\u4E3B\u5BF9\u8BDD\u8DEF\u7531\u5FEB\u6377\u9009\u62E9 (\u53EF\u9009)" : "Main Route Quick-Pick (optional)"),
          renderTextField({ label: zh ? "\u4E3B\u5BF9\u8BDD Provider \u8986\u76D6" : "Main Provider Override", path: ["llmRoute", "provider"], placeholder: "e.g. deepseek / openai" }),
          renderTextField({ label: zh ? "\u4E3B\u5BF9\u8BDD Model \u8986\u76D6" : "Main Model Override", path: ["llmRoute", "model"], placeholder: "e.g. deepseek-chat" })
        )
      )
    ) : null,
    activePage === "decision" ? h(
      React.Fragment,
      null,
      h(
        "div",
        { className: "dcl-banner" },
        h(
          "div",
          { className: "dcl-banner-title" },
          zh ? "\u72EC\u7ACB\u51B3\u7B56\u6A21\u578B\u914D\u7F6E\uFF08\u652F\u6301\u76F4\u8FDE\u5916\u90E8\u534F\u8BAE\uFF0C\u4E0D\u8D70 DSH \u6838\u5FC3\u7BA1\u7EBF\uFF09" : "Standalone Decision Model Config (Direct Protocols + DSH Fallback)"
        ),
        h(
          "div",
          { className: "dcl-banner-text" },
          zh ? "\u53EF\u72EC\u7ACB\u76F4\u8FDE OpenAI \u517C\u5BB9\u5C0F\u6A21\u578B\u3001Ollama \u672C\u5730\u6A21\u578B\u6216 Laya / JEV / Reranker \u4E13\u7528\u6253\u5206\u5206\u7C7B\u5668\uFF08\u76F4\u63A5\u7531\u63D2\u4EF6\u53D1\u8D77\u8F7B\u91CF HTTP \u8BF7\u6C42\uFF0C\u4E0D\u7ECF\u8FC7 DSH \u4E3B\u7BA1\u7EBF\uFF09\u3002\u9ED8\u8BA4\u56DE\u9000\u81F3 DSH \u8F7B\u91CF\u6A21\u578B (dsh_llm) \u4E0E 0ms \u672C\u5730\u89C4\u5219\u515C\u5E95\u3002" : "Directly invoke OpenAI-compatible small LLMs, Ollama, or dedicated Laya / JEV / Reranker HTTP classifiers without passing through DSH core pipeline, with optional fallback to DSH ctx.llm and 0ms rule gate."
        )
      ),
      h(
        "div",
        { className: "dcl-card" },
        h(
          "div",
          { className: "dcl-card-head" },
          h("div", { className: "dcl-card-title" }, zh ? "\u534F\u8BAE\u4E0E\u72EC\u7ACB\u7AEF\u70B9 (Direct Endpoint & Protocol)" : "Protocol & Direct Endpoint"),
          h("div", { className: "dcl-card-desc" }, zh ? "\u652F\u6301 dsh_llm / OpenAI Chat / Ollama / Laya / JEV / ONNX" : "Supports dsh_llm, OpenAI Chat, Ollama, Laya, JEV & ONNX")
        ),
        h(
          "div",
          { className: "dcl-grid" },
          renderToggle({
            label: zh ? "\u542F\u7528 Pre-Decision \u51B3\u7B56\u95E8\u63A7" : "Enable Pre-Decision Gate",
            path: ["decision", "enabled"],
            hint: zh ? "\u5728\u7FA4\u804A\u672A @ \u6216\u8FDE\u7EED\u788E\u53E5\u5408\u5E76\u65F6\u9884\u5148\u6253\u5206\u8FC7\u6EE4\uFF0C\u907F\u514D\u8BEF\u5524\u9192\u9AD8\u601D\u8003\u4E3B\u6A21\u578B\u3002" : "Scores group willingness & burst completeness before waking the main LLM."
          }),
          renderSelectField({
            label: zh ? "\u51B3\u7B56\u540E\u7AEF\u6A21\u5F0F (decision.backend)" : "Decision Backend",
            path: ["decision", "backend"],
            options: [
              { value: "dsh_llm", label: zh ? "dsh_llm (\u9ED8\u8BA4\uFF1A\u8D70 DSH \u8F7B\u91CF\u8DEF\u7531\u5E76\u5173\u95ED\u601D\u8003)" : "dsh_llm (Default: DSH route, thinking OFF)" },
              { value: "openai_chat", label: zh ? "openai_chat (\u72EC\u7ACB\u76F4\u8FDE OpenAI \u517C\u5BB9 /chat/completions)" : "openai_chat (Direct OpenAI-compatible /chat/completions)" },
              { value: "ollama", label: zh ? "ollama (\u72EC\u7ACB\u76F4\u8FDE\u672C\u5730 Ollama /api/chat)" : "ollama (Direct Ollama /api/chat)" },
              { value: "http_classifier", label: zh ? "http_classifier (\u5916\u90E8\u4E13\u7528\u5206\u7C7B\u5668\uFF1ALaya / JEV / Rerank)" : "http_classifier (Laya / JEV / Rerank classifier)" },
              { value: "local_onnx", label: zh ? "local_onnx (Python \u8FB9\u8F66 ONNX / \u7EBF\u6027\u6821\u51C6)" : "local_onnx (Python Sidecar ONNX)" },
              { value: "rule_only", label: zh ? "rule_only (0ms \u7EAF\u672C\u5730\u89C4\u5219)" : "rule_only (0ms rule fallback)" }
            ]
          }),
          renderSelectField({
            label: zh ? "HTTP \u5206\u7C7B\u5668\u534F\u8BAE\u9002\u914D (decision.httpProtocol)" : "Classifier Protocol (http_classifier)",
            path: ["decision", "httpProtocol"],
            hint: zh ? "\u4EC5\u5F53\u540E\u7AEF\u4E3A http_classifier \u65F6\u751F\u6548\uFF1A\u81EA\u9002\u5E94 Laya / JEV / Cross-Encoder \u8FD4\u56DE\u683C\u5F0F\u3002" : "Used when backend=http_classifier to adapt Laya, JEV, or Reranker payloads.",
            options: [
              { value: "auto", label: zh ? "auto (\u81EA\u52A8\u517C\u5BB9\u901A\u7528 JSON / HF / Laya / JEV)" : "auto (Generic / HF / Laya / JEV)" },
              { value: "laya", label: zh ? "laya (Laya / Jev System-1 /v1/systemone \u534F\u8BAE)" : "laya (Laya / Jev System-1 /v1/systemone protocol)" },
              { value: "jev", label: zh ? "jev (JEV / Cross-Encoder \u76F8\u5173\u6027\u6253\u5206\u534F\u8BAE)" : "jev (JEV / Cross-Encoder scoring protocol)" },
              { value: "rerank", label: zh ? "rerank (BGE / Jina / Cohere Reranker \u534F\u8BAE)" : "rerank (Reranker relevance_score protocol)" }
            ]
          }),
          renderToggle({
            label: zh ? "\u76F4\u8FDE\u5931\u8D25\u65F6\u56DE\u9000\u5230 DSH \u7BA1\u7EBF (fallbackToDshOnError)" : "Fallback to DSH Pipeline on Error",
            path: ["decision", "fallbackToDshOnError"],
            hint: zh ? "\u5F00\u542F\u540E\uFF0C\u5916\u90E8\u76F4\u8FDE\u8D85\u65F6/\u62A5\u9519\u65F6\u81EA\u52A8\u56DE\u9000\u7ED9 DSH \u8F7B\u91CF\u6A21\u578B\u6253\u5206\uFF0C\u518D\u9000\u56DE 0ms \u89C4\u5219\u3002" : "When enabled, direct backend failures gracefully fall back to DSH ctx.llm before rule_only."
          }),
          renderTextField({
            label: zh ? "\u72EC\u7ACB\u76F4\u8FDE Endpoint / Base URL" : "Direct Endpoint / Base URL",
            path: ["decision", "endpointUrl"],
            placeholder: decisionEndpointPlaceholder,
            hint: zh ? "OpenAI \u586B https://host/v1\uFF1BOllama \u586B http://127.0.0.1:11434\uFF1BLaya \u586B\u57FA\u7840\u5730\u5740\uFF08\u5982 https://host/laya\uFF0C\u81EA\u52A8\u8865\u5168 /v1/systemone\uFF09\u3002" : "Base URL for OpenAI/Ollama, or Laya base URL (auto-appends /v1/systemone).",
            full: true
          }),
          renderTextField({
            label: zh ? "\u51B3\u7B56\u6A21\u578B\u540D\u79F0 (decision.model)" : "Decision Model Name",
            path: ["decision", "model"],
            placeholder: zh ? "\u4F8B\u5982 qwen2.5-0.5b / multilingual\uFF08Laya \u7559\u7A7A\u9ED8\u8BA4 multilingual\uFF09" : "e.g. qwen2.5-0.5b / multilingual (Laya defaults to multilingual)"
          }),
          h(
            "div",
            { className: "dcl-field" },
            h(
              "label",
              { className: "dcl-label" },
              h("span", null, zh ? "\u72EC\u7ACB\u63A5\u53E3 API Key (\u53EA\u5199\u4E0D\u56DE\u663E)" : "Decision API Key (write-only)"),
              h("button", {
                type: "button",
                className: "dcl-btn dcl-btn-mini",
                disabled: readonly,
                onClick: () => {
                  setDecisionApiKeyInput("");
                  setClearDecisionApiKey((v) => !v);
                  setDirty(true);
                }
              }, clearDecisionApiKey ? zh ? "\u5DF2\u6807\u8BB0\u6E05\u9664" : "Will Clear" : zh ? "\u6E05\u9664\u5DF2\u5B58 Key" : "Clear Key")
            ),
            h("input", {
              className: "dcl-input",
              type: "password",
              disabled: readonly || clearDecisionApiKey,
              value: decisionApiKeyInput,
              placeholder: zh ? "\u7559\u7A7A\u5219\u4FDD\u7559\u73B0\u6709\u5BC6\u94A5" : "Leave blank to keep stored secret",
              onChange: (e) => {
                setDecisionApiKeyInput(e.target.value);
                setDirty(true);
              }
            })
          ),
          renderTextField({ label: zh ? "API Key \u73AF\u5883\u53D8\u91CF\u540D" : "Decision Key Env Var", path: ["decision", "apiKeyEnv"], placeholder: "e.g. DECISION_API_KEY" })
        )
      ),
      h(
        "div",
        { className: "dcl-card" },
        h(
          "div",
          { className: "dcl-card-head" },
          h("div", { className: "dcl-card-title" }, zh ? "DSH \u56DE\u9000\u8DEF\u7531\u4E0E\u95E8\u63A7\u9608\u503C (DSH Fallback & Thresholds)" : "DSH Fallback Route & Thresholds"),
          h("div", { className: "dcl-card-desc" }, zh ? "\u4EC5\u8D70 DSH \u8F7B\u91CF\u8DEF\u5F84\u6216\u56DE\u9000 DSH \u65F6\u4F7F\u7528\u6B64\u5904 Provider\uFF1B\u9608\u503C\u5BF9\u6240\u6709\u6A21\u5F0F\u751F\u6548" : "DSH route fallback & scoring thresholds")
        ),
        h(
          "div",
          { className: "dcl-grid" },
          renderModelQuickPick("decision", zh ? "DSH \u56DE\u9000\u8DEF\u7531\u5FEB\u6377\u586B\u5145 (\u4E0D\u4F1A\u8986\u76D6\u4E0A\u65B9\u76F4\u8FDE\u6A21\u578B\u7684 Model \u540D\u79F0)" : "DSH Fallback Route Quick-Pick"),
          renderTextField({ label: zh ? "DSH \u56DE\u9000 Provider" : "DSH Fallback Provider", path: ["decision", "dshProvider"], placeholder: zh ? "\u4F8B\u5982 opencode-go\uFF08\u7559\u7A7A\u8DDF\u968F\u4E3B\u5BF9\u8BDD/\u65E7\u5B57\u6BB5\uFF09" : "e.g. opencode-go" }),
          renderTextField({ label: zh ? "DSH \u56DE\u9000 Model" : "DSH Fallback Model", path: ["decision", "dshModel"], placeholder: zh ? "\u4F8B\u5982 hy4-flash / deepseek-chat" : "e.g. hy4-flash" }),
          renderNumField({ label: zh ? "\u7FA4\u804A\u63D2\u8BDD\u610F\u613F\u9608\u503C (0~1)" : "Group Reply Threshold (0..1)", path: ["decision", "groupReplyThreshold"], min: 0, max: 1, step: 0.05, hint: zh ? "\u8D8A\u4F4E\u8D8A\u5BB9\u6613\u4E3B\u52A8\u63D2\u8BDD" : "Lower = more frequent interjections" }),
          renderNumField({ label: zh ? "\u9632\u6296\u8BED\u4E49\u5B8C\u6574\u5EA6\u9608\u503C (0~1)" : "Debounce Completeness Threshold", path: ["decision", "debounceCompleteThreshold"], min: 0, max: 1, step: 0.05 }),
          renderNumField({ label: zh ? "\u51B3\u7B56\u6700\u5927 Output Tokens" : "Decision Max Tokens", path: ["decision", "maxTokens"], min: 32, max: 128, step: 4 }),
          renderNumField({ label: zh ? "\u51B3\u7B56\u8D85\u65F6 (ms)" : "Decision Timeout (ms)", path: ["decision", "timeoutMs"], min: 100, max: 15e3, step: 100 }),
          renderTextField({ label: zh ? "\u672C\u5730 ONNX \u6A21\u578B\u8DEF\u5F84" : "Local ONNX Path", path: ["decision", "onnxModelPath"], placeholder: "/path/to/model.onnx", full: true })
        )
      )
    ) : null,
    activePage === "embeddings" ? h(
      React.Fragment,
      null,
      h(
        "div",
        { className: "dcl-banner" },
        h(
          "div",
          { className: "dcl-banner-title" },
          zh ? "\u72EC\u7ACB\u5411\u91CF\u5D4C\u5165\u6A21\u578B\u914D\u7F6E\uFF08\u591A\u534F\u8BAE\u76F4\u8FDE\uFF0C\u4E0D\u8D70 DSH \u6838\u5FC3\u7BA1\u7EBF\uFF09" : "Standalone Embedding Model Config (Multi-Protocol Direct)"
        ),
        h(
          "div",
          { className: "dcl-banner-text" },
          zh ? "\u63D2\u4EF6\u6309\u6240\u9009\u534F\u8BAE\u76F4\u63A5\u5411\u5411\u91CF\u670D\u52A1\u7AEF\u70B9\u53D1\u8D77\u7F16\u7801\u8BF7\u6C42\u7528\u4E8E LivingMemory \u6DF7\u5408\u68C0\u7D22\uFF0C\u5B8C\u5168\u4E0D\u8D70 DSH \u6838\u5FC3\u63A8\u7406\u7BA1\u7EBF\u3002\u672A\u914D\u7F6E\u6216\u8FDC\u7AEF\u5F02\u5E38\u65F6\u81EA\u52A8\u5207\u6362\u4E3A\u96F6\u4F9D\u8D56\u672C\u5730 CJK/Latin \u54C8\u5E0C\u5411\u91CF\uFF0C\u5E76\u901A\u8FC7 modelId \u9694\u79BB\u9632\u6B62\u7A7A\u95F4\u6DF7\u7528\u3002" : "Directly encodes memories via OpenAI, Ollama, Gemini, DashScope, or Cohere HTTP protocols without routing through DSH core pipeline. Degrades safely to local hash vectors with isolated modelId."
        )
      ),
      h(
        "div",
        { className: "dcl-card" },
        h(
          "div",
          { className: "dcl-card-head" },
          h("div", { className: "dcl-card-title" }, zh ? "\u5411\u91CF\u534F\u8BAE\u4E0E\u72EC\u7ACB\u8FDE\u63A5\u53C2\u6570 (Embeddings)" : "Embedding Protocol & Connection"),
          h("div", { className: "dcl-card-desc" }, zh ? "\u517C\u5BB9 OpenAI / Ollama / Gemini / DashScope / Cohere / \u672C\u5730\u54C8\u5E0C" : "OpenAI, Ollama, Gemini, DashScope, Cohere & Local Hash")
        ),
        h(
          "div",
          { className: "dcl-grid" },
          renderSelectField({
            label: zh ? "\u5411\u91CF\u6A21\u578B\u534F\u8BAE (embeddings.protocol)" : "Embedding Protocol",
            path: ["embeddings", "protocol"],
            options: [
              { value: "auto", label: zh ? "auto (\u81EA\u52A8\u6309 URL \u8BC6\u522B\uFF0C\u65E0\u914D\u7F6E\u65F6\u672C\u5730\u54C8\u5E0C)" : "auto (Infer from URL; local hash when blank)" },
              { value: "openai", label: "openai (/embeddings\uFF1AOpenAI / SiliconFlow / vLLM / OneAPI / Jina v1)" },
              { value: "ollama", label: "ollama (Ollama /api/embed & /api/embeddings)" },
              { value: "gemini", label: "gemini (Google Gemini :batchEmbedContents)" },
              { value: "dashscope", label: zh ? "dashscope (\u963F\u91CC\u4E91\u767E\u70BC\u539F\u751F Embeddings \u63A5\u53E3)" : "dashscope (Alibaba DashScope native API)" },
              { value: "cohere", label: "cohere (Cohere v2 /embed)" },
              { value: "local_hash", label: zh ? "local_hash (\u7EAF\u672C\u5730\u96F6\u4F9D\u8D56 CJK/Latin \u54C8\u5E0C\u5411\u91CF)" : "local_hash (Offline deterministic hash)" }
            ]
          }),
          renderTextField({
            label: zh ? "\u5411\u91CF\u6A21\u578B\u540D\u79F0 (embeddings.model)" : "Embedding Model Name",
            path: ["embeddings", "model"],
            placeholder: "text-embedding-3-small / BAAI/bge-m3 / nomic-embed-text"
          }),
          renderTextField({
            label: zh ? "API Base URL / Endpoint" : "API Base URL / Endpoint",
            path: ["embeddings", "baseUrl"],
            placeholder: embUrlPlaceholder,
            hint: zh ? "\u7559\u7A7A\u65F6\u82E5\u672A\u9009\u62E9\u7279\u5B9A\u534F\u8BAE\u6216\u65E0\u6A21\u578B\uFF0C\u5219\u81EA\u52A8\u56DE\u9000\u5230\u672C\u5730\u54C8\u5E0C\uFF1BOllama \u9ED8\u8BA4 http://127.0.0.1:11434\u3002" : "Blank URL falls back to protocol default or local hash.",
            full: true
          }),
          h(
            "div",
            { className: "dcl-field" },
            h(
              "label",
              { className: "dcl-label" },
              h("span", null, zh ? "Embedding API Key (\u53EA\u5199\u4E0D\u56DE\u663E)" : "Embedding API Key (write-only)"),
              h("button", {
                type: "button",
                className: "dcl-btn dcl-btn-mini",
                disabled: readonly,
                onClick: () => {
                  setEmbeddingsApiKeyInput("");
                  setClearEmbeddingsApiKey((v) => !v);
                  setDirty(true);
                }
              }, clearEmbeddingsApiKey ? zh ? "\u5DF2\u6807\u8BB0\u6E05\u9664" : "Will Clear" : zh ? "\u6E05\u9664\u5DF2\u5B58 Key" : "Clear Key")
            ),
            h("input", {
              className: "dcl-input",
              type: "password",
              disabled: readonly || clearEmbeddingsApiKey,
              value: embeddingsApiKeyInput,
              placeholder: zh ? "\u7559\u7A7A\u5219\u4FDD\u7559\u73B0\u6709\u5BC6\u94A5" : "Leave blank to keep stored secret",
              onChange: (e) => {
                setEmbeddingsApiKeyInput(e.target.value);
                setDirty(true);
              }
            })
          ),
          renderTextField({ label: zh ? "API Key \u73AF\u5883\u53D8\u91CF\u540D" : "API Key Env Var", path: ["embeddings", "apiKeyEnv"], placeholder: "OPENAI_API_KEY" }),
          renderNumField({ label: zh ? "\u76EE\u6807\u8F93\u51FA\u7EF4\u5EA6 (0=\u6A21\u578B\u9ED8\u8BA4)" : "Output Dims (0 = native)", path: ["embeddings", "outputDims"], min: 0, max: 8192, step: 64 }),
          renderNumField({ label: zh ? "\u8BF7\u6C42\u8D85\u65F6 (ms)" : "Timeout (ms)", path: ["embeddings", "timeoutMs"], min: 200, max: 3e4, step: 200 }),
          renderNumField({ label: zh ? "\u672C\u5730\u54C8\u5E0C\u56DE\u9000\u7EF4\u5EA6" : "Local Fallback Dims", path: ["embeddings", "localDims"], min: 32, max: 4096, step: 32 })
        )
      )
    ) : null,
    activePage === "general" ? h(
      React.Fragment,
      null,
      // Section 3: L0 Persona
      h(
        "div",
        { className: "dcl-card" },
        h(
          "div",
          { className: "dcl-card-head" },
          h("div", { className: "dcl-card-title" }, zh ? "\u6838\u5FC3\u4EBA\u8BBE L0 (Persona Identity)" : "L0 Core Persona"),
          h("div", { className: "dcl-card-desc" }, zh ? "\u5B9A\u4E49\u7A33\u5B9A\u89D2\u8272\u8EAB\u4EFD\u3001\u8BF4\u8BDD\u5E95\u8272\u4E0E\u7ECF\u5178\u8BED\u6599" : "Frozen role prefix & style examples")
        ),
        h(
          "div",
          { className: "dcl-grid" },
          renderTextField({ label: zh ? "\u9ED8\u8BA4\u89D2\u8272 ID (roleId)" : "Default Role ID", path: ["roleId"], placeholder: "companion-default" }),
          renderTextField({ label: zh ? "\u89D2\u8272\u663E\u793A\u540D\u79F0" : "Role Display Name", path: ["l0Persona", "roleName"], placeholder: zh ? "\u4F8B\u5982\uFF1A\u666E\u8D5B\u73C2" : "e.g. Psyche" }),
          h(
            "div",
            { className: "dcl-field dcl-field-full" },
            h("label", { className: "dcl-label" }, zh ? "\u4EBA\u8BBE\u6838\u5FC3\u7B80\u4ECB (Persona Brief)" : "Persona Brief"),
            h("textarea", {
              className: "dcl-textarea",
              disabled: readonly,
              value: String(getNested(draft, ["l0Persona", "personaBrief"], "") ?? ""),
              placeholder: zh ? "\u63CF\u8FF0\u89D2\u8272\u6027\u683C\u3001\u5173\u7CFB\u5B9A\u4F4D\u3001\u8868\u8FBE\u4E60\u60EF\u4E0E\u7981\u5FCC\u2026" : "Core personality, voice, habits\u2026",
              onChange: (e) => updatePath(["l0Persona", "personaBrief"], e.target.value)
            })
          ),
          h(
            "div",
            { className: "dcl-field dcl-field-full" },
            h("label", { className: "dcl-label" }, zh ? "\u5178\u578B\u8BED\u6599\u4F8B\u53E5 (\u6BCF\u884C\u4E00\u53E5)" : "Sample Utterances (one per line)"),
            h("textarea", {
              className: "dcl-textarea",
              disabled: readonly,
              value: utterancesText,
              placeholder: zh ? "\u2014\u2014\u55EF\uFF1F\u4F60\u521A\u8BF4\u5B8C\u6211\u624D\u53CD\u5E94\u8FC7\u6765\u3002\n\u2026\u2026\u884C\u5427\uFF0C\u90A3\u4F60\u5148\u5FD9\u3002" : "One utterance per line\u2026",
              onChange: (e) => {
                const raw = String(e.target.value ?? "");
                setUtterancesText(raw);
                updatePath(["l0Persona", "sampleUtterances"], parseUtterancesText(raw));
              }
            })
          ),
          renderToggle({ label: zh ? "\u5141\u8BB8 LLM \u81EA\u52A8\u7F16\u8BD1\u6269\u5C55 L0" : "Auto-compile L0 via LLM", path: ["l0Persona", "autoCompileViaLlm"] })
        )
      ),
      // Section 4: Group Rhythm & Debounce
      h(
        "div",
        { className: "dcl-card" },
        h(
          "div",
          { className: "dcl-card-head" },
          h("div", { className: "dcl-card-title" }, zh ? "\u7FA4\u804A\u8282\u594F\u4E0E\u9632\u6296\u5408\u5E76 (FastGate & Debounce)" : "Group Rhythm & Debounce"),
          h("div", { className: "dcl-card-desc" }, zh ? "\u63A7\u5236\u8FDE\u53D1\u5408\u5E76\u7A97\u53E3\u3001\u7FA4\u804A\u63D2\u8BDD\u4E0A\u9650\u4E0E\u51B7\u573A\u964D\u6E29" : "Burst merging & social pacing")
        ),
        h(
          "div",
          { className: "dcl-grid" },
          renderToggle({ label: zh ? "\u5F00\u542F\u8F93\u5165\u9632\u6296\u5408\u5E76" : "Enable Input Debounce", path: ["debounce", "enabled"] }),
          renderNumField({ label: zh ? "\u9632\u6296\u6700\u5C0F\u9759\u9ED8 (ms)" : "Debounce Min (ms)", path: ["debounce", "minMs"], min: 0, step: 100 }),
          renderNumField({ label: zh ? "\u9632\u6296\u6700\u5927\u9759\u9ED8 (ms)" : "Debounce Max (ms)", path: ["debounce", "maxMs"], min: 0, step: 100 }),
          renderNumField({ label: zh ? "\u9632\u6296\u603B\u7B49\u5F85\u4E0A\u9650 (ms)" : "Debounce Ceiling (ms)", path: ["debounce", "totalCeilingMs"], min: 0, step: 500 }),
          renderNumField({ label: zh ? "\u5408\u5E76\u6700\u5927\u5B57\u7B26\u6570" : "Max Merged Chars", path: ["debounce", "maxMergedChars"], min: 200, step: 200 }),
          renderNumField({ label: zh ? "\u7FA4\u804A\u4E3B\u52A8\u63D2\u8BDD\u6700\u5C0F\u95F4\u9694 (\u79D2)" : "Group Interject Min Interval (s)", path: ["fastGate", "groupInterjectMinIntervalSec"], min: 5, step: 5 }),
          renderSelectField({
            label: zh ? "\u672C\u7FA4\u7528\u8BED\u5B66\u4E60" : "Group glossary",
            path: ["fastGate", "groupGlossaryMode"],
            hint: zh ? "\u6BCF 15 \u5929\u5408\u5E76\u6574\u7406\u3002\u4EC5\u5728\u5141\u8BB8\u63D2\u8BDD\u7684\u7FA4\u5185\uFF0C\u8BDD\u9898\u518D\u6B21\u51FA\u73B0\u65F6\u624D\u53EF\u95EE\uFF0C\u6BCF\u8F6E\u6700\u591A\u4E24\u4E2A\u8BCD\u3002" : "Review every 15 days. Ask about at most two recurring terms per eligible group and cycle.",
            options: [
              { value: "ask", label: zh ? "\u5148\u5F52\u7EB3\uFF0C\u5B58\u7591\u65F6\u5141\u8BB8\u8BE2\u95EE" : "Learn and ask when uncertain" },
              { value: "observe", label: zh ? "\u53EA\u89C2\u5BDF\uFF0C\u4E0D\u8BE2\u95EE\u6216\u4F7F\u7528" : "Observe only" },
              { value: "off", label: zh ? "\u5173\u95ED" : "Off" }
            ]
          }),
          renderNumField({ label: zh ? "\u7FA4\u804A\u6BCF\u65E5\u63D2\u8BDD\u4E0A\u9650" : "Group Interject Max Daily", path: ["fastGate", "groupInterjectMaxDaily"], min: 1, step: 1 }),
          renderNumField({ label: zh ? "\u7FA4\u9AD8\u5F3A\u8FDE\u804A\u7A97\u53E3 (\u79D2)" : "High Intensity Window (s)", path: ["fastGate", "groupHighIntensityWindowSec"], min: 10, step: 10 }),
          renderNumField({ label: zh ? "\u7FA4\u9AD8\u5F3A\u89E6\u53D1\u6B21\u6570" : "High Intensity Threshold", path: ["fastGate", "groupHighIntensityThreshold"], min: 1, step: 1 }),
          renderNumField({ label: zh ? "\u7FA4\u9AD8\u5F3A\u89E6\u53D1\u540E\u51B7\u5374 (\u79D2)" : "High Intensity Cooldown (s)", path: ["fastGate", "groupHighIntensityCooldownSec"], min: 10, step: 10 }),
          renderNumField({ label: zh ? "\u51B7\u573A\u53CD\u9988\u7A97\u53E3 (\u79D2)" : "Feedback Window (s)", path: ["fastGate", "groupFeedbackWindowSec"], min: 30, step: 30 }),
          renderNumField({ label: zh ? "\u8FDE\u7EED\u65E0\u89C6\u964D\u6E29\u8F6E\u6570" : "Ignore Cooldown Turns", path: ["fastGate", "groupFeedbackIgnoreTurns"], min: 1, step: 1 }),
          renderNumField({ label: zh ? "\u79C1\u804A\u544A\u522B\u9759\u9ED8\u7A97\u53E3 (\u79D2)" : "Private Closing Window (s)", path: ["fastGate", "privateClosingWindowSec"], min: 0, step: 10 }),
          renderToggle({ label: zh ? "\u542F\u7528\u5171\u4EAB\u9891\u9053\u8BB0\u5FC6\u69FD\u4F4D" : "Enable Shared Channel Memory", path: ["experiment", "channelMemoryEnabled"] }),
          renderNumField({ label: zh ? "\u6BCF\u8F6E\u7528\u6237\u8BB0\u5FC6\u6700\u4F4E\u69FD\u4F4D" : "Min User Slots", path: ["experiment", "minUserSlots"], min: 0, max: 10, step: 1 }),
          renderNumField({ label: zh ? "\u6BCF\u8F6E\u9891\u9053\u8BB0\u5FC6\u6700\u4F4E\u69FD\u4F4D" : "Min Channel Slots", path: ["experiment", "minChannelSlots"], min: 0, max: 10, step: 1 })
        )
      ),
      // Section 5: Cognitive Engine, Privacy & Sidecar
      h(
        "div",
        { className: "dcl-card" },
        h(
          "div",
          { className: "dcl-card-head" },
          h("div", { className: "dcl-card-title" }, zh ? "\u8BA4\u77E5\u5F15\u64CE\u3001\u62A4\u680F\u4E0E\u8FB9\u8F66 (Cognitive & Sidecar)" : "Cognitive Engine, Guardrails & Sidecar"),
          h("div", { className: "dcl-card-desc" }, zh ? "\u8BB0\u5FC6\u68C0\u7D22\u3001\u601D\u7EF4\u94FE\u9884\u7B97\u3001\u9690\u79C1\u9694\u79BB\u4E0E Python \u8FB9\u8F66" : "RSI, recall, privacy & sidecar")
        ),
        h(
          "div",
          { className: "dcl-grid" },
          renderSelectField({
            label: zh ? "\u62A4\u680F\u6A21\u5F0F (guardrailMode)" : "Guardrail Mode",
            path: ["experiment", "guardrailMode"],
            options: [
              { value: "suspended_research", label: "suspended_research (\u81EA\u7136\u62DF\u771F\u5B9E\u9A8C\u6A21\u5F0F)" },
              { value: "compliant_guarded", label: "compliant_guarded (\u5408\u89C4\u9632\u62A4+\u9A9A\u6270\u9636\u68AF)" }
            ]
          }),
          renderToggle({ label: zh ? "\u4E25\u683C\u9690\u79C1\u57DF\u9694\u79BB" : "Strict Privacy Isolation", path: ["experiment", "strictPrivacyIsolation"] }),
          renderSelectField({
            label: zh ? "\u63A8\u7406\u6DF1\u5EA6 (reasoningEffort)" : "Reasoning Effort",
            path: ["experiment", "reasoningEffort"],
            options: [
              { value: "off", label: "off" },
              { value: "low", label: "low" },
              { value: "medium", label: "medium" },
              { value: "high", label: "high" },
              { value: "max", label: "max" }
            ]
          }),
          renderNumField({ label: zh ? "\u9AD8\u601D\u8003 maxTokens \u4E0B\u9650" : "High Thinking Token Floor", path: ["experiment", "highThinkingMaxTokensFloor"], min: 1024, step: 512 }),
          renderSelectField({
            label: zh ? "\u81EA\u6211\u6F14\u5316\u6A21\u5F0F (evolutionMode)" : "Evolution Mode",
            path: ["experiment", "evolutionMode"],
            options: [
              { value: "off", label: "off" },
              { value: "observe", label: "observe" },
              { value: "auto", label: "auto" }
            ]
          }),
          renderSelectField({
            label: "SCP Mode",
            path: ["experiment", "scpMode"],
            options: [
              { value: "off", label: "off" },
              { value: "scp_idiographic", label: "scp_idiographic" },
              { value: "scp_pooled_ablation", label: "scp_pooled_ablation" }
            ]
          }),
          renderSelectField({
            label: "Temporal Mode",
            path: ["experiment", "temporalMode"],
            options: [
              { value: "off", label: "off" },
              { value: "chronos_only", label: "chronos_only" },
              { value: "aion_only", label: "aion_only" },
              { value: "chronos_aion_gated", label: "chronos_aion_gated" }
            ]
          }),
          renderSelectField({
            label: zh ? "\u8BB0\u5FC6\u900F\u660E\u5EA6" : "Transparency Level",
            path: ["experiment", "transparencyLevel"],
            options: [
              { value: "opaque", label: "opaque" },
              { value: "reactive_honest", label: "reactive_honest" },
              { value: "proactive_transparent", label: "proactive_transparent" }
            ]
          }),
          renderSelectField({
            label: "L1 Transport",
            path: ["experiment", "l1Transport"],
            options: [
              { value: "user-state-shift", label: "user-state-shift" },
              { value: "system-in-history-if-supported", label: "system-in-history-if-supported" }
            ]
          }),
          renderSelectField({
            label: "Cue Cleanup",
            path: ["experiment", "cueCleanupMode"],
            options: [
              { value: "cold-boundary", label: "cold-boundary" },
              { value: "every-turn-replace", label: "every-turn-replace" }
            ]
          }),
          renderNumField({ label: zh ? "L1 \u63D0\u793A\u5B57\u7B26\u4E0A\u9650 (maxCueChars)" : "Max Cue Chars", path: ["experiment", "maxCueChars"], min: 120, max: 2e3, step: 20 }),
          renderNumField({ label: zh ? "\u95F2\u7F6E\u6298\u53E0\u5206\u949F\u6570 (idleFoldMinutes)" : "Idle Fold Minutes", path: ["experiment", "idleFoldMinutes"], min: 1, max: 240, step: 1 }),
          renderNumField({ label: "MMR Lambda (0.1~1.0)", path: ["experiment", "mmrLambda"], min: 0.1, max: 1, step: 0.05 }),
          renderToggle({ label: zh ? "\u542F\u7528\u52A8\u6001\u8BB0\u5FC6\u8DEF\u7531\u6743\u91CD" : "Dynamic Route Weighting", path: ["experiment", "dynamicRouteWeighting"] }),
          renderToggle({ label: zh ? "\u8BB0\u5F55\u53EC\u56DE\u8F68\u8FF9 (Recall Trace)" : "Recall Trace Enabled", path: ["experiment", "recallTraceEnabled"] }),
          renderToggle({ label: zh ? "\u542F\u7528 Python \u8BA4\u77E5\u8FB9\u8F66" : "Enable Python Sidecar", path: ["sidecar", "enabled"] }),
          renderNumField({ label: zh ? "\u8FB9\u8F66\u5355\u8F6E\u9884\u7B97 (ms)" : "Sidecar Budget (ms)", path: ["sidecar", "budgetMs"], min: 50, max: 5e3, step: 25 })
        )
      )
    ) : null,
    // Sticky Footer
    h(
      "div",
      { className: "dcl-footer" },
      h(
        "div",
        null,
        statusMsg ? h("span", { className: statusMsg.kind === "ok" ? "dcl-status-ok" : "dcl-status-err" }, statusMsg.text) : h(
          "span",
          { className: "dcl-status-muted" },
          readonly ? zh ? "\u5F53\u524D\u90E8\u7F72\u4E3A\u53EA\u8BFB\u914D\u7F6E\u6A21\u5F0F\u3002" : "Read-only deployment settings." : hasChanges ? zh ? "\u6709\u672A\u4FDD\u5B58\u66F4\u6539\uFF0C\u70B9\u51FB\u53F3\u4FA7\u4FDD\u5B58\u540E\u70ED\u91CD\u8F7D\u3002" : "Unsaved changes pending." : zh ? `\u5DF2\u4E0E DSH \u5B9E\u65F6\u540C\u6B65 (rev ${snapshot.revision ?? "-"})` : `Synced with DSH (rev ${snapshot.revision ?? "-"})`
        )
      ),
      h(
        "div",
        { className: "dcl-inline-row" },
        h("button", {
          type: "button",
          className: "dcl-btn",
          disabled: !hasChanges || saving || readonly,
          onClick: handleDiscard
        }, zh ? "\u653E\u5F03\u66F4\u6539" : "Discard"),
        h("button", {
          type: "button",
          className: "dcl-btn dcl-btn-primary",
          disabled: !hasChanges || saving || readonly,
          onClick: handleSave
        }, saving ? zh ? "\u4FDD\u5B58\u4E2D\u2026" : "Saving\u2026" : zh ? "\u4FDD\u5B58\u8BBE\u7F6E" : "Save")
      )
    )
  );
}
var CompanionSettingsErrorBoundary = class extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }
  render() {
    if (this.state.error) {
      return h(
        "div",
        { className: "dcl-settings-root" },
        h(
          "div",
          { className: "dcl-card" },
          h(
            "div",
            { className: "dcl-card-title" },
            this.props.zh ? "\u966A\u4F34\u5F15\u64CE\u8BBE\u7F6E\u9762\u677F\u6E32\u67D3\u5F02\u5E38" : "Companion Engine Settings Render Error"
          ),
          h("div", { className: "dcl-status-err" }, this.state.error.message)
        )
      );
    }
    return this.props.children ?? null;
  }
};
function apply(ctx) {
  ctx.effect?.(() => installStyles(), "dsh-companion-lab: styles");
  const form = ctx.configForms.get(NAMESPACE);
  const labelGeneral = () => isZhLocale(ctx) ? "\u966A\u4F34\u5F15\u64CE" : "Companion Engine";
  const labelDecision = () => isZhLocale(ctx) ? "\u51B3\u7B56\u6A21\u578B" : "Decision Model";
  const labelEmbeddings = () => isZhLocale(ctx) ? "\u5411\u91CF\u6A21\u578B" : "Embedding Model";
  const renderPage = (page) => (slotProps) => h(
    CompanionSettingsErrorBoundary,
    { zh: isZhLocale(ctx) },
    h(CompanionSettingsPanel, {
      ctx,
      form,
      view: slotProps?.view,
      page
    })
  );
  const renderPluginItem = (slotProps) => {
    if (slotProps?.view === "summary") {
      return isZhLocale(ctx) ? "\u966A\u4F34\u5F15\u64CE\u6838\u5FC3\u914D\u7F6E\uFF1AL0 \u4EBA\u8BBE\u3001\u7FA4\u804A\u95E8\u63A7\u3001\u8BA4\u77E5\u6F14\u5316\uFF0C\u4EE5\u53CA\u72EC\u7ACB\u7684\u51B3\u7B56\u6A21\u578B\u4E0E\u591A\u534F\u8BAE\u5411\u91CF\u5D4C\u5165\u6A21\u578B\u3002" : "Companion Engine settings: L0 persona, group gates, cognitive engine, and standalone Decision & Embedding model pages.";
    }
    return h(
      CompanionSettingsErrorBoundary,
      { zh: isZhLocale(ctx) },
      h(CompanionSettingsPanel, { ctx, form, page: "all" })
    );
  };
  ctx.effect?.(() => {
    const stops = [
      ctx.slots.inject(
        "settings.section",
        () => ctx.slots.register(
          { name: "settings.section", id: NAMESPACE, order: 22, label: labelGeneral },
          renderPage("general")
        )
      ),
      ctx.slots.inject(
        "settings.section",
        () => ctx.slots.register(
          { name: "settings.section", id: DECISION_SECTION_ID, order: 23, label: labelDecision },
          renderPage("decision")
        )
      ),
      ctx.slots.inject(
        "settings.section",
        () => ctx.slots.register(
          { name: "settings.section", id: EMBEDDINGS_SECTION_ID, order: 24, label: labelEmbeddings },
          renderPage("embeddings")
        )
      )
    ];
    return () => {
      for (const stop of stops) {
        if (typeof stop === "function") stop();
      }
    };
  }, "dsh-companion-lab: settings.section");
  ctx.effect?.(
    () => ctx.configForms.whileServed(
      [NAMESPACE],
      () => ctx.slots.inject(
        "plugins.item",
        () => ctx.slots.register(
          {
            name: "plugins.item",
            id: NAMESPACE,
            order: 30,
            label: labelGeneral
          },
          renderPluginItem
        )
      )
    ),
    "dsh-companion-lab: plugins.item"
  );
}

    return module.exports;
  }
});
