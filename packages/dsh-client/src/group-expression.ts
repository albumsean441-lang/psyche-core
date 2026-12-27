import * as React from 'react';
import type { GroupExpressionLearning } from '../../core/src/group-expression.ts';

const h = React.createElement;
type Row = ReturnType<GroupExpressionLearning['status']> & { key: string; title: string; live: boolean };

export function ExpressionPanel({ zh, disabled }: { zh: boolean; disabled: boolean }) {
  const [rooms, setRooms] = React.useState<Row[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(false);
  const [selected, select] = React.useState('');
  const row = rooms.find(r => r.key === selected) ?? rooms[0];
  async function sync(action?: string, id?: string, signal?: AbortSignal) {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch('/api/companion/group-expression', {
        credentials: 'same-origin', cache: 'no-store', signal,
        ...(action ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Psyche-Settings': '1' },
          body: JSON.stringify({ key: row.key, action, id }) } : {}),
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!Array.isArray(data?.rooms)) throw new Error();
      if (!signal?.aborted) setRooms(data.rooms);
    } catch { if (!signal?.aborted) setError(true); }
    finally { if (!signal?.aborted) setBusy(false); }
  }
  React.useEffect(() => {
    const controller = new AbortController();
    void sync(undefined, undefined, controller.signal);
    return () => controller.abort();
  }, []);
  const action = (label: string, act?: string, id?: string) => h('button', {
    type: 'button', className: 'dcl-btn', disabled: busy || (!!act && disabled),
    onClick: () => {
      if (act !== 'clear' || window.confirm(zh ? '关闭本群学习并清除本群的表达记录？' :
        'Disable and erase learned expressions for this group?')) void sync(act, id);
    },
  }, label);
  const line = (...children: React.ReactNode[]) => h('div', {
    style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBlock: '8px' },
  }, ...children);
  const note = (text: string) => h('div', { className: 'dcl-card-desc' }, text);
  return h('section', { className: 'dcl-card' },
    line(h('strong', null, zh ? '群聊表达学习' : 'Group language learning'), action(zh ? '刷新' : 'Refresh')),
    note(zh ? '每群单独开启，操作立即生效。学习句式、停顿和群友接话的节奏。相邻发言仅作线索，原句不写进学习记录。语气反馈或敏感话题暂停试用。' :
      'Changes take effect immediately. Learn phrasing, pauses and tone from new messages in this group. No raw examples are stored.'),
    error ? h('div', { role: 'alert' }, zh ? '操作未完成，请刷新群列表。' : 'Action failed. Refresh the groups.') :
      !rooms.length && note(busy ? '…' : zh ? '尚无已关联 Core 会话的 QQ 群。' : 'No linked QQ groups.'),
    row && h(React.Fragment, null,
      line(h('select', { className: 'dcl-select', value: row.key, disabled: busy,
        'aria-label': zh ? '选择表达学习群' : 'Select a group',
        onChange: (e: React.ChangeEvent<HTMLSelectElement>) => select(e.target.value) },
        rooms.map(r => h('option', { key: r.key, value: r.key },
          (r.enabled ? (zh ? '已开启 · ' : 'On · ') : (zh ? '关闭 · ' : 'Off · ')) + r.title))),
        row.enabled ? action(zh ? '暂停学习与试用' : 'Pause', 'pause') : action(zh ? '开启本群学习' : 'Enable', 'enable'),
        (row.enabled || row.features.length > 0) && action(zh ? '关闭并清除' : 'Disable and clear', 'clear')),
      !row.live && note(zh ? '当前绑定未同步或处于试运行，暂不学习或试用。' : 'Learning paused while offline or in dry run.'),
      note(zh ? '30 天内至少 3 人、5 次示范、4 种说法，跨度至少 10 分钟。每 12 次合适的回复机会最多试一次，每群间隔至少 6 小时。' :
        'Requires 3 people, 5 examples and 4 variants spanning 10 minutes in 30 days. At most one trial per 12 eligible turns and 6 hours.'),
      row.needsReconfirm && note(zh ? '群会话或机器人已更换。请核对后重新开启，旧会话示范不会继承。' : 'Binding changed. Confirm the new session to restart learning.'),
    row.enabled && !row.features.length && note(zh ? '等待本群的新示范。' : 'Waiting for examples.'),
      row.features.map(f => h('div', { key: f.id, style: { borderTop: '1px solid #8884', paddingBlock: '8px' } },
        line(h('strong', null, f.state === 'stopped' ? (zh ? '已停用' : 'Stopped') :
          f.state === 'ready' ? (zh ? '达到试用门槛' : 'Eligible') : (zh ? '观察中' : 'Observing')),
        f.fromPair && h('span', { className: 'dcl-card-desc' }, zh ? '接话方式' : 'Response style'),
        f.guide, f.state !== 'stopped' && action(zh ? '停用此表达' : 'Stop', 'stop', f.id)),
        note(zh ? f.speakers + ' 人 · ' + f.examples + ' 次示范 · 提示试用 ' + f.trials + ' 次 · 匹配且完整投递 ' + f.used + ' 次 · 正反馈 ' + f.positive + ' 次' :
          f.speakers + ' people · ' + f.examples + ' examples · ' + f.trials + ' suggestions · ' + f.used + ' matched deliveries · ' + f.positive + ' positive')))));
}
