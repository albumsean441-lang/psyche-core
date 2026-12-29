import { useMemo, useState } from 'react';
import { Icon } from '../Visuals';
import type { ContextBudgetReport, TurnMetricRecord } from '../types/protocol';

const LAYERS = [
  { id: 'SYSTEM', label: '系统提示', key: 'systemTokens', color: 'var(--blue)' },
  { id: 'TOOLS', label: '工具定义', key: 'toolsTokens', color: 'var(--gold)' },
  { id: 'INJECTED', label: '注入内容', key: 'injectedTokens', color: 'var(--aqua)' },
  { id: 'CONVERSATION', label: '对话内容', key: 'conversationTokens', color: 'var(--violet)' },
] as const;

export type Layer = typeof LAYERS[number]['id'];

export function Allocation({ totals, selected, onSelect }: {
  totals: ContextBudgetReport['totals'];
  selected: Layer | null;
  onSelect: (group: Layer | null) => void;
}) {
  const [hover, setHover] = useState<Layer | null>(null);
  const total = totals.activeContextTokens;
  const focus = LAYERS.find(g => g.id === (hover ?? selected));
  const share = (tokens: number) => total > 0 ? (tokens / total) * 100 : 0;
  const toggle = (id: Layer) => onSelect(id === selected ? null : id);
  return (
    <section className="swiss-panel allocation">
      <header className="chart-head">
        <h2><Icon name="ring" />上下文分布</h2>
        {selected ? <button className="clear-layer" onClick={() => onSelect(null)}>清除筛选 <Icon name="close" size={14} /></button> :
          <span>按估算 Token</span>}
      </header>
      <div className="allocation-body">
        <div className="donut">
          <svg viewBox="0 0 200 200" aria-hidden="true">
            <circle cx="100" cy="100" r="97" fill="none" stroke="var(--line-mid)" strokeDasharray="1 4.08" strokeWidth="3"/>
            <circle cx="100" cy="100" r="77" fill="none" stroke="var(--bg-subtle)" strokeWidth="24"/>
            {LAYERS.map((g, i) => {
              const pct = share(totals[g.key]);
              if (!pct) return null;
              const offset = LAYERS.slice(0, i).reduce((sum, p) => sum + share(totals[p.key]), 0);
              const gap = pct >= 100 ? 0 : Math.min(pct * 0.15, 0.65);
              return (
                <circle key={g.id} className="arc" cx="100" cy="100" r="77" pathLength="100" fill="none"
                  transform="rotate(-90 100 100)" stroke={g.color} strokeWidth={focus?.id === g.id ? 29 : 24}
                  opacity={focus && focus.id !== g.id ? 0.32 : 1}
                  strokeDasharray={`${pct - gap} 100`} strokeDashoffset={-offset - gap / 2}
                  onPointerEnter={() => setHover(g.id)} onPointerLeave={() => setHover(null)}
                  onClick={() => toggle(g.id)} />
              );
            })}
          </svg>
          <div><strong>{(focus ? totals[focus.key] : total).toLocaleString()}</strong>{focus?.label ?? '总 Token'}</div>
        </div>
        <div className="layer-list" aria-label="按上下文层筛选明细">
          {LAYERS.map(g => (
            <button key={g.id} aria-pressed={selected === g.id} title={`筛选${g.label}明细`}
              onMouseEnter={() => setHover(g.id)} onMouseLeave={() => setHover(null)}
              onClick={() => toggle(g.id)}>
              <i style={{ background: g.color }} />{g.label}
              <b>{totals[g.key].toLocaleString()}</b>
              <span>{total ? `${share(totals[g.key]).toFixed(1)}%` : '—'}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

export function turnKind(t: TurnMetricRecord) {
  if (t.missingnessClass === 'STRUCTURAL_MISSING') return 'missing';
  if (t.outcomeCode === 'DELIVERED_OK') return 'delivered';
  if (t.outcomeCode.startsWith('VOLUNTARY_SILENCE_')) return 'silent';
  return 'other';
}

const LINES = [
  { id: 'delivered', label: '完整送达', color: 'var(--violet)' },
  { id: 'silent', label: '主动静默', color: 'var(--aqua)' },
  { id: 'missing', label: '结构缺失', color: 'var(--gold)' },
] as const;

export function DeliveryChart({ turns, inspect }: {
  turns: readonly TurnMetricRecord[];
  inspect: (turn: number) => void;
}) {
  const [span, setSpan] = useState(5);
  const [hover, setHover] = useState<number | null>(null);
  // Live observations arrive newest first. Imported runs can arrive in either order.
  const rows = useMemo(() => [...turns].sort((a, b) => a.turnNo - b.turnNo).slice(-50), [turns]);
  const points = rows.map((row, i) => {
    const window = rows.slice(Math.max(0, i - span + 1), i + 1);
    const counts = { delivered: 0, silent: 0, missing: 0, other: 0 };
    for (const t of window) counts[turnKind(t)]++;
    return { ...counts, start: window[0].turnNo, end: row.turnNo };
  });
  const x = (i: number) => points.length < 2 ? 50 : i / (points.length - 1) * 100;
  const y = (value: number) => (1 - value / span) * 100;
  const current = hover == null ? undefined : points[hover];
  const ticks = Math.min(points.length, 6);
  const step = 100 / Math.max(1, points.length - 1);

  return (
    <section className="swiss-panel trends">
      <header className="chart-head">
        <h2><Icon name="pulse" />轮次交付</h2>
        <div className="seg-group" aria-label="滚动统计窗口">
          {[5, 10].map(n => (
            <button key={n} className={`seg-btn ${span === n ? 'is-active' : ''}`}
              aria-pressed={span === n} onClick={() => setSpan(n)}>{n} 轮</button>
          ))}
        </div>
      </header>
      {!rows.length ? <p className="empty">暂无可用的轮次记录</p> : <>
        <div className="trend-key">
          {LINES.map(line => <span key={line.id}><i style={{ background: line.color }} />{line.label}</span>)}
          <span title="每个点统计截至该轮的最近记录，开头不足一个窗口时按已有记录计数。点选可查看该轮。">
            滚动计数 · {points.length} 轮
          </span>
        </div>
        <div className="plot" onMouseLeave={() => setHover(null)}>
          {Array.from({ length: 6 }, (_, k) => (
            <div key={k} className="plot-rule" style={{ top: `${k * 20}%` }}><span>{(5 - k) * span / 5}</span></div>
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="var(--violet)" stopOpacity=".23" />
                <stop offset="1" stopColor="var(--violet)" stopOpacity=".01" />
              </linearGradient>
            </defs>
            {LINES.map(line => {
              const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)} ${y(p[line.id])}`).join(' ');
              return (
                <g key={line.id}>
                  {line.id === 'delivered' && points.length > 1 && <path d={`${path} L100 100H0Z`} fill="url(#area)" />}
                  <path d={path} stroke={line.color} strokeWidth="2.25" fill="none" strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke" strokeDasharray={line.id === 'missing' ? '4 4' : undefined} />
                </g>
              );
            })}
          </svg>
          {Array.from({ length: ticks }, (_, k) => {
            const idx = Math.round(k / Math.max(1, ticks - 1) * (points.length - 1));
            return <span key={idx} className="tick" style={{ left: `${x(idx)}%` }}>T{points[idx].end}</span>;
          })}
          {points.map((p, i) => (
            <button key={p.end} style={{
              left: `${Math.max(0, x(i) - step / 2)}%`,
              width: `${points.length > 1 && (i === 0 || i === points.length - 1) ? step / 2 : step}%`,
            }}
              aria-label={`T${p.start} 至 T${p.end}，送达 ${p.delivered}，静默 ${p.silent}，缺失 ${p.missing}。查看第 ${p.end} 轮`}
              onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
              onClick={() => inspect(p.end)}>
              {(hover === i || (current == null && i === points.length - 1)) && LINES.map(line => (
                <i key={line.id} style={{ top: `${y(p[line.id])}%`, background: line.color }} />
              ))}
            </button>
          ))}
          {current && hover != null && (
            <div className="tip" style={x(hover) < 50 ? { left: `calc(${x(hover)}% + 8px)` } : { right: `calc(${100 - x(hover)}% + 8px)` }}>
              <strong>T{current.start} – T{current.end}</strong>
              {LINES.map(l => <div key={l.id}>{l.label}　{current[l.id]}</div>)}
              {current.other > 0 && <div>其他结果　{current.other}</div>}
              点击查看末轮
            </div>
          )}
        </div>
      </>}
    </section>
  );
}
