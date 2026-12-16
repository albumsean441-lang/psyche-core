import * as React from 'react';
import {
  conversations, readToolRules, toolDecision,
  type Conversation, type ToolAssessment, type ToolCatalog, type ToolKind, type ToolRule,
} from '../../protocol/src/tool-access.ts';

const h = React.createElement;
type Props = { zh: boolean; value: unknown; disabled: boolean; onChange: (rules: ToolRule[]) => void };

export function ToolAccessPanel({ zh, value, disabled, onChange }: Props) {
  const [catalog, setCatalog] = React.useState<ToolCatalog>();
  const [status, setStatus] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [epoch, setEpoch] = React.useState(0);
  const [query, setQuery] = React.useState('');
  const [onlyOverrides, setOnlyOverrides] = React.useState(false);
  React.useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    void fetch('/api/companion/tool-access', {
      credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!Array.isArray(result?.tools) || !Array.isArray(result?.unavailable)) throw new Error();
      if (!controller.signal.aborted) { setCatalog(result); setStatus('ready'); }
    }).catch(() => { if (!controller.signal.aborted) setStatus('error'); });
    return () => controller.abort();
  }, [epoch]);

  const rules = readToolRules(value);
  const labels = zh ? { group: '群聊', private: '普通私聊', owner: '主人私聊' }
    : { group: 'Groups', private: 'Other DMs', owner: 'Owner DMs' };
  const reasons: Record<ToolKind, string> = zh ? {
    utility: '内置计算 · 只处理传入的数值或日期', social: '内置群聊静默决策', memory: '内置记忆与画像 · 保留会话隔离',
    code: '可能运行代码或操作终端', network: '可能向外部服务发送数据', files: '可能访问文件或工作区',
    delegation: '可能创建任务或委派执行', skill: '可能加载指令、读取文件或运行技能', external: '外部工具 · 权限范围未确认',
  } : {
    utility: 'Built-in calculation on supplied values', social: 'Built-in group silence decision', memory: 'Scoped memory and profiles',
    code: 'May execute code or shell commands', network: 'May send data externally', files: 'May access files or workspace',
    delegation: 'May delegate or start tasks', skill: 'May load instructions, access files or execute skills', external: 'External tool with unverified permissions',
  };
  const names = new Map(catalog?.tools.map(t => [t.name, t.scopes]));
  const utilityLabels = new Map([
    ['psyche_calculate', zh ? '四则运算' : 'Arithmetic'],
    ['psyche_convert', zh ? '单位换算' : 'Unit conversion'],
    ['psyche_days', zh ? '日期间隔' : 'Calendar days'],
    ['psyche_dice', zh ? '掷骰子' : 'Dice'],
    ['psyche_probability', zh ? '独立试验中至少成功一次的概率' : 'At least one success'],
  ]);
  const explain = (name: string, assessment: ToolAssessment) =>
    assessment.kind === 'utility' ? utilityLabels.get(name) ?? reasons.utility : reasons[assessment.kind];
  for (const rule of rules) if (!names.has(rule.name)) names.set(rule.name, {});
  const edit = (name: string, scope: Conversation, mode: string, assessment?: ToolAssessment) => {
    if (disabled || status !== 'ready') return;
    const next = rules.filter(r => r.name !== name || r.scope !== scope);
    if (mode === 'allow' || mode === 'deny') {
      if (mode === 'allow' && !assessment?.fingerprint) return;
      next.push({ name, scope, mode, fingerprint: assessment?.fingerprint ?? '' });
    }
    onChange(next);
  };
  const cell = (name: string, scope: Conversation, assessment?: ToolAssessment) => {
    const selected = rules.filter(r => r.scope === scope && r.name === name);
    const missing = catalog?.unavailable.includes(scope);
    const state = assessment ? toolDecision(assessment, selected) : undefined;
    const pending = state === 'stale';
    const mode = pending ? 'stale' : selected.some(r => r.mode === 'deny') ? 'deny' : selected[0]?.mode ?? 'auto';
    const auto = assessment?.automatic ? (zh ? '自动 · 允许' : 'Auto · allow') : (zh ? '自动 · 禁止' : 'Auto · deny');
    return h('div', { key: scope, className: 'dcl-tool-cell' },
      h('span', { className: 'dcl-tool-mobile' }, labels[scope]),
      !assessment && !selected.length
        ? h('span', { className: 'dcl-hint' }, missing ? (zh ? '预设不可用' : 'Unavailable') : (zh ? '未挂载' : 'Not mounted'))
        : h('div', null,
          h('select', { className: 'dcl-select', value: mode, 'aria-label': name + ' · ' + labels[scope],
            disabled: disabled || status !== 'ready',
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) => edit(name, scope, e.target.value, assessment),
          },
            h('option', { value: 'auto' }, assessment ? auto : (zh ? '清除设置' : 'Clear rule')),
            pending ? h('option', { value: 'stale', disabled: true }, zh ? '已变更 · 暂停' : 'Changed · paused') : null,
            h('option', { value: 'allow', disabled: !assessment?.fingerprint }, zh ? '允许' : 'Allow'),
            h('option', { value: 'deny' }, zh ? '禁止' : 'Deny'),
          ),
          !assessment ? h('span', { className: 'dcl-hint' }, zh ? '当前不可用' : 'Unavailable') :
          pending ? h('span', { className: 'dcl-status-err' }, zh ? '请重新审核' : 'Review again') :
          mode === 'allow' && !assessment.automatic ? h('span', { className: 'dcl-hint' }, zh ? '已覆盖自动禁止' : 'Overrides denial') : null,
        ),
    );
  };
  const rows = [...names].filter(([name, scopes]) =>
    (!onlyOverrides || rules.some(rule => rule.name === name)) &&
    [name, ...Object.values(scopes).map(a => explain(name, a))].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return h('div', { className: 'dcl-card dcl-tools' },
    h('div', { className: 'dcl-card-head' },
      h('div', { className: 'dcl-card-title' }, zh ? '陪伴工具权限' : 'Companion tool permissions'),
      h('button', { type: 'button', className: 'dcl-btn dcl-btn-mini', disabled: status === 'loading',
        onClick: () => setEpoch(n => n + 1) }, zh ? '刷新 DSH 工具' : 'Refresh DSH tools')),
    h('div', { className: 'dcl-card-desc' }, zh
      ? '仅管理 IM 会话。自动模式允许内置计算、记忆和静默。仅已确认的主人私聊额外允许后台派单和已验证技能。人工设置优先，仍受 DSH 挂载和审批限制。'
      : 'IM only. Automatic mode permits local utilities, memory and silence controls. Only confirmed owner DMs also get task dispatch and verified skills. Overrides still require DSH availability and approval.'),
    h('div', { className: 'dcl-banner' }, zh
      ? '外部工具可能读写服务器或发送聊天内容。确认来源和用途后再允许。工具定义变化时，旧授权会暂停，禁止项继续生效。'
      : 'External tools may access server files or send chat content. Check their source before granting access. Changes to the definition pause grants and keep denials.'),
    status !== 'ready' ? h('div', { role: 'status' }, status === 'loading' ? (zh ? '正在读取 DSH 预设…' : 'Reading DSH presets…')
      : (zh ? '工具目录读取失败，请检查 DSH 登录状态并刷新。' : 'Catalog unavailable. Check your DSH session and refresh.')) : null,
    catalog?.unavailable.length ? h('div', { className: 'dcl-status-err' },
      (zh ? '无法读取预设 · ' : 'Unavailable presets · ') + catalog.unavailable.map(s => labels[s]).join(' / ')) : null,
    h('div', { className: 'dcl-inline-row' },
      h('input', { className: 'dcl-input', style: { flex: '1 1 150px' }, type: 'search', value: query,
        placeholder: zh ? '搜索工具名称或用途' : 'Search name or purpose', 'aria-label': zh ? '搜索工具' : 'Search tools',
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value) }),
      h('label', null, h('input', { type: 'checkbox', checked: onlyOverrides, onChange: () => setOnlyOverrides(v => !v) }),
        zh ? ' 仅看人工设置' : ' Overrides only')),
    h('div', { className: 'dcl-tool-row dcl-tool-head' }, h('strong', null, zh ? '名称与评估依据' : 'Name and assessment'),
      ...conversations.map(s => h('strong', { key: s }, labels[s]))),
    ...rows.map(([name, scopes]) => h('div', { className: 'dcl-tool-row', key: name },
      h('div', null, h('code', null, name),
        h('div', { className: 'dcl-hint' }, [...new Set(Object.values(scopes).map(a => explain(name, a)))].join(' / '))),
      ...conversations.map(scope => cell(name, scope, scopes[scope])))),
    status === 'ready' && !rows.length ? h('div', { className: 'dcl-hint' },
      zh ? '没有符合条件的工具。' : 'No matching tools.') : null,
  );
}
