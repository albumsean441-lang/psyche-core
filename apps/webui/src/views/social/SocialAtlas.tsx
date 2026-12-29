import { useEffect, useMemo, useRef, useState } from 'react';
import { DataTable, Icon } from '../../Visuals';
import type { PeerRoom, ResearchDataset, SnaEdge, TurnMetricRecord } from '../../types/protocol';
import { AtlasCanvas, type Display } from './AtlasCanvas';
import { initialRoom, peerGraph, peerTotals } from './peers';
import { Inspector, type Panel } from './Inspector';
import { kinds, matchedTurns, selectScene, tense, type Filter, type Layout } from './graph';

const modes = [
  ['network', '全图', 'sna'],
  ['circle', '关系圈', 'orbit'],
  ['chord', '环形图', 'chord'],
] as const;
const storageKey = 'psyche_core_graph_display';
function initialDisplay(): Display {
  try {
    const prefs = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    return { names: prefs.names !== false, arrows: prefs.arrows !== false, ambience: prefs.ambience !== false };
  } catch { return { names: true, arrows: true, ambience: true }; }
}

export function SocialAtlas({ dataset }: { dataset: ResearchDataset }) {
  const [roomKey, setRoomKey] = useState(() => initialRoom(dataset.snaGraph.peerRooms,
    typeof window === 'undefined' ? '' : window.location.hash));
  const room = dataset.snaGraph.peerRooms?.find(r => r.key === roomKey);
  return <GraphPanel key={room?.key ?? ''} dataset={dataset} room={room} onRoom={setRoomKey} />;
}

function GraphPanel({ dataset, room, onRoom }: {
  dataset: ResearchDataset; room?: PeerRoom; onRoom: (key: string) => void;
}) {
  const { snaGraph: base, turnMetrics } = dataset;
  const [cursor, setCursor] = useState<number | null>(null);
  const day = cursor != null ? room?.days[cursor] : undefined;
  const aggregate = useMemo(() => room ? peerGraph(room) : base, [room, base]);
  const graph = useMemo(() => room && day ? peerGraph(room, day) : aggregate, [aggregate, room, day]);
  const totals = useMemo(() => room && peerTotals(room), [room]);
  const rooms = base.peerRooms ?? [];
  const { nodes, meta } = graph;
  const confirmed = meta.source === 'confirmed_role_replies';
  const names = new Map(nodes.map(n => [n.id, n.label]));
  const hub = nodes.find(n => n.role === 'ai_agent') ?? nodes[0];
  const root = useRef<HTMLElement>(null);
  const [id, setId] = useState<string | undefined>(hub?.id);
  const [link, setLink] = useState<SnaEdge>();
  const [layout, setLayout] = useState<Layout>('network');
  const [filter, setFilter] = useState<Filter>('all');
  const [depth, setDepth] = useState<1 | 2>(1);
  const [panel, setPanel] = useState<Panel>('detail');
  const [collapsed, setCollapsed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [display, setDisplay] = useState(initialDisplay);
  const [playing, setPlaying] = useState(false);
  const center = layout === 'circle' ? id ?? hub?.id ?? '' : '';
  const scene = useMemo(() => selectScene(graph, layout, center, depth, filter), [graph, layout, center, depth, filter]);
  const turns = useMemo(() => room ? [] : matchedTurns(graph, turnMetrics), [room, graph, turnMetrics]);
  const sequence = useMemo(() => {
    const shown = new Set(scene.nodes.map(n => n.id));
    return turns.filter(t => shown.has(t.speakerId));
  }, [turns, scene]);
  const length = room?.days.length ?? sequence.length;
  const last = length - 1;
  const frame = cursor == null ? undefined : sequence[cursor];
  const current = scene.nodes.find(n => n.id === (frame?.speakerId ?? id));
  const activeEdge = link && scene.edges.includes(link) ? link : undefined;
  const visibleCount = scene.edges.reduce((sum, e) => sum + (e.count ?? 0), 0);

  useEffect(() => {
    if (!playing) return;
    if (cursor == null || cursor >= last) { setPlaying(false); return; }
    const next = totals ? totals.findIndex((n,i) => i > cursor && n > 0) : cursor + 1;
    if (next < 0) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setCursor(next), 1700);
    return () => window.clearTimeout(timer);
  }, [playing, cursor, last, totals]);

  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setExpanded(false); };
    document.addEventListener('keydown', close);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', close);
      document.body.style.overflow = overflow;
    };
  }, [expanded]);

  function stop() { setPlaying(false); if (!room) setCursor(null); }
  function summary() { setPlaying(false); setCursor(null); setLink(undefined); }
  function pick(member?: string, edge?: SnaEdge) {
    stop();
    setLink(edge);
    setCollapsed(false);
    setPanel(member || edge ? 'detail' : 'people');
    if (edge) {
      // Inspecting a line between two neighbors must not move the center of the circle.
      if (layout !== 'circle' && id !== edge.source && id !== edge.target) setId(edge.source);
    } else {
      setId(member);
      if (member == null) { setLayout('network'); setFilter('all'); }
      else if (!scene.nodes.some(n => n.id === member)) setFilter('all');
    }
  }
  function openCircle(member: string) {
    pick(member);
    setLayout('circle');
  }
  function changeLayout(next: Layout) {
    stop();
    setLink(undefined);
    setLayout(next);
    if (next === 'circle') {
      setId(current?.id ?? scene.nodes[0]?.id ?? hub?.id);
      setPanel('detail');
    }
  }
  function jump(index: number, play = false) {
    if (last < 0) return;
    setLink(undefined);
    setPanel('detail');
    setCursor(Math.max(0, Math.min(last, index)));
    setPlaying(play);
  }
  function locate(turn: TurnMetricRecord) {
    const index = sequence.indexOf(turn);
    if (index < 0) {
      // A member outside the current circle can occur in the role's recent timeline.
      setFilter('all');
      setLayout('network');
      setLink(undefined);
      setCursor(turns.indexOf(turn));
      setPlaying(false);
    } else jump(index);
  }
  function fromTable(member: string) {
    pick(member);
    root.current?.scrollIntoView({ block: 'start' });
  }

  return (
    <>
      <section ref={root} aria-label="社交互动图谱"
        className={`atlas ${collapsed ? 'no-panel' : ''} ${expanded ? 'expanded' : ''}`}>
        <div className="atlas-stage">
          <header className="atlas-top">
            <div className="atlas-title">
              <div>
                <h2>社交互动图谱</h2>
                <p>{scene.nodes.length} 个节点 <em>/</em> {scene.edges.length} 条连线 <em>·</em>{' '}
                  {room ? (day ?? room.days.length + ' 日汇总') : confirmed ? '已确认回复' : meta.source === 'local_metrics' ? '轮次推算' : '演示关系'}
                </p>
              </div>
              <div className="atlas-window">
                <button title={collapsed ? '展开详情' : '收起详情'} aria-pressed={!collapsed} onClick={() => setCollapsed(!collapsed)}>
                  <Icon name="sidebar" size={17} />
                </button>
                <button title={expanded ? '退出大图' : '展开大图'} aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
                  <Icon name={expanded ? 'fit' : 'expand'} size={17} />
                </button>
              </div>
            </div>
            <div className="atlas-toolbar">
              {(rooms.length > 0 || confirmed) && (
                <select className="atlas-scope" aria-label="互动范围" value={room?.key ?? ''}
                  title={room?.label ?? '切换至群友互动'} onChange={e => onRoom(e.target.value)}>
                  <option value="">{confirmed ? '角色回复' : '演示总览'}</option>
                  {rooms.map(r => <option key={r.key} value={r.key}>群友 · {r.label}</option>)}
                  {!rooms.length && <option disabled>群友互动 · 暂无摘要</option>}
                </select>
              )}
              <div className="atlas-modes" role="group" aria-label="图谱布局">
                {modes.map(([mode, label, icon]) => (
                  <button key={mode} disabled={mode === 'circle' && !nodes.length}
                    aria-pressed={layout === mode} onClick={() => changeLayout(mode)}>
                    <Icon name={icon} size={15} />{label}
                  </button>
                ))}
              </div>
              {layout === 'circle' && (
                <select aria-label="关系圈范围" value={depth} onChange={e => {
                  stop(); setLink(undefined); setDepth(e.target.value === '1' ? 1 : 2);
                }}>
                  <option value="1">直接关联</option>
                  <option value="2">两步可达</option>
                </select>
              )}
              <select aria-label="连线筛选" value={filter} onChange={e => {
                stop(); setLink(undefined); setFilter(e.target.value as Filter);
              }}>
                <option value="all">全部连线</option>
                {Object.entries(kinds).filter(([kind]) => aggregate.edges.some(e => e.kind === kind))
                  .map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
                {!room && <option value="tense">高张力或试探</option>}
              </select>
            </div>
          </header>
          <AtlasCanvas key={[layout, center, filter, depth].join('/')} scene={scene} layout={layout}
            center={center} selected={current?.id} edge={activeEdge} speaker={frame?.speakerId}
            reference={room && layout !== 'circle' ? aggregate : undefined} display={display} onPick={pick} />
          <div className="atlas-bottom">
            <div className="atlas-legend">
              {room ? <>
                <span className="peer-key"><i />提及</span><span className="peer-key reply"><i />引用回复</span>
                <span>图中 {visibleCount} 次{visibleCount !== meta.totalInteractions && ' / 共 ' + meta.totalInteractions + ' 次'}</span>
              </> : <><span><i />AI 角色</span><span><i />成员</span><span><i />高张力或试探</span></>}
              <span>拖动平移 · 滚轮或双指缩放</span>
            </div>
            {length ? (
              <div className="atlas-player">
                <div className="atlas-transport">
                  <button title={room ? '前一天' : '上一轮'} disabled={cursor === 0} onClick={() => jump((cursor ?? length) - 1)}><Icon name="previous" size={14} /></button>
                  <button title={playing ? '暂停回放' : room ? '按天播放' : '按轮播放'}
                    onClick={() => {
                      if (playing) { setPlaying(false); return; }
                      const restart = cursor == null || cursor >= last || (totals && !totals.slice(cursor + 1).some(Boolean));
                      jump(restart ? totals?.findIndex(n => n > 0) ?? 0 : cursor, true);
                    }}>
                    <Icon name={playing ? 'pause' : 'play'} size={16} />
                  </button>
                  <button title={room ? '后一天' : '下一轮'} disabled={cursor === last} onClick={() => jump((cursor ?? -1) + 1)}><Icon name="next" size={14} /></button>
                </div>
                <div className="atlas-track">
                  <div>
                    <span>{room ? day ?? `近 ${length} 天` : frame ? `T${frame.turnNo} · ${current?.label ?? frame.speakerId}` : '轮次定位'}</span>
                    <small>{room ? '北京时间' : frame ? `${cursor! + 1} / ${sequence.length}` : `${sequence.length} 轮可回放`}</small>
                  </div>
                  {totals && <div className="atlas-histogram" aria-hidden="true" style={{ paddingLeft: `calc(8px + ${50 / length}%)` }}>
                    {totals.map((n,i) => <i key={i} className={i === cursor ? 'active' : ''}
                      style={{height: Math.max(1, Math.round(17 * n / Math.max(1, ...totals)))}} />)}
                  </div>}
                  <input type="range" aria-label={room ? '选择互动日期' : '定位发言轮次'} min={0} max={length} step={1} value={cursor == null ? 0 : cursor + 1}
                    aria-valuetext={day ?? (frame ? `T${frame.turnNo} · ${current?.label}` : '汇总')}
                    onChange={e => e.target.valueAsNumber ? jump(e.target.valueAsNumber - 1) : summary()} />
                </div>
                <button className="atlas-summary" onClick={summary} aria-pressed={cursor === null}>汇总</button>
              </div>
            ) : <div className="atlas-zero">暂无可匹配的发言轮次</div>}
            <small className="atlas-note">{room ?
              (room.limited ? '仅展示互动最多的 128 对有向关系。' : '') + '按北京时间统计，同一消息对同一人优先计引用。' :
              (confirmed ? '最多 24 名成员，仅统计与角色的确认回复。' : '') + '回放高亮发言人，连线保留汇总值。'}</small>
          </div>
        </div>
        {!collapsed &&
          <Inspector panel={panel} setPanel={setPanel} all={nodes} scene={scene} current={current} link={activeEdge}
            frame={frame} turns={turns} onMember={pick} onEdge={e => pick(e ? undefined : current?.id, e)}
            onCircle={openCircle} onFrame={locate} display={display} confirmed={confirmed} peer={!!room}
            onDisplay={options => {
              setDisplay(options);
              try { localStorage.setItem(storageKey, JSON.stringify(options)); } catch { /* Session only. */ }
            }} />}
      </section>

      <section className="swiss-panel">
        <div className="panel-head">
          <div>
            <div className="section-index">Network metrics</div>
            <h2 className="section-title">成员与互动指标</h2>
          </div>
          <div className="subbar-group">
            <span className="tag tag-muted">{meta.totalInteractions} 次互动</span>
            {room ? <span className="tag tag-cobalt-outline">{room.label} · {day ?? '汇总'}</span> : <span className="tag tag-cobalt-outline">插话占比 {(meta.aiInterjectionRatio * 100).toFixed(1)}%</span>}
            {meta.communityCohesion != null && <span className="tag tag-muted">凝聚度 {meta.communityCohesion.toFixed(2)}</span>}
            {meta.peakTensionTurn != null && <span className="tag tag-red-outline">竞争峰值 T{meta.peakTensionTurn}</span>}
          </div>
        </div>
        <div className="panel-body stack-md">
          <DataTable>
            <thead>
              <tr>
                <th>成员</th>{room ? <>
                  <th>发出</th><th>收到</th><th>发出提及</th><th>发出引用</th><th>互动对象</th>
                </> : <><th>角色</th><th>互动轮次</th><th>权重</th><th>中心性</th>
                <th>注视度</th><th>平均 κ_comp</th><th>最大 p_K</th></>}
              </tr>
            </thead>
            <tbody>
              {nodes.map(n => (
                <tr key={n.id} className={`is-clickable ${n.id === current?.id ? 'is-selected' : ''}`}
                  onClick={() => fromTable(n.id)}>
                  <td><button className="row-label">{n.label}</button>{' '}
                    {n.communityLabel && <span className="tag tag-cobalt-outline">{n.communityLabel}</span>}
                  </td>
                  {n.peer ? <>
                    <td>{n.peer.sent}</td><td>{n.peer.received}</td><td>{n.peer.mentions}</td>
                    <td>{n.peer.replies}</td><td>{n.peer.contacts}</td>
                  </> : <><td><span className="tag tag-muted">{n.roleBadge}</span></td>
                  <td>{n.turnCount}</td><td>{n.weight.toFixed(2)}</td><td>{n.centrality.toFixed(2)}</td>
                  <td>{n.audienceGaze.toFixed(2)}</td>
                  <td style={{ color: (n.meanKappaComp ?? 0) >= .1 ? 'var(--accent-red)' : undefined }}>{n.meanKappaComp?.toFixed(3) ?? '—'}</td>
                  <td style={{ color: (n.maxPK ?? 0) >= .7 ? 'var(--accent-red)' : undefined }}>{n.maxPK?.toFixed(3) ?? '—'}</td></>}
                </tr>
              ))}
            </tbody>
          </DataTable>
          <details className="edge-ledger">
            <summary>{room ? '当前连线与次数' : '当前连线与张力'}（{scene.edges.length}）</summary>
            {scene.edges.map((e, i) => (
              <button key={i} onClick={() => { pick(undefined, e); root.current?.scrollIntoView({ block: 'start' }); }}>
                <span>{names.get(e.source)} → {names.get(e.target)} · {kinds[e.kind]}</span>
                <span className="meter-track">
                  <span className={`meter-fill ${tense(e) ? 'is-red' : ''}`}
                    style={{ width: `${Math.min(100, (room ? e.weight : e.tension ?? 0) * 100)}%` }} />
                </span>
                <span>{e.count == null ? e.tension?.toFixed(2) ?? '—' : e.count + ' 次'}</span>
              </button>
            ))}
          </details>
        </div>
      </section>
    </>
  );
}
