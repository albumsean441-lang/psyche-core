import { useState } from 'react';
import { Crystal, Icon } from '../../Visuals';
import type { SnaNode, SnaEdge, TurnMetricRecord } from '../../types/protocol';
import { nodeColor, type Display } from './AtlasCanvas';
import { incident, kinds, opposite, shortName, tense, type Scene } from './graph';

export type Panel = 'detail' | 'people' | 'settings';

export function Excerpt({ turn }: { turn: TurnMetricRecord }) {
  const live = !!turn.observedRoleId;
  const outcome = turn.outcomeCode === 'DELIVERED_OK' ? '完整送达' :
    turn.missingnessClass === 'STRUCTURAL_MISSING' ? '结构缺失' :
    turn.outcomeCode.startsWith('VOLUNTARY_SILENCE_') ? '主动静默' : '其他结果';
  return (
    <div className="atlas-excerpt">
      <small>T{turn.turnNo} · {turn.fieldType === 'private_dm' ? '私聊' : turn.fieldType === 'public_group' ? '群聊' : '隔离会话'} · {outcome}</small>
      {live ? <p>{turn.ts} · {turn.gateReason}</p> : <>
        <p>{turn.userText}</p>
        {turn.botReply && <p className="atlas-answer">{turn.botReply}</p>}
      </>}
    </div>
  );
}

interface Props {
  panel: Panel;
  setPanel: (panel: Panel) => void;
  all: readonly SnaNode[];
  scene: Scene;
  current?: SnaNode;
  link?: SnaEdge;
  frame?: TurnMetricRecord;
  turns: readonly TurnMetricRecord[];
  onMember: (id: string) => void;
  onEdge: (edge?: SnaEdge) => void;
  onCircle: (id: string) => void;
  onFrame: (frame: TurnMetricRecord) => void;
  display: Display;
  onDisplay: (options: Display) => void;
  confirmed: boolean;
  peer: boolean;
}

const terms = { names: '显示成员名称', arrows: '标出连线方向', ambience: '星点与节点光晕' };

export function Inspector({
  panel, setPanel, all, scene, current, link, frame, turns,
  onMember, onEdge, onCircle, onFrame, display, onDisplay, confirmed, peer,
}: Props) {
  const [query, setQuery] = useState('');
  const byId = new Map(all.map(n => [n.id, n]));
  const matches = all.filter(n => (n.label + ' ' + n.id).toLowerCase().includes(query.toLowerCase().trim()));
  const related = current ? scene.edges.filter(e => incident(e, current.id)).sort((a, b) => b.weight - a.weight) : [];
  const connections = new Set(related.map(e => opposite(e, current!.id))).size;
  const a = link && byId.get(link.source);
  const b = link && byId.get(link.target);
  const isAgent = current?.role === 'ai_agent';
  const recent = current ? turns.filter(t => isAgent ? t.outcomeCode === 'DELIVERED_OK' : t.speakerId === current.id)
    .slice(-4).reverse() : [];
  const visiblePanel = panel === 'detail' && !current && !link ? 'people' : panel;
  return (
    <aside className="atlas-inspector" aria-label="图谱详情">
      <nav className="atlas-tabs" aria-label="图谱侧栏">
        <button aria-pressed={visiblePanel === 'detail'} disabled={!current && !link} onClick={() => setPanel('detail')}>
          <Icon name="orbit" size={15} />详情
        </button>
        <button aria-pressed={visiblePanel === 'people'} onClick={() => setPanel('people')}>
          <Icon name="search" size={15} />成员 {all.length}
        </button>
        <button aria-pressed={visiblePanel === 'settings'} onClick={() => setPanel('settings')}>
          <Icon name="config" size={15} />显示
        </button>
      </nav>
      <div className="atlas-content" key={visiblePanel + (link ? 'line' : visiblePanel === 'detail' ? current?.id : '')}>
        {visiblePanel === 'settings' ? (
          <>
            <h3>画布显示</h3>
            {(Object.keys(terms) as (keyof Display)[]).map(k => (
              <label key={k} className="atlas-toggle">
                {terms[k]}<input type="checkbox" checked={display[k]}
                  onChange={e => onDisplay({ ...display, [k]: e.target.checked })} />
              </label>
            ))}
            <h4>阅读图谱</h4>
            {peer ? <>
              <p>金色表示明确提及，紫色表示引用回复。箭头从发言人指向互动对象。点线查看次数和反向互动。</p>
              <p>拖动进度条按北京时间查看每天的摘要。缺少记录时不推算关系。全图和环形图按汇总位置排列。</p>
            </> : <><p>节点大小随权重变化，菱形代表 AI，圆点代表成员。暖红色线代表张力达到 0.45 或存在试探标记，虚线表示注视。</p>
            <p>箭头沿用数据中的方向。{confirmed ? '成员指向角色，表示该成员收到角色的确认回复。' : '点线可看来源和两端成员。'}</p>
            </>}
            <p>拖节点调整位置，拖空白平移，滚轮或双指缩放。点空白返回全图。显示选项保存在当前浏览器。</p>
            {!peer && <p>轮次定位仅高亮已匹配的发言人。静态连线始终来自当前数据集的汇总。</p>}
          </>
        ) : visiblePanel === 'people' ? (
          <>
            <label className="atlas-search"><Icon name="search" size={16} />
              <input type="search" aria-label="搜索成员" placeholder="查找名称或 ID" value={query} onChange={e => setQuery(e.target.value)} />
            </label>
            {!matches.length && <p>没有匹配的成员</p>}
            {matches.map(n => (
              <button key={n.id} className="atlas-person" aria-pressed={n.id === current?.id} onClick={() => onMember(n.id)}>
                <i style={{ background: nodeColor(n) }} />
                <span>{n.label}<small>{peer ? '群内代号 ' + n.id.slice(0, 6) : n.id}</small></span>
                <small>{n.turnCount} {peer ? '次' : '轮'}</small>
              </button>
            ))}
          </>
        ) : link && a && b ? (
          <>
            <button className="atlas-back" onClick={() => onEdge()}><Icon name="back" size={15} />返回成员</button>
            <h4>连线详情 · {kinds[link.kind]}</h4>
            <div className="atlas-pair">
              <button onClick={() => onMember(a.id)}>{a.label}</button><span>→</span>
              <button onClick={() => onMember(b.id)}>{b.label}</button>
            </div>
            <div className="atlas-stats">
              {peer ? <>
                <span><b>{link.count}</b>此方向{kinds[link.kind]}</span>
                <span><b>{scene.edges.find(e => e.source === b.id && e.target === a.id && e.kind === link.kind)?.count ?? '—'}</b>反向{kinds[link.kind]}</span>
              </> : <>
                <span><b>{link.weight.toFixed(3)}</b>连线权重</span>
                <span><b>{link.tension?.toFixed(3) ?? '—'}</b>张力</span>
              </>}
            </div>
            <h4>记录依据</h4>
            {peer && <p>{link.kind === 'reply' ? '通过本群原消息编号匹配到被引用者。' : '来自 QQ 返回的成员提及字段。'}这里只保留计数。</p>}
            <p>{confirmed ? link.label.replace(/^(\d+) confirmed replies$/, '已确认回复 $1 次') : link.label}</p>
            {confirmed && <p>仅统计角色向成员完整送达的回复。箭头按接口中的成员 → 角色绘制。</p>}
            <h4>切换关系圈</h4>
            {(a === b ? [a] : [a, b]).map(n => <button key={n.id} className="atlas-person" onClick={() => onCircle(n.id)}>
              <i style={{ background: nodeColor(n) }} /><span>{n.label}</span><Icon name="orbit" size={16} />
            </button>)}
          </>
        ) : current && (
          <>
            <div className="atlas-identity">
              <div className="atlas-portrait" style={{ color: nodeColor(current) }}>
                {isAgent ? <Crystal /> : shortName(current.label, 2).replace(/…$/, '')}
              </div>
              <div>
                <small>{isAgent ? 'AI 角色' : current.role === 'bystander' ? '旁观者' : '成员'}{current.communityLabel && ' · ' + current.communityLabel}</small>
                <h3>{current.label}</h3>
                <small>{peer ? '群内代号 ' + current.id.slice(0, 6) : current.id}</small>
              </div>
            </div>
            {frame && <Excerpt turn={frame} />}
            <div className="atlas-stats">
              {current.peer ? <>
                <span><b>{current.peer.sent}</b>发出</span>
                <span><b>{current.peer.received}</b>收到</span>
                <span><b>{current.peer.contacts}</b>互动对象</span>
              </> : <><span><b>{current.turnCount}</b>互动轮次</span>
              <span><b>{connections}</b>图中关联</span>
              <span><b>{current.weight.toFixed(2)}</b>权重</span></>}
            </div>
            <div className="atlas-list-title"><h4>相关连线 · {related.length}</h4>
              <button onClick={() => onCircle(current.id)}>查看关系圈 <Icon name="arrow" size={13} /></button>
            </div>
            {!related.length && <p>当前范围暂无关联记录。</p>}
            {related.map((e, i) => {
              const person = byId.get(opposite(e, current.id))!;
              return (
                <div key={i} className="atlas-relation">
                  <button onClick={() => onMember(person.id)}><i style={{ background: nodeColor(person) }} />
                    <span>{person.label}</span><em>{current.id === e.source ? '→' : '←'}</em>
                  </button>
                  <button aria-label={`查看与${person.label}的${kinds[e.kind]}连线`} className={tense(e) ? 'hot' : ''}
                    onClick={() => onEdge(e)}>{kinds[e.kind]}{peer && ' ' + e.count}<Icon name="arrow" size={14} /></button>
                </div>
              );
            })}
            {!peer && <details className="atlas-detail">
              <summary>更多指标与近期轮次</summary>
              <p>{current.roleBadge} · {current.fieldAffinity}</p>
              <p>中心性 {current.centrality.toFixed(2)} · 竞争均值 {current.meanKappaComp?.toFixed(3) ?? '—'} · 最大 p_K {current.maxPK?.toFixed(3) ?? '—'}</p>
              {recent.map(t => (
                <div key={t.turnNo} className="atlas-record">
                  <Excerpt turn={t} />
                  <button onClick={() => onFrame(t)}>定位 T{t.turnNo}</button>
                </div>
              ))}
            </details>}
          </>
        )}
      </div>
    </aside>
  );
}
