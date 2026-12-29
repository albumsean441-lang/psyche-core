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
var React5 = __toESM(require("react"), 1);

// packages/dsh-client/src/review.ts
var React2 = __toESM(require("react"), 1);

// packages/dsh-client/src/contact-audit.ts
var React = __toESM(require("react"), 1);
var h = React.createElement;
var names = {
  observed: "\u4EC5\u89C2\u5BDF",
  dropped: "\u5DF2\u62E6\u622A",
  queued: "\u5DF2\u5165\u961F",
  delivered: "\u786E\u8BA4\u9001\u8FBE",
  pending: "\u7B49\u5F85\u6295\u9012",
  dry_run: "\u8BD5\u8FD0\u884C",
  cancelled: "\u5DF2\u64A4\u9500",
  expired: "\u5DF2\u8FC7\u671F",
  channel_gone: "\u76EE\u6807\u5931\u6548",
  channel_ignored: "\u6E20\u9053\u672A\u6295\u9012",
  unverified: "\u65E0\u6CD5\u786E\u8BA4",
  morning_wake: "\u6668\u95F4\u95EE\u5019",
  floating_meal: "\u996D\u70B9\u5206\u4EAB",
  anniversary: "\u7EAA\u5FF5\u65E5",
  open_followup: "\u7EED\u804A",
  calendar_share: "\u65E5\u7A0B\u5206\u4EAB",
  reminiscence: "\u56DE\u5FC6",
  other: "\u5176\u4ED6",
  research_bypass: "\u7814\u7A76\u6A21\u5F0F\u8DF3\u8FC7\u5BA1\u6838",
  empty: "\u8349\u7A3F\u8FC7\u77ED",
  manipulation: "\u50AC\u4FC3\u56DE\u5E94",
  nagging: "\u65E0\u4F9D\u636E\u7684\u63D0\u9192",
  duplicate: "\u8FD1\u671F\u91CD\u590D",
  rewrite_unsafe: "\u6539\u5199\u672A\u901A\u8FC7",
  judge_parse_error: "\u88C1\u5224\u7ED3\u679C\u65E0\u6548",
  judge_error: "\u88C1\u5224\u4E0D\u53EF\u7528",
  rubric: "\u672C\u5730\u89C4\u5219\u672A\u901A\u8FC7",
  rubric_ok: "\u672C\u5730\u89C4\u5219\u901A\u8FC7",
  llm_judge: "\u6A21\u578B\u5BA1\u6838",
  unknown: "\u5386\u53F2\u5224\u5B9A",
  quiet_hours: "\u5B89\u9759\u65F6\u6BB5",
  role_sleeping: "\u89D2\u8272\u7761\u7720\u4E2D",
  wake_grace_active: "\u521A\u9192\u6765",
  closing_silence_hold: "\u5DF2\u7ED3\u675F\u5BF9\u8BDD",
  post_reply_cooldown: "\u521A\u6536\u5230\u56DE\u590D",
  daily_contact_cap_reached: "\u8FBE\u5230\u5F53\u65E5\u4E0A\u9650",
  unanswered_backoff_cap: "\u6682\u7F13\u7EE7\u7EED\u8054\u7CFB",
  preview_daily_cap: "\u89C2\u5BDF\u5DF2\u8FBE\u6BCF\u65E5\u4E0A\u9650",
  preview_cooldown: "\u89C2\u5BDF\u95F4\u9694\u5185",
  no_new_trigger: "\u6CA1\u6709\u65B0\u89E6\u53D1\u6761\u4EF6",
  observe_mode_would_send: "\u751F\u6210\u4E86\u89C2\u5BDF\u5019\u9009",
  min_gap_not_elapsed: "\u672A\u8FBE\u5230\u6700\u5C0F\u95F4\u9694"
};
function ContactAudit({ view, zh, clock }) {
  const { counts: c, candidates: q, outbox: o } = view;
  const label = (k) => zh ? names[k] ?? "\u5176\u4ED6" : k.replaceAll("_", " ");
  const list = (obj) => Object.entries(obj).filter(([, value]) => value > 0).map(([k, v]) => label(k) + " " + v).join("\u3000");
  const why = clock?.data?.reason?.split("(")[0];
  return h(
    "details",
    { style: { marginBlock: 12, overflowWrap: "anywhere" } },
    h("summary", { style: { cursor: "pointer", fontWeight: 600 } }, zh ? "\u4E3B\u52A8\u8054\u7CFB\u5BA1\u8BA1 \xB7 \u5F85\u9605 " + (q.total - q.reviewed) + " \u6761\uFF0C\u5DF2\u9605 " + q.reviewed + " \u6761" : "Outreach review \xB7 " + (q.total - q.reviewed) + " unread, " + q.reviewed + " reviewed"),
    h("p", null, zh ? "\u5B9A\u65F6\u68C0\u67E5\u53EA\u751F\u6210\u89C2\u5BDF\u5019\u9009\u3002\u5DF2\u9605\u4E0D\u4F1A\u5165\u961F\uFF0C\u8DF3\u8FC7\u5BA1\u6838\u4E0D\u8BA1\u5206\u3002" : "Scheduled checks only produce previews. Reading never queues them. Bypasses are unscored."),
    clock && why && h("p", null, (zh ? "\u6700\u8FD1\u68C0\u67E5 \xB7 " : "Last check \xB7 ") + new Date(clock.at).toLocaleString() + " \xB7 " + label(why)),
    h("strong", null, (zh ? "\u8FD1\u671F\u8349\u7A3F\u5224\u5B9A \xB7 " : "Draft decisions \xB7 ") + view.total),
    h("p", null, list({ observed: c.observed, dropped: c.dropped, queued: c.queued }) || (zh ? "\u6682\u65E0\u8349\u7A3F" : "No drafts")),
    h("p", null, zh ? "\u5176\u4E2D\u8DF3\u8FC7\u5BA1\u6838 " + c.bypassed + " \u6B21\uFF0C\u6539\u5199\u5165\u961F " + c.rewritten + " \u6B21\uFF0C\u5DF2\u6838\u5BF9\u9001\u8FBE " + c.delivered + " \u6B21\u3002" : c.bypassed + " unscored bypasses, " + c.rewritten + " rewrites, " + c.delivered + " verified deliveries."),
    h("strong", null, (zh ? "\u53D1\u4EF6\u7BB1 \xB7 " : "Outbox \xB7 ") + o.total),
    h("p", null, list(o.counts) || (zh ? "\u6682\u65E0\u961F\u5217\u8BB0\u5F55" : "No queued messages")),
    h("p", null, zh ? "\u4E24\u4E2A\u7EDF\u8BA1\u5404\u53D6\u672C\u8303\u56F4\u6700\u8FD1 100 \u6761\u3002\u53D1\u4EF6\u7BB1\u8FD8\u5305\u62EC\u624B\u52A8\u6D4B\u8BD5\u3001\u540E\u53F0\u4EFB\u52A1\u7B49\u6D88\u606F\u3002" : "Each window covers up to 100 records. Outbox includes manual tests and tasks."),
    ...view.items.map((entry, i) => h(
      "div",
      { key: entry.at + i, style: { paddingBlock: 7, borderTop: "1px solid #8884" } },
      h("div", null, new Date(entry.at).toLocaleString() + " \xB7 " + label(entry.trigger)),
      h("div", null, [
        label(entry.category) + (entry.score == null ? "" : " " + entry.score + "/100"),
        entry.rewritten ? zh ? "\u6539\u5199\u5165\u961F" : "Rewritten" : label(entry.decision),
        entry.result && label(entry.result)
      ].filter(Boolean).join(" \xB7 "))
    ))
  );
}

// packages/dsh-client/src/review.ts
var h2 = React2.createElement;
var labels = {
  contact: "\u4E3B\u52A8\u8054\u7CFB",
  relationship: "\u5173\u7CFB\u7EA6\u5B9A",
  diary: "\u6A21\u62DF\u65E5\u8BB0",
  dream: "\u6A21\u62DF\u68A6\u5883",
  anniversary: "\u7EAA\u5FF5\u65E5\u7EBF\u7D22",
  skill: "\u6280\u80FD\u8349\u7A3F",
  model: "\u4E2A\u4EBA\u6A21\u578B",
  concept: "\u6982\u5FF5",
  rsi: "RSI \u79BB\u7EBF\u56DE\u653E",
  persona: "L0 \u4EBA\u683C\u8349\u7A3F"
};
function ReviewPanel({ zh, disabled }) {
  const [view, setView] = React2.useState();
  const [busy, setBusy] = React2.useState(false);
  const [error, setError] = React2.useState(false);
  const [offset, setOffset] = React2.useState(0);
  const [scope, select] = React2.useState("");
  const [open, toggle] = React2.useState(false);
  const self = view?.scopes.find((s) => s.key === view.scope)?.audience === "role_self";
  async function sync(key = scope, skip = offset, action, id, extra) {
    if (busy || action && disabled) return;
    setBusy(true);
    setError(false);
    try {
      const res = await fetch("/api/companion/review?scope=" + encodeURIComponent(key) + "&offset=" + skip, {
        cache: "no-store",
        credentials: "same-origin",
        ...action ? { method: "POST", headers: {
          "X-Psyche-Settings": "1",
          "Content-Type": "application/json"
        }, body: JSON.stringify({ action, id, ...extra }) } : {}
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      select(data.scope ?? "");
      setView(data);
      setOffset(skip);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const button = (label, fn, write = false) => h2("button", {
    type: "button",
    className: "dcl-btn",
    disabled: busy || write && disabled,
    onClick: fn
  }, label);
  const row = (...children) => h2("div", { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBlock: 10 } }, ...children);
  const pretty = (obj) => h2("pre", { style: { whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 310, overflowY: "auto" } }, JSON.stringify(obj, null, 2));
  const calendar = () => h2("form", { onSubmit: (event) => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const iso = (k) => new Date(String(f.get(k))).toISOString();
    void sync(scope, 0, "calendar", void 0, { title: f.get("title"), start: iso("start"), end: iso("end") });
  } }, row(
    h2("input", { required: true, name: "title", maxLength: 64, placeholder: zh ? "\u89D2\u8272\u516C\u5171\u65E5\u7A0B" : "Public role event" }),
    ...["start", "end"].map((name2) => h2("input", { key: name2, type: "datetime-local", required: true, name: name2, "aria-label": name2 })),
    h2("button", { type: "submit", className: "dcl-btn", disabled: busy || disabled }, zh ? "\u52A0\u5165\u65E5\u7A0B" : "Schedule")
  ));
  return h2(
    "section",
    { className: "dcl-card" },
    row(
      h2("strong", null, zh ? "\u8FD0\u884C\u89C2\u5BDF\u4E0E\u5019\u9009\u5BA1\u6838" : "Observations and review"),
      button(open ? zh ? "\u6536\u8D77" : "Close" : zh ? "\u67E5\u770B" : "Open", () => {
        toggle(!open);
        if (!open) void sync();
      })
    ),
    open && h2(
      React2.Fragment,
      null,
      h2("p", null, zh ? "\u5019\u9009\u4FDD\u7559 30 \u5929\u3002\u6807\u8BB0\u5DF2\u9605\u4E0D\u4F1A\u53D1\u9001\u6D88\u606F\u3001\u6CE8\u518C\u6280\u80FD\u6216\u5E94\u7528\u7B56\u7565\u3002" : "Kept for 30 days. Review never sends, registers skills or applies policies."),
      error && h2("p", { role: "alert" }, zh ? "\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5\u3002" : "Failed. Refresh and retry."),
      row(h2(
        "select",
        { value: scope, disabled: busy, onChange: (ev) => void sync(ev.target.value, 0) },
        view?.scopes.map((s) => h2("option", { key: s.key, value: s.key }, s.role + " \xB7 " + s.audience))
      ), button(zh ? "\u5237\u65B0" : "Refresh", () => void sync())),
      view?.counts && row(zh ? "\u8FD1 24 \u5C0F\u65F6\u751F\u6210 " + view.counts.generated + " \u6B21\uFF0C\u4F9B\u5E94\u5546\u7528\u91CF " + (view.counts.reported || 0) + " \u6B21\uFF0C\u5E26\u51B3\u65AD\u5206\u6570 " + view.counts.scored + " \u6B21\u3002" : "Generated in 24 h \xB7 " + view.counts.generated),
      view?.contact && h2(ContactAudit, { key: view.scope, zh, view: view.contact, clock: view.stats.find((s) => s.name === "contact") }),
      view?.scope && h2(
        "details",
        null,
        h2("summary", null, zh ? "\u56DE\u6267\u3001\u7B97\u6CD5\u7ED3\u679C\u4E0E\u89D2\u8272\u4EFB\u52A1\u7528\u91CF" : "Outcomes, observations and role usage"),
        pretty({ outcomes: view.outcomes, observation: view.stats, roleCosts: view.costs })
      ),
      self && h2(
        "details",
        null,
        h2("summary", null, zh ? "\u89D2\u8272\u65E5\u7A0B\u4E0E\u6CBB\u7406\u5FEB\u7167" : "Schedule and governance"),
        h2("p", null, zh ? "\u89D2\u8272\u65E5\u7A0B\u5BF9\u8FD9\u4E2A\u89D2\u8272\u7684\u6240\u6709\u4F1A\u8BDD\u751F\u6548\uFF0C\u8BF7\u52FF\u586B\u5199\u4E2A\u4EBA\u4FE1\u606F\u3002" : "Public to all conversations of this role."),
        calendar(),
        view?.calendar.map((c) => h2("div", { key: c.itemId }, row(
          c.title,
          new Date(c.startAt).toLocaleString(),
          new Date(c.endAt).toLocaleString(),
          button(zh ? "\u53D6\u6D88" : "Cancel", () => void sync(scope, 0, "cancel", c.itemId), true)
        ))),
        view?.theta && pretty(view.theta),
        view?.theta && !view.theta.user_disclosed_at && button(zh ? "\u767B\u8BB0\u672C\u6B21\u5DF2\u62AB\u9732" : "Record disclosure", () => {
          if (window.confirm(zh ? "\u4EC5\u5728\u5DF2\u5B9E\u9645\u5411\u7528\u6237\u62AB\u9732\u6B64\u5FEB\u7167\u65F6\u786E\u8BA4\u3002\u6B64\u64CD\u4F5C\u4F1A\u5199\u5165\u62AB\u9732\u65F6\u95F4\u3002" : "Confirm actual disclosure to the user?"))
            void sync(scope, 0, "disclosed", view.theta?.theta_hash);
        }, true)
      ),
      view && !view.items.length && h2("p", null, zh ? "\u5F53\u524D\u8303\u56F4\u8FD8\u6CA1\u6709\u5019\u9009\u3002" : "No candidates in this scope."),
      view?.items.map((item) => h2(
        "details",
        { key: item.id, style: { marginBlock: 10 } },
        h2(
          "summary",
          null,
          (item.reviewed_at ? "\u2713 " : "") + (zh ? labels[item.kind] ?? item.kind : item.kind) + " \xB7 " + new Date(item.created_at).toLocaleString()
        ),
        pretty({ person: item.person_id, content: JSON.parse(item.body) }),
        row(
          !item.reviewed_at && button(zh ? "\u6807\u8BB0\u5DF2\u9605" : "Mark reviewed", () => void sync(scope, 0, "review", item.id), true),
          button(zh ? "\u5220\u9664\u5019\u9009" : "Delete", () => {
            if (window.confirm(zh ? "\u5220\u9664\u8FD9\u6761\u5019\u9009\uFF1F" : "Delete this candidate?")) void sync(scope, 0, "delete", item.id);
          }, true)
        )
      )),
      row(offset > 0 && button(zh ? "\u4E0A\u4E00\u9875" : "Previous", () => void sync(scope, offset - 10)), view?.more && button(zh ? "\u4E0B\u4E00\u9875" : "Next", () => void sync(scope, offset + 10)))
    )
  );
}

// packages/dsh-client/src/group-expression.ts
var React3 = __toESM(require("react"), 1);
var h3 = React3.createElement;
function ExpressionPanel({ zh, disabled }) {
  const [rooms, setRooms] = React3.useState([]);
  const [busy, setBusy] = React3.useState(false);
  const [error, setError] = React3.useState(false);
  const [selected, select] = React3.useState("");
  const row = rooms.find((r) => r.key === selected) ?? rooms[0];
  async function sync(action2, id, signal) {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch("/api/companion/group-expression", {
        credentials: "same-origin",
        cache: "no-store",
        signal,
        ...action2 ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Psyche-Settings": "1" },
          body: JSON.stringify({ key: row.key, action: action2, id })
        } : {}
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!Array.isArray(data?.rooms)) throw new Error();
      if (!signal?.aborted) setRooms(data.rooms);
    } catch {
      if (!signal?.aborted) setError(true);
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }
  React3.useEffect(() => {
    const controller = new AbortController();
    void sync(void 0, void 0, controller.signal);
    return () => controller.abort();
  }, []);
  const action = (label, act, id) => h3("button", {
    type: "button",
    className: "dcl-btn",
    disabled: busy || !!act && disabled,
    onClick: () => {
      if (act !== "clear" || window.confirm(zh ? "\u5173\u95ED\u672C\u7FA4\u5B66\u4E60\u5E76\u6E05\u9664\u672C\u7FA4\u7684\u8868\u8FBE\u8BB0\u5F55\uFF1F" : "Disable and erase learned expressions for this group?")) void sync(act, id);
    }
  }, label);
  const line = (...children) => h3("div", {
    style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBlock: "8px" }
  }, ...children);
  const note = (text) => h3("div", { className: "dcl-card-desc" }, text);
  return h3(
    "section",
    { className: "dcl-card" },
    line(h3("strong", null, zh ? "\u7FA4\u804A\u8868\u8FBE\u5B66\u4E60" : "Group language learning"), action(zh ? "\u5237\u65B0" : "Refresh")),
    note(zh ? "\u6BCF\u7FA4\u5355\u72EC\u5F00\u542F\uFF0C\u64CD\u4F5C\u7ACB\u5373\u751F\u6548\u3002\u5B66\u4E60\u53E5\u5F0F\u3001\u505C\u987F\u548C\u7FA4\u53CB\u63A5\u8BDD\u7684\u8282\u594F\u3002\u76F8\u90BB\u53D1\u8A00\u4EC5\u4F5C\u7EBF\u7D22\uFF0C\u539F\u53E5\u4E0D\u5199\u8FDB\u5B66\u4E60\u8BB0\u5F55\u3002\u8BED\u6C14\u53CD\u9988\u6216\u654F\u611F\u8BDD\u9898\u6682\u505C\u8BD5\u7528\u3002" : "Changes take effect immediately. Learn phrasing, pauses and tone from new messages in this group. No raw examples are stored."),
    error ? h3("div", { role: "alert" }, zh ? "\u64CD\u4F5C\u672A\u5B8C\u6210\uFF0C\u8BF7\u5237\u65B0\u7FA4\u5217\u8868\u3002" : "Action failed. Refresh the groups.") : !rooms.length && note(busy ? "\u2026" : zh ? "\u5C1A\u65E0\u5DF2\u5173\u8054 Core \u4F1A\u8BDD\u7684 QQ \u7FA4\u3002" : "No linked QQ groups."),
    row && h3(
      React3.Fragment,
      null,
      line(
        h3(
          "select",
          {
            className: "dcl-select",
            value: row.key,
            disabled: busy,
            "aria-label": zh ? "\u9009\u62E9\u8868\u8FBE\u5B66\u4E60\u7FA4" : "Select a group",
            onChange: (e) => select(e.target.value)
          },
          rooms.map((r) => h3(
            "option",
            { key: r.key, value: r.key },
            (r.enabled ? zh ? "\u5DF2\u5F00\u542F \xB7 " : "On \xB7 " : zh ? "\u5173\u95ED \xB7 " : "Off \xB7 ") + r.title
          ))
        ),
        row.enabled ? action(zh ? "\u6682\u505C\u5B66\u4E60\u4E0E\u8BD5\u7528" : "Pause", "pause") : action(zh ? "\u5F00\u542F\u672C\u7FA4\u5B66\u4E60" : "Enable", "enable"),
        (row.enabled || row.features.length > 0) && action(zh ? "\u5173\u95ED\u5E76\u6E05\u9664" : "Disable and clear", "clear")
      ),
      !row.live && note(zh ? "\u5F53\u524D\u7ED1\u5B9A\u672A\u540C\u6B65\u6216\u5904\u4E8E\u8BD5\u8FD0\u884C\uFF0C\u6682\u4E0D\u5B66\u4E60\u6216\u8BD5\u7528\u3002" : "Learning paused while offline or in dry run."),
      note(zh ? "30 \u5929\u5185\u81F3\u5C11 3 \u4EBA\u30015 \u6B21\u793A\u8303\u30014 \u79CD\u8BF4\u6CD5\uFF0C\u8DE8\u5EA6\u81F3\u5C11 10 \u5206\u949F\u3002\u6BCF 12 \u6B21\u5408\u9002\u7684\u56DE\u590D\u673A\u4F1A\u6700\u591A\u8BD5\u4E00\u6B21\uFF0C\u6BCF\u7FA4\u95F4\u9694\u81F3\u5C11 6 \u5C0F\u65F6\u3002" : "Requires 3 people, 5 examples and 4 variants spanning 10 minutes in 30 days. At most one trial per 12 eligible turns and 6 hours."),
      row.needsReconfirm && note(zh ? "\u7FA4\u4F1A\u8BDD\u6216\u673A\u5668\u4EBA\u5DF2\u66F4\u6362\u3002\u8BF7\u6838\u5BF9\u540E\u91CD\u65B0\u5F00\u542F\uFF0C\u65E7\u4F1A\u8BDD\u793A\u8303\u4E0D\u4F1A\u7EE7\u627F\u3002" : "Binding changed. Confirm the new session to restart learning."),
      row.enabled && !row.features.length && note(zh ? "\u7B49\u5F85\u672C\u7FA4\u7684\u65B0\u793A\u8303\u3002" : "Waiting for examples."),
      row.features.map((f) => h3(
        "div",
        { key: f.id, style: { borderTop: "1px solid #8884", paddingBlock: "8px" } },
        line(
          h3("strong", null, f.state === "stopped" ? zh ? "\u5DF2\u505C\u7528" : "Stopped" : f.state === "ready" ? zh ? "\u8FBE\u5230\u8BD5\u7528\u95E8\u69DB" : "Eligible" : zh ? "\u89C2\u5BDF\u4E2D" : "Observing"),
          f.fromPair && h3("span", { className: "dcl-card-desc" }, zh ? "\u63A5\u8BDD\u65B9\u5F0F" : "Response style"),
          f.guide,
          f.state !== "stopped" && action(zh ? "\u505C\u7528\u6B64\u8868\u8FBE" : "Stop", "stop", f.id)
        ),
        note(zh ? f.speakers + " \u4EBA \xB7 " + f.examples + " \u6B21\u793A\u8303 \xB7 \u63D0\u793A\u8BD5\u7528 " + f.trials + " \u6B21 \xB7 \u5339\u914D\u4E14\u5B8C\u6574\u6295\u9012 " + f.used + " \u6B21 \xB7 \u6B63\u53CD\u9988 " + f.positive + " \u6B21" : f.speakers + " people \xB7 " + f.examples + " examples \xB7 " + f.trials + " suggestions \xB7 " + f.used + " matched deliveries \xB7 " + f.positive + " positive")
      ))
    )
  );
}

// packages/dsh-client/src/tool-access.ts
var React4 = __toESM(require("react"), 1);

// packages/protocol/src/tool-access.ts
var conversations = ["group", "private", "owner"];
function readToolRules(value) {
  if (!Array.isArray(value)) return [];
  const rules = [];
  for (const item of value) {
    if (!item || typeof item.name !== "string" || !item.name || !conversations.includes(item.scope)) continue;
    rules.push({
      name: item.name,
      scope: item.scope,
      mode: item.mode === "allow" ? "allow" : "deny",
      fingerprint: typeof item.fingerprint === "string" ? item.fingerprint : ""
    });
  }
  return rules;
}
function toolDecision(assessment, rules) {
  if (!rules.length) return assessment.automatic ? "auto-allow" : "auto-deny";
  if (rules.some((r) => r.mode !== "allow")) return "deny";
  if (!assessment.fingerprint || rules.some((r) => r.fingerprint !== assessment.fingerprint)) return "stale";
  return "allow";
}

// packages/dsh-client/src/tool-access.ts
var h4 = React4.createElement;
function ToolAccessPanel({ zh, value, disabled, onChange }) {
  const [catalog, setCatalog] = React4.useState();
  const [status, setStatus] = React4.useState("loading");
  const [epoch, setEpoch] = React4.useState(0);
  const [query, setQuery] = React4.useState("");
  const [onlyOverrides, setOnlyOverrides] = React4.useState(false);
  React4.useEffect(() => {
    const controller = new AbortController();
    setStatus("loading");
    void fetch("/api/companion/tool-access", {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal
    }).then(async (response) => {
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!Array.isArray(result?.tools) || !Array.isArray(result?.unavailable)) throw new Error();
      if (!controller.signal.aborted) {
        setCatalog(result);
        setStatus("ready");
      }
    }).catch(() => {
      if (!controller.signal.aborted) setStatus("error");
    });
    return () => controller.abort();
  }, [epoch]);
  const rules = readToolRules(value);
  const labels2 = zh ? { group: "\u7FA4\u804A", private: "\u666E\u901A\u79C1\u804A", owner: "\u4E3B\u4EBA\u79C1\u804A" } : { group: "Groups", private: "Other DMs", owner: "Owner DMs" };
  const reasons = zh ? {
    utility: "\u5185\u7F6E\u8BA1\u7B97 \xB7 \u53EA\u5904\u7406\u4F20\u5165\u7684\u6570\u503C\u6216\u65E5\u671F",
    social: "\u5185\u7F6E\u7FA4\u804A\u9759\u9ED8\u51B3\u7B56",
    memory: "\u5185\u7F6E\u8BB0\u5FC6\u4E0E\u753B\u50CF \xB7 \u4FDD\u7559\u4F1A\u8BDD\u9694\u79BB",
    code: "\u53EF\u80FD\u8FD0\u884C\u4EE3\u7801\u6216\u64CD\u4F5C\u7EC8\u7AEF",
    network: "\u53EF\u80FD\u5411\u5916\u90E8\u670D\u52A1\u53D1\u9001\u6570\u636E",
    files: "\u53EF\u80FD\u8BBF\u95EE\u6587\u4EF6\u6216\u5DE5\u4F5C\u533A",
    delegation: "\u53EF\u80FD\u521B\u5EFA\u4EFB\u52A1\u6216\u59D4\u6D3E\u6267\u884C",
    skill: "\u53EF\u80FD\u52A0\u8F7D\u6307\u4EE4\u3001\u8BFB\u53D6\u6587\u4EF6\u6216\u8FD0\u884C\u6280\u80FD",
    external: "\u5916\u90E8\u5DE5\u5177 \xB7 \u6743\u9650\u8303\u56F4\u672A\u786E\u8BA4"
  } : {
    utility: "Built-in calculation on supplied values",
    social: "Built-in group silence decision",
    memory: "Scoped memory and profiles",
    code: "May execute code or shell commands",
    network: "May send data externally",
    files: "May access files or workspace",
    delegation: "May delegate or start tasks",
    skill: "May load instructions, access files or execute skills",
    external: "External tool with unverified permissions"
  };
  const names2 = new Map(catalog?.tools.map((t) => [t.name, t.scopes]));
  const utilityLabels = /* @__PURE__ */ new Map([
    ["psyche_calculate", zh ? "\u56DB\u5219\u8FD0\u7B97" : "Arithmetic"],
    ["psyche_convert", zh ? "\u5355\u4F4D\u6362\u7B97" : "Unit conversion"],
    ["psyche_days", zh ? "\u65E5\u671F\u95F4\u9694" : "Calendar days"],
    ["psyche_dice", zh ? "\u63B7\u9AB0\u5B50" : "Dice"],
    ["psyche_probability", zh ? "\u72EC\u7ACB\u8BD5\u9A8C\u4E2D\u81F3\u5C11\u6210\u529F\u4E00\u6B21\u7684\u6982\u7387" : "At least one success"]
  ]);
  const explain = (name2, assessment) => assessment.kind === "utility" ? utilityLabels.get(name2) ?? reasons.utility : reasons[assessment.kind];
  for (const rule of rules) if (!names2.has(rule.name)) names2.set(rule.name, {});
  const edit = (name2, scope, mode, assessment) => {
    if (disabled || status !== "ready") return;
    const next = rules.filter((r) => r.name !== name2 || r.scope !== scope);
    if (mode === "allow" || mode === "deny") {
      if (mode === "allow" && !assessment?.fingerprint) return;
      next.push({ name: name2, scope, mode, fingerprint: assessment?.fingerprint ?? "" });
    }
    onChange(next);
  };
  const cell = (name2, scope, assessment) => {
    const selected = rules.filter((r) => r.scope === scope && r.name === name2);
    const missing = catalog?.unavailable.includes(scope);
    const state = assessment ? toolDecision(assessment, selected) : void 0;
    const pending = state === "stale";
    const mode = pending ? "stale" : selected.some((r) => r.mode === "deny") ? "deny" : selected[0]?.mode ?? "auto";
    const auto = assessment?.automatic ? zh ? "\u81EA\u52A8 \xB7 \u5141\u8BB8" : "Auto \xB7 allow" : zh ? "\u81EA\u52A8 \xB7 \u7981\u6B62" : "Auto \xB7 deny";
    return h4(
      "div",
      { key: scope, className: "dcl-tool-cell" },
      h4("span", { className: "dcl-tool-mobile" }, labels2[scope]),
      !assessment && !selected.length ? h4("span", { className: "dcl-hint" }, missing ? zh ? "\u9884\u8BBE\u4E0D\u53EF\u7528" : "Unavailable" : zh ? "\u672A\u6302\u8F7D" : "Not mounted") : h4(
        "div",
        null,
        h4(
          "select",
          {
            className: "dcl-select",
            value: mode,
            "aria-label": name2 + " \xB7 " + labels2[scope],
            disabled: disabled || status !== "ready",
            onChange: (e) => edit(name2, scope, e.target.value, assessment)
          },
          h4("option", { value: "auto" }, assessment ? auto : zh ? "\u6E05\u9664\u8BBE\u7F6E" : "Clear rule"),
          pending ? h4("option", { value: "stale", disabled: true }, zh ? "\u5DF2\u53D8\u66F4 \xB7 \u6682\u505C" : "Changed \xB7 paused") : null,
          h4("option", { value: "allow", disabled: !assessment?.fingerprint }, zh ? "\u5141\u8BB8" : "Allow"),
          h4("option", { value: "deny" }, zh ? "\u7981\u6B62" : "Deny")
        ),
        !assessment ? h4("span", { className: "dcl-hint" }, zh ? "\u5F53\u524D\u4E0D\u53EF\u7528" : "Unavailable") : pending ? h4("span", { className: "dcl-status-err" }, zh ? "\u8BF7\u91CD\u65B0\u5BA1\u6838" : "Review again") : mode === "allow" && !assessment.automatic ? h4("span", { className: "dcl-hint" }, zh ? "\u5DF2\u8986\u76D6\u81EA\u52A8\u7981\u6B62" : "Overrides denial") : null
      )
    );
  };
  const rows = [...names2].filter(([name2, scopes]) => (!onlyOverrides || rules.some((rule) => rule.name === name2)) && [name2, ...Object.values(scopes).map((a) => explain(name2, a))].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return h4(
    "div",
    { className: "dcl-card dcl-tools" },
    h4(
      "div",
      { className: "dcl-card-head" },
      h4("div", { className: "dcl-card-title" }, zh ? "\u966A\u4F34\u5DE5\u5177\u6743\u9650" : "Companion tool permissions"),
      h4("button", {
        type: "button",
        className: "dcl-btn dcl-btn-mini",
        disabled: status === "loading",
        onClick: () => setEpoch((n) => n + 1)
      }, zh ? "\u5237\u65B0 DSH \u5DE5\u5177" : "Refresh DSH tools")
    ),
    h4("div", { className: "dcl-card-desc" }, zh ? "\u4EC5\u7BA1\u7406 IM \u4F1A\u8BDD\u3002\u81EA\u52A8\u6A21\u5F0F\u5141\u8BB8\u5185\u7F6E\u8BA1\u7B97\u3001\u8BB0\u5FC6\u548C\u9759\u9ED8\u3002\u4EC5\u5DF2\u786E\u8BA4\u7684\u4E3B\u4EBA\u79C1\u804A\u989D\u5916\u5141\u8BB8\u540E\u53F0\u6D3E\u5355\u548C\u5DF2\u9A8C\u8BC1\u6280\u80FD\u3002\u4EBA\u5DE5\u8BBE\u7F6E\u4F18\u5148\uFF0C\u4ECD\u53D7 DSH \u6302\u8F7D\u548C\u5BA1\u6279\u9650\u5236\u3002" : "IM only. Automatic mode permits local utilities, memory and silence controls. Only confirmed owner DMs also get task dispatch and verified skills. Overrides still require DSH availability and approval."),
    h4("div", { className: "dcl-banner" }, zh ? "\u5916\u90E8\u5DE5\u5177\u53EF\u80FD\u8BFB\u5199\u670D\u52A1\u5668\u6216\u53D1\u9001\u804A\u5929\u5185\u5BB9\u3002\u786E\u8BA4\u6765\u6E90\u548C\u7528\u9014\u540E\u518D\u5141\u8BB8\u3002\u5DE5\u5177\u5B9A\u4E49\u53D8\u5316\u65F6\uFF0C\u65E7\u6388\u6743\u4F1A\u6682\u505C\uFF0C\u7981\u6B62\u9879\u7EE7\u7EED\u751F\u6548\u3002" : "External tools may access server files or send chat content. Check their source before granting access. Changes to the definition pause grants and keep denials."),
    status !== "ready" ? h4("div", { role: "status" }, status === "loading" ? zh ? "\u6B63\u5728\u8BFB\u53D6 DSH \u9884\u8BBE\u2026" : "Reading DSH presets\u2026" : zh ? "\u5DE5\u5177\u76EE\u5F55\u8BFB\u53D6\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5 DSH \u767B\u5F55\u72B6\u6001\u5E76\u5237\u65B0\u3002" : "Catalog unavailable. Check your DSH session and refresh.") : null,
    catalog?.unavailable.length ? h4(
      "div",
      { className: "dcl-status-err" },
      (zh ? "\u65E0\u6CD5\u8BFB\u53D6\u9884\u8BBE \xB7 " : "Unavailable presets \xB7 ") + catalog.unavailable.map((s) => labels2[s]).join(" / ")
    ) : null,
    h4(
      "div",
      { className: "dcl-inline-row" },
      h4("input", {
        className: "dcl-input",
        style: { flex: "1 1 150px" },
        type: "search",
        value: query,
        placeholder: zh ? "\u641C\u7D22\u5DE5\u5177\u540D\u79F0\u6216\u7528\u9014" : "Search name or purpose",
        "aria-label": zh ? "\u641C\u7D22\u5DE5\u5177" : "Search tools",
        onChange: (e) => setQuery(e.target.value)
      }),
      h4(
        "label",
        null,
        h4("input", { type: "checkbox", checked: onlyOverrides, onChange: () => setOnlyOverrides((v) => !v) }),
        zh ? " \u4EC5\u770B\u4EBA\u5DE5\u8BBE\u7F6E" : " Overrides only"
      )
    ),
    h4(
      "div",
      { className: "dcl-tool-row dcl-tool-head" },
      h4("strong", null, zh ? "\u540D\u79F0\u4E0E\u8BC4\u4F30\u4F9D\u636E" : "Name and assessment"),
      ...conversations.map((s) => h4("strong", { key: s }, labels2[s]))
    ),
    ...rows.map(([name2, scopes]) => h4(
      "div",
      { className: "dcl-tool-row", key: name2 },
      h4(
        "div",
        null,
        h4("code", null, name2),
        h4("div", { className: "dcl-hint" }, [...new Set(Object.values(scopes).map((a) => explain(name2, a)))].join(" / "))
      ),
      ...conversations.map((scope) => cell(name2, scope, scopes[scope]))
    )),
    status === "ready" && !rows.length ? h4(
      "div",
      { className: "dcl-hint" },
      zh ? "\u6CA1\u6709\u7B26\u5408\u6761\u4EF6\u7684\u5DE5\u5177\u3002" : "No matching tools."
    ) : null
  );
}

// packages/dsh-client/src/index.ts
var h5 = React5.createElement;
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
  if (["tools", "all", "general"].includes(params.page)) activePaths.push(["toolAccess"]);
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
  const [snapshot, setSnapshot] = React5.useState(() => form.getSnapshot());
  const [draft, setDraft] = React5.useState(() => cloneJson(form.getSnapshot().value ?? {}));
  const [dirty, setDirty] = React5.useState(false);
  const [saving, setSaving] = React5.useState(false);
  const [statusMsg, setStatusMsg] = React5.useState(null);
  const [decisionApiKeyInput, setDecisionApiKeyInput] = React5.useState("");
  const [embeddingsApiKeyInput, setEmbeddingsApiKeyInput] = React5.useState("");
  const [clearDecisionApiKey, setClearDecisionApiKey] = React5.useState(false);
  const [clearEmbeddingsApiKey, setClearEmbeddingsApiKey] = React5.useState(false);
  const [catalogChoices, setCatalogChoices] = React5.useState([]);
  const [utterancesText, setUtterancesText] = React5.useState("");
  const [activeTab, setActiveTab] = React5.useState("general");
  const [showTools, setShowTools] = React5.useState(false);
  const activePage = pageMode === "all" ? activeTab : pageMode;
  React5.useEffect(() => {
    const syncFromForm = () => {
      const nextSnap = form.getSnapshot();
      if (!dirty || nextSnap.status !== "ready" || !nextSnap.writable) setSnapshot(nextSnap);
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
  React5.useEffect(() => {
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
    return h5(
      "div",
      { className: "dcl-settings-root" },
      h5("div", { className: "dcl-card" }, zh ? "\u6B63\u5728\u52A0\u8F7D\u966A\u4F34\u5F15\u64CE\u8BBE\u7F6E\u2026" : "Loading companion engine settings\u2026")
    );
  }
  if (snapshot.status === "unavailable") {
    return h5(
      "div",
      { className: "dcl-settings-root" },
      h5(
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
    const latest = form.getSnapshot();
    setSnapshot(latest);
    const cloned = cloneJson(latest.value ?? {});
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
    return h5(
      "div",
      { className: opts.full ? "dcl-field dcl-field-full" : "dcl-field" },
      h5("label", { className: "dcl-label" }, opts.label),
      h5("input", {
        className: "dcl-input",
        type: "text",
        disabled: readonly,
        value: val,
        placeholder: opts.placeholder ?? "",
        onChange: (e) => updatePath(opts.path, e.target.value)
      }),
      opts.hint ? h5("div", { className: "dcl-hint" }, opts.hint) : null
    );
  };
  const renderNumField = (opts) => {
    const raw = getNested(draft, opts.path, "");
    return h5(
      "div",
      { className: "dcl-field" },
      h5("label", { className: "dcl-label" }, opts.label),
      h5("input", {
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
      opts.hint ? h5("div", { className: "dcl-hint" }, opts.hint) : null
    );
  };
  const renderSelectField = (opts) => {
    const val = String(getNested(draft, opts.path, opts.options[0]?.value ?? "") ?? "");
    return h5(
      "div",
      { className: "dcl-field" },
      h5("label", { className: "dcl-label" }, opts.label),
      h5(
        "select",
        {
          className: "dcl-select",
          disabled: readonly,
          value: val,
          onChange: (e) => updatePath(opts.path, e.target.value)
        },
        opts.options.map((opt) => h5("option", { key: opt.value, value: opt.value }, opt.label))
      ),
      opts.hint ? h5("div", { className: "dcl-hint" }, opts.hint) : null
    );
  };
  const renderToggle = (opts) => {
    const checked = Boolean(getNested(draft, opts.path, false));
    return h5(
      "div",
      { className: "dcl-field dcl-field-full" },
      h5(
        "label",
        { className: "dcl-toggle-row" },
        h5(
          "div",
          null,
          h5("div", { style: { fontWeight: 500, fontSize: "12px" } }, opts.label),
          opts.hint ? h5("div", { className: "dcl-hint" }, opts.hint) : null
        ),
        h5("input", {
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
    return h5(
      "div",
      { className: "dcl-field dcl-field-full" },
      h5("label", { className: "dcl-label" }, label),
      h5(
        "select",
        {
          className: "dcl-select",
          disabled: readonly,
          value: hasCur ? curEncoded : "",
          onChange: (e) => applyCatalogChoice(targetPrefix, e.target.value)
        },
        h5("option", { value: "" }, zh ? "\u2014 \u4ECE DSH \u5DF2\u914D\u7F6E\u6A21\u578B\u4E2D\u5FEB\u901F\u586B\u5145 (\u53EF\u9009) \u2014" : "\u2014 Quick-pick from DSH model catalog \u2014"),
        catalogChoices.map(
          (c) => h5("option", { key: `${c.provider}::${c.model}`, value: `${c.provider}::${c.model}` }, c.label)
        )
      )
    );
  };
  const hasChanges = dirty || clearDecisionApiKey || clearEmbeddingsApiKey || decisionApiKeyInput.trim().length > 0 || embeddingsApiKeyInput.trim().length > 0;
  const selectedEmbProtocol = String(getNested(draft, ["embeddings", "protocol"], "auto") ?? "auto");
  const embUrlPlaceholder = selectedEmbProtocol === "ollama" ? "http://127.0.0.1:11434" : selectedEmbProtocol === "gemini" ? "https://generativelanguage.googleapis.com/v1beta" : selectedEmbProtocol === "dashscope" ? "https://dashscope.aliyuncs.com" : selectedEmbProtocol === "cohere" ? "https://api.cohere.com/v2" : "https://api.openai.com/v1";
  const selectedDecisionBackend = String(getNested(draft, ["decision", "backend"], "dsh_llm") ?? "dsh_llm");
  const decisionEndpointPlaceholder = selectedDecisionBackend === "ollama" ? "http://127.0.0.1:11434" : selectedDecisionBackend === "openai_chat" ? "https://api.openai.com/v1" : "https://your-classifier-host/v1/score (Laya / JEV / Rerank)";
  return h5(
    "div",
    { className: "dcl-settings-root" },
    pageMode === "all" ? h5(
      "div",
      { className: "dcl-tabs" },
      h5("button", {
        type: "button",
        className: `dcl-tab ${activePage === "general" ? "dcl-tab-active" : ""}`,
        onClick: () => setActiveTab("general")
      }, zh ? "\u6838\u5FC3\u4E0E\u4EBA\u8BBE" : "Core & Persona"),
      h5("button", {
        type: "button",
        className: `dcl-tab ${activePage === "decision" ? "dcl-tab-active" : ""}`,
        onClick: () => setActiveTab("decision")
      }, zh ? "\u51B3\u7B56\u6A21\u578B (\u72EC\u7ACB\u76F4\u8FDE)" : "Decision Model"),
      h5("button", {
        type: "button",
        className: `dcl-tab ${activePage === "embeddings" ? "dcl-tab-active" : ""}`,
        onClick: () => setActiveTab("embeddings")
      }, zh ? "\u5411\u91CF\u6A21\u578B (\u72EC\u7ACB\u76F4\u8FDE)" : "Embedding Model"),
      h5("button", {
        type: "button",
        className: "dcl-tab " + (activePage === "tools" ? "dcl-tab-active" : ""),
        onClick: () => setActiveTab("tools")
      }, zh ? "\u5DE5\u5177\u6743\u9650" : "Tool permissions")
    ) : null,
    activePage === "general" ? h5(ReviewPanel, { zh, disabled: readonly || saving }) : null,
    activePage === "general" ? h5(ExpressionPanel, { zh, disabled: readonly || saving }) : null,
    pageMode === "general" ? h5("button", {
      className: "dcl-btn",
      type: "button",
      "aria-expanded": showTools,
      onClick: () => setShowTools((v) => !v)
    }, zh ? showTools ? "\u6536\u8D77\u5DE5\u5177\u6743\u9650" : "\u7BA1\u7406\u5DE5\u5177\u6743\u9650 \xB7 \u7FA4\u804A\u4E0E\u79C1\u804A" : showTools ? "Hide tool permissions" : "Manage group and DM tools") : null,
    activePage === "tools" || pageMode === "general" && showTools ? h5(ToolAccessPanel, {
      zh,
      value: draft.toolAccess,
      disabled: readonly || saving,
      onChange: (rules) => updatePath(["toolAccess"], rules)
    }) : null,
    activePage === "general" ? h5(
      React5.Fragment,
      null,
      // Banner: Usage Guide & QQ Group Info & WebUI Monitor note
      h5(
        "div",
        { className: "dcl-banner" },
        h5(
          "div",
          { className: "dcl-banner-title" },
          zh ? "\u966A\u4F34\u5F15\u64CE\u7528\u6CD5\u4E0E QQ \u7FA4\u56DE\u590D\u8BF4\u660E\uFF08WebUI \u5DF2\u8BBE\u4E3A\u7EAF\u76D1\u63A7\u53F0\uFF09" : "Companion Guide & QQ Group Behavior (WebUI is Monitoring-Only)"
        ),
        h5(
          "div",
          { className: "dcl-banner-text" },
          zh ? "1) \u4E3A\u4EC0\u4E48 QQ \u7FA4\u91CC\u4E0D\u7ECF\u5E38\u4E3B\u52A8\u8BF4\u8BDD\uFF1A\u5F53\u524D QQ \u5B98\u65B9\u673A\u5668\u4EBA (@xmanrui/dsh-im) \u4EC5\u5728\u7FA4\u6210\u5458 @\u673A\u5668\u4EBA \u65F6\u6295\u9012\u4E8B\u4EF6\uFF0C\u975E @ \u7684\u7FA4\u6D88\u606F\u4E0D\u4F1A\u53D1\u7ED9 DSH\uFF0C\u4E14\u5B98\u65B9\u9650\u5236\u88AB\u52A8\u56DE\u590D\u6B21\u6570\u3002\u53EA\u6709\u5177\u5907\u5168\u91CF\u7FA4\u6D88\u606F\u6743\u9650\u7684\u9002\u914D\u5668\u624D\u4F1A\u89E6\u53D1\u51B3\u7B56\u6A21\u578B\u81EA\u52A8\u63D2\u8BDD\u3002" : "1) Why QQ group speech stays quiet without @mentions: Official QQ Bot (@xmanrui/dsh-im) only delivers @bot messages and enforces passive reply caps."
        ),
        h5(
          "div",
          { className: "dcl-banner-text" },
          zh ? "2) \u51B3\u7B56\u6A21\u578B\u4E0E\u5411\u91CF\u6A21\u578B\u5DF2\u62C6\u5206\u4E3A\u5DE6\u4FA7\u72EC\u7ACB\u914D\u7F6E\u9875\uFF0C\u652F\u6301\u76F4\u8FDE\u5916\u90E8\u5E38\u7528\u534F\u8BAE\uFF08\u4E0D\u8D70 DSH \u6838\u5FC3\u7BA1\u7EBF\uFF09\u5E76\u53EF\u4FDD\u7559\u56DE\u9000\u81F3 DSH \u7684\u8DEF\u5F84\uFF1B\u6B64\u5904\u4FEE\u6539\u4FDD\u5B58\u540E\u5373\u65F6\u70ED\u91CD\u8F7D\uFF0CWebUI (:3789) \u4EC5\u4F5C\u53EA\u8BFB\u76D1\u63A7\u3002" : "2) Decision Model and Embedding Model now have dedicated settings pages on the left (supporting direct protocols bypassing DSH core pipeline with DSH fallback). Changes hot-reload live; WebUI (:3789) is read-only."
        ),
        h5(
          "div",
          { className: "dcl-inline-row", style: { marginTop: "4px" } },
          h5("a", {
            className: "dcl-btn dcl-btn-mini",
            href: "http://127.0.0.1:3789",
            target: "_blank",
            rel: "noopener noreferrer",
            style: { textDecoration: "none" }
          }, zh ? "\u6253\u5F00 WebUI \u76D1\u63A7\u53F0 (127.0.0.1:3789)" : "Open WebUI Monitor (127.0.0.1:3789)")
        )
      ),
      // Main Dialogue Route Card
      h5(
        "div",
        { className: "dcl-card" },
        h5(
          "div",
          { className: "dcl-card-head" },
          h5("div", { className: "dcl-card-title" }, zh ? "\u4E3B\u5BF9\u8BDD\u6A21\u578B\u8DEF\u7531 (Main Dialogue Route)" : "Main Dialogue Route"),
          h5("div", { className: "dcl-card-desc" }, zh ? "\u7559\u7A7A\u65F6\u8DDF\u968F\u5F53\u524D DSH \u4F1A\u8BDD\u9ED8\u8BA4\u6A21\u578B" : "Leave blank to follow active DSH session model")
        ),
        h5(
          "div",
          { className: "dcl-grid" },
          renderModelQuickPick("llmRoute", zh ? "\u4E3B\u5BF9\u8BDD\u8DEF\u7531\u5FEB\u6377\u9009\u62E9 (\u53EF\u9009)" : "Main Route Quick-Pick (optional)"),
          renderTextField({ label: zh ? "\u4E3B\u5BF9\u8BDD Provider \u8986\u76D6" : "Main Provider Override", path: ["llmRoute", "provider"], placeholder: "e.g. deepseek / openai" }),
          renderTextField({ label: zh ? "\u4E3B\u5BF9\u8BDD Model \u8986\u76D6" : "Main Model Override", path: ["llmRoute", "model"], placeholder: "e.g. deepseek-chat" })
        )
      )
    ) : null,
    activePage === "decision" ? h5(
      React5.Fragment,
      null,
      h5(
        "div",
        { className: "dcl-banner" },
        h5(
          "div",
          { className: "dcl-banner-title" },
          zh ? "\u72EC\u7ACB\u51B3\u7B56\u6A21\u578B\u914D\u7F6E\uFF08\u652F\u6301\u76F4\u8FDE\u5916\u90E8\u534F\u8BAE\uFF0C\u4E0D\u8D70 DSH \u6838\u5FC3\u7BA1\u7EBF\uFF09" : "Standalone Decision Model Config (Direct Protocols + DSH Fallback)"
        ),
        h5(
          "div",
          { className: "dcl-banner-text" },
          zh ? "\u53EF\u72EC\u7ACB\u76F4\u8FDE OpenAI \u517C\u5BB9\u5C0F\u6A21\u578B\u3001Ollama \u672C\u5730\u6A21\u578B\u6216 Laya / JEV / Reranker \u4E13\u7528\u6253\u5206\u5206\u7C7B\u5668\uFF08\u76F4\u63A5\u7531\u63D2\u4EF6\u53D1\u8D77\u8F7B\u91CF HTTP \u8BF7\u6C42\uFF0C\u4E0D\u7ECF\u8FC7 DSH \u4E3B\u7BA1\u7EBF\uFF09\u3002\u9ED8\u8BA4\u56DE\u9000\u81F3 DSH \u8F7B\u91CF\u6A21\u578B (dsh_llm) \u4E0E 0ms \u672C\u5730\u89C4\u5219\u515C\u5E95\u3002" : "Directly invoke OpenAI-compatible small LLMs, Ollama, or dedicated Laya / JEV / Reranker HTTP classifiers without passing through DSH core pipeline, with optional fallback to DSH ctx.llm and 0ms rule gate."
        )
      ),
      h5(
        "div",
        { className: "dcl-card" },
        h5(
          "div",
          { className: "dcl-card-head" },
          h5("div", { className: "dcl-card-title" }, zh ? "\u534F\u8BAE\u4E0E\u72EC\u7ACB\u7AEF\u70B9 (Direct Endpoint & Protocol)" : "Protocol & Direct Endpoint"),
          h5("div", { className: "dcl-card-desc" }, zh ? "\u652F\u6301 dsh_llm / OpenAI Chat / Ollama / Laya / JEV / ONNX" : "Supports dsh_llm, OpenAI Chat, Ollama, Laya, JEV & ONNX")
        ),
        h5(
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
          h5(
            "div",
            { className: "dcl-field" },
            h5(
              "label",
              { className: "dcl-label" },
              h5("span", null, zh ? "\u72EC\u7ACB\u63A5\u53E3 API Key (\u53EA\u5199\u4E0D\u56DE\u663E)" : "Decision API Key (write-only)"),
              h5("button", {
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
            h5("input", {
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
      h5(
        "div",
        { className: "dcl-card" },
        h5(
          "div",
          { className: "dcl-card-head" },
          h5("div", { className: "dcl-card-title" }, zh ? "DSH \u56DE\u9000\u8DEF\u7531\u4E0E\u95E8\u63A7\u9608\u503C (DSH Fallback & Thresholds)" : "DSH Fallback Route & Thresholds"),
          h5("div", { className: "dcl-card-desc" }, zh ? "\u4EC5\u8D70 DSH \u8F7B\u91CF\u8DEF\u5F84\u6216\u56DE\u9000 DSH \u65F6\u4F7F\u7528\u6B64\u5904 Provider\uFF1B\u9608\u503C\u5BF9\u6240\u6709\u6A21\u5F0F\u751F\u6548" : "DSH route fallback & scoring thresholds")
        ),
        h5(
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
    activePage === "embeddings" ? h5(
      React5.Fragment,
      null,
      h5(
        "div",
        { className: "dcl-banner" },
        h5(
          "div",
          { className: "dcl-banner-title" },
          zh ? "\u72EC\u7ACB\u5411\u91CF\u5D4C\u5165\u6A21\u578B\u914D\u7F6E\uFF08\u591A\u534F\u8BAE\u76F4\u8FDE\uFF0C\u4E0D\u8D70 DSH \u6838\u5FC3\u7BA1\u7EBF\uFF09" : "Standalone Embedding Model Config (Multi-Protocol Direct)"
        ),
        h5(
          "div",
          { className: "dcl-banner-text" },
          zh ? "\u63D2\u4EF6\u6309\u6240\u9009\u534F\u8BAE\u76F4\u63A5\u5411\u5411\u91CF\u670D\u52A1\u7AEF\u70B9\u53D1\u8D77\u7F16\u7801\u8BF7\u6C42\u7528\u4E8E LivingMemory \u6DF7\u5408\u68C0\u7D22\uFF0C\u5B8C\u5168\u4E0D\u8D70 DSH \u6838\u5FC3\u63A8\u7406\u7BA1\u7EBF\u3002\u672A\u914D\u7F6E\u6216\u8FDC\u7AEF\u5F02\u5E38\u65F6\u81EA\u52A8\u5207\u6362\u4E3A\u96F6\u4F9D\u8D56\u672C\u5730 CJK/Latin \u54C8\u5E0C\u5411\u91CF\uFF0C\u5E76\u901A\u8FC7 modelId \u9694\u79BB\u9632\u6B62\u7A7A\u95F4\u6DF7\u7528\u3002" : "Directly encodes memories via OpenAI, Ollama, Gemini, DashScope, or Cohere HTTP protocols without routing through DSH core pipeline. Degrades safely to local hash vectors with isolated modelId."
        )
      ),
      h5(
        "div",
        { className: "dcl-card" },
        h5(
          "div",
          { className: "dcl-card-head" },
          h5("div", { className: "dcl-card-title" }, zh ? "\u5411\u91CF\u534F\u8BAE\u4E0E\u72EC\u7ACB\u8FDE\u63A5\u53C2\u6570 (Embeddings)" : "Embedding Protocol & Connection"),
          h5("div", { className: "dcl-card-desc" }, zh ? "\u517C\u5BB9 OpenAI / Ollama / Gemini / DashScope / Cohere / \u672C\u5730\u54C8\u5E0C" : "OpenAI, Ollama, Gemini, DashScope, Cohere & Local Hash")
        ),
        h5(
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
          h5(
            "div",
            { className: "dcl-field" },
            h5(
              "label",
              { className: "dcl-label" },
              h5("span", null, zh ? "Embedding API Key (\u53EA\u5199\u4E0D\u56DE\u663E)" : "Embedding API Key (write-only)"),
              h5("button", {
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
            h5("input", {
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
    activePage === "general" ? h5(
      React5.Fragment,
      null,
      // Section 3: L0 Persona
      h5(
        "div",
        { className: "dcl-card" },
        h5(
          "div",
          { className: "dcl-card-head" },
          h5("div", { className: "dcl-card-title" }, zh ? "\u6838\u5FC3\u4EBA\u8BBE L0 (Persona Identity)" : "L0 Core Persona"),
          h5("div", { className: "dcl-card-desc" }, zh ? "\u5B9A\u4E49\u7A33\u5B9A\u89D2\u8272\u8EAB\u4EFD\u3001\u8BF4\u8BDD\u5E95\u8272\u4E0E\u7ECF\u5178\u8BED\u6599" : "Frozen role prefix & style examples")
        ),
        h5(
          "div",
          { className: "dcl-grid" },
          renderTextField({ label: zh ? "\u9ED8\u8BA4\u89D2\u8272 ID (roleId)" : "Default Role ID", path: ["roleId"], placeholder: "companion-default" }),
          renderTextField({ label: zh ? "\u89D2\u8272\u663E\u793A\u540D\u79F0" : "Role Display Name", path: ["l0Persona", "roleName"], placeholder: zh ? "\u4F8B\u5982\uFF1A\u666E\u8D5B\u73C2" : "e.g. Psyche" }),
          h5(
            "div",
            { className: "dcl-field dcl-field-full" },
            h5("label", { className: "dcl-label" }, zh ? "\u4EBA\u8BBE\u6838\u5FC3\u7B80\u4ECB (Persona Brief)" : "Persona Brief"),
            h5("textarea", {
              className: "dcl-textarea",
              disabled: readonly,
              value: String(getNested(draft, ["l0Persona", "personaBrief"], "") ?? ""),
              placeholder: zh ? "\u63CF\u8FF0\u89D2\u8272\u6027\u683C\u3001\u5173\u7CFB\u5B9A\u4F4D\u3001\u8868\u8FBE\u4E60\u60EF\u4E0E\u7981\u5FCC\u2026" : "Core personality, voice, habits\u2026",
              onChange: (e) => updatePath(["l0Persona", "personaBrief"], e.target.value)
            })
          ),
          h5(
            "div",
            { className: "dcl-field dcl-field-full" },
            h5("label", { className: "dcl-label" }, zh ? "\u5178\u578B\u8BED\u6599\u4F8B\u53E5 (\u6BCF\u884C\u4E00\u53E5)" : "Sample Utterances (one per line)"),
            h5("textarea", {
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
      h5(
        "div",
        { className: "dcl-card" },
        h5(
          "div",
          { className: "dcl-card-head" },
          h5("div", { className: "dcl-card-title" }, zh ? "\u7FA4\u804A\u8282\u594F\u4E0E\u9632\u6296\u5408\u5E76 (FastGate & Debounce)" : "Group Rhythm & Debounce"),
          h5("div", { className: "dcl-card-desc" }, zh ? "\u63A7\u5236\u8FDE\u53D1\u5408\u5E76\u7A97\u53E3\u3001\u7FA4\u804A\u63D2\u8BDD\u4E0A\u9650\u4E0E\u51B7\u573A\u964D\u6E29" : "Burst merging & social pacing")
        ),
        h5(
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
      h5(
        "div",
        { className: "dcl-card" },
        h5(
          "div",
          { className: "dcl-card-head" },
          h5("div", { className: "dcl-card-title" }, zh ? "\u8BA4\u77E5\u5F15\u64CE\u3001\u62A4\u680F\u4E0E\u8FB9\u8F66 (Cognitive & Sidecar)" : "Cognitive Engine, Guardrails & Sidecar"),
          h5("div", { className: "dcl-card-desc" }, zh ? "\u8BB0\u5FC6\u68C0\u7D22\u3001\u601D\u7EF4\u94FE\u9884\u7B97\u3001\u9690\u79C1\u9694\u79BB\u4E0E Python \u8FB9\u8F66" : "RSI, recall, privacy & sidecar")
        ),
        h5(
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
    h5(
      "div",
      { className: "dcl-footer" },
      h5(
        "div",
        null,
        statusMsg ? h5("span", { className: statusMsg.kind === "ok" ? "dcl-status-ok" : "dcl-status-err" }, statusMsg.text) : h5(
          "span",
          { className: "dcl-status-muted" },
          readonly ? zh ? "\u5F53\u524D\u90E8\u7F72\u4E3A\u53EA\u8BFB\u914D\u7F6E\u6A21\u5F0F\u3002" : "Read-only deployment settings." : hasChanges ? zh ? "\u6709\u672A\u4FDD\u5B58\u66F4\u6539\uFF0C\u70B9\u51FB\u53F3\u4FA7\u4FDD\u5B58\u540E\u70ED\u91CD\u8F7D\u3002" : "Unsaved changes pending." : zh ? `\u5DF2\u4E0E DSH \u5B9E\u65F6\u540C\u6B65 (rev ${snapshot.revision ?? "-"})` : `Synced with DSH (rev ${snapshot.revision ?? "-"})`
        )
      ),
      h5(
        "div",
        { className: "dcl-inline-row" },
        h5("button", {
          type: "button",
          className: "dcl-btn",
          disabled: !hasChanges || saving || readonly,
          onClick: handleDiscard
        }, zh ? "\u653E\u5F03\u66F4\u6539" : "Discard"),
        h5("button", {
          type: "button",
          className: "dcl-btn dcl-btn-primary",
          disabled: !hasChanges || saving || readonly,
          onClick: handleSave
        }, saving ? zh ? "\u4FDD\u5B58\u4E2D\u2026" : "Saving\u2026" : zh ? "\u4FDD\u5B58\u8BBE\u7F6E" : "Save")
      )
    )
  );
}
var CompanionSettingsErrorBoundary = class extends React5.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }
  render() {
    if (this.state.error) {
      return h5(
        "div",
        { className: "dcl-settings-root" },
        h5(
          "div",
          { className: "dcl-card" },
          h5(
            "div",
            { className: "dcl-card-title" },
            this.props.zh ? "\u966A\u4F34\u5F15\u64CE\u8BBE\u7F6E\u9762\u677F\u6E32\u67D3\u5F02\u5E38" : "Companion Engine Settings Render Error"
          ),
          h5("div", { className: "dcl-status-err" }, this.state.error.message)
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
  const labelTools = () => isZhLocale(ctx) ? "\u966A\u4F34\u5DE5\u5177\u6743\u9650" : "Companion tools";
  const renderPage = (page) => (slotProps) => h5(
    CompanionSettingsErrorBoundary,
    { zh: isZhLocale(ctx) },
    h5(CompanionSettingsPanel, {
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
    return h5(
      CompanionSettingsErrorBoundary,
      { zh: isZhLocale(ctx) },
      h5(CompanionSettingsPanel, { ctx, form, page: "all" })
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
      ),
      ctx.slots.inject(
        "settings.section",
        () => ctx.slots.register(
          { name: "settings.section", id: NAMESPACE + "-tools", order: 25, label: labelTools },
          renderPage("tools")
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
