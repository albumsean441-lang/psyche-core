import * as React from 'react';
import { ContactAudit,type ContactView } from './contact-audit.ts';

const h = React.createElement;
type Scope = {role:string;audience:string;key:string};
type Item = {id:string;kind:string;body:string;person_id?:string;created_at:string;reviewed_at?:string};
type View = {scopes:Scope[];scope?:string;items:Item[];more?:boolean;stats:{name:string;at:string;data?:{reason?:string}}[];costs:object[];
  contact?:ContactView;
  counts?:{generated:number;reported:number;scored:number};outcomes:object[];
  calendar:{itemId:string;title:string;startAt:string;endAt:string}[];
  theta?:{theta_hash:string;user_disclosed_at?:string}};
const labels:Record<string,string> = {contact:'主动联系',relationship:'关系约定',diary:'模拟日记',dream:'模拟梦境',
  anniversary:'纪念日线索',skill:'技能草稿',model:'个人模型',concept:'概念',rsi:'RSI 离线回放',persona:'L0 人格草稿'};
export function ReviewPanel({zh,disabled}:{zh:boolean;disabled:boolean}) {
  const [view,setView]=React.useState<View>();
  const [busy,setBusy]=React.useState(false);
  const [error,setError]=React.useState(false);
  const [offset,setOffset]=React.useState(0);
  const [scope,select]=React.useState('');
  const [open,toggle]=React.useState(false);
  const self = view?.scopes.find(s=>s.key===view.scope)?.audience==='role_self';
  async function sync(key=scope, skip=offset, action?:string, id?:string, extra?:object) {
    if (busy || (action && disabled)) return;
    setBusy(true); setError(false);
    try {
      const res=await fetch('/api/companion/review?scope='+encodeURIComponent(key)+'&offset='+skip,{
        cache:'no-store',credentials:'same-origin',...(action ? {method:'POST',headers:{'X-Psyche-Settings':'1',
          'Content-Type':'application/json'},body:JSON.stringify({action,id,...extra})} : {})});
      if (!res.ok) throw Error();
      const data:View=await res.json();
      select(data.scope ?? '');setView(data);setOffset(skip);
    } catch {setError(true);} finally {setBusy(false);}
  }
  const button=(label:string,fn:()=>void,write=false)=>h('button',{type:'button',className:'dcl-btn',
    disabled:busy || (write && disabled),onClick:fn},label);
  const row=(...children:React.ReactNode[])=>h('div',{style:{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',marginBlock:10}},...children);
  const pretty=(obj:unknown)=>h('pre',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:310,overflowY:'auto'}},JSON.stringify(obj,null,2));
  const calendar=()=>h('form',{onSubmit:(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    const f=new FormData(event.currentTarget);
    const iso=(k:string)=>new Date(String(f.get(k))).toISOString();
    void sync(scope,0,'calendar',undefined,{title:f.get('title'),start:iso('start'),end:iso('end')});
  }},row(h('input',{required:true,name:'title',maxLength:64,placeholder:zh?'角色公共日程':'Public role event'}),
    ...['start','end'].map(name=>h('input',{key:name,type:'datetime-local',required:true,name,'aria-label':name})),
    h('button',{type:'submit',className:'dcl-btn',disabled:busy||disabled},zh?'加入日程':'Schedule')));
  return h('section',{className:'dcl-card'},row(h('strong',null,zh?'运行观察与候选审核':'Observations and review'),
    button(open?(zh?'收起':'Close'):(zh?'查看':'Open'),()=>{toggle(!open);if(!open)void sync();})),
    open && h(React.Fragment,null,
      h('p',null,zh?'候选保留 30 天。标记已阅不会发送消息、注册技能或应用策略。':'Kept for 30 days. Review never sends, registers skills or applies policies.'),
      error && h('p',{role:'alert'},zh?'操作失败，请刷新后重试。':'Failed. Refresh and retry.'),
      row(h('select',{value:scope,disabled:busy,onChange:(ev:React.ChangeEvent<HTMLSelectElement>)=>void sync(ev.target.value,0)},
        view?.scopes.map(s=>h('option',{key:s.key,value:s.key},s.role+' · '+s.audience))),button(zh?'刷新':'Refresh',()=>void sync())),
      view?.counts && row(zh?'近 24 小时生成 '+view.counts.generated+' 次，供应商用量 '+(view.counts.reported||0)+' 次，带决断分数 '+view.counts.scored+' 次。':'Generated in 24 h · '+view.counts.generated),
      view?.contact && h(ContactAudit,{key:view.scope,zh,view:view.contact,clock:view.stats.find(s=>s.name==='contact')}),
      view?.scope && h('details',null,h('summary',null,zh?'回执、算法结果与角色任务用量':'Outcomes, observations and role usage'),
        pretty({outcomes:view.outcomes,observation:view.stats,roleCosts:view.costs})),
      self && h('details',null,h('summary',null,zh?'角色日程与治理快照':'Schedule and governance'),
        h('p',null,zh?'角色日程对这个角色的所有会话生效，请勿填写个人信息。':'Public to all conversations of this role.'),calendar(),
        view?.calendar.map(c=>h('div',{key:c.itemId},row(c.title,new Date(c.startAt).toLocaleString(),new Date(c.endAt).toLocaleString(),
          button(zh?'取消':'Cancel',()=>void sync(scope,0,'cancel',c.itemId),true)))),
        view?.theta && pretty(view.theta),view?.theta && !view.theta.user_disclosed_at &&
        button(zh?'登记本次已披露':'Record disclosure',()=>{if(window.confirm(zh?'仅在已实际向用户披露此快照时确认。此操作会写入披露时间。':'Confirm actual disclosure to the user?'))
          void sync(scope,0,'disclosed',view.theta?.theta_hash);},true)),
      view && !view.items.length && h('p',null,zh?'当前范围还没有候选。':'No candidates in this scope.'),
      view?.items.map(item=>h('details',{key:item.id,style:{marginBlock:10}},h('summary',null,
        (item.reviewed_at?'✓ ':'')+(zh?labels[item.kind]??item.kind:item.kind)+' · '+new Date(item.created_at).toLocaleString()),
        pretty({person:item.person_id,content:JSON.parse(item.body)}),
        row(!item.reviewed_at && button(zh?'标记已阅':'Mark reviewed',()=>void sync(scope,0,'review',item.id),true),
          button(zh?'删除候选':'Delete',()=>{if(window.confirm(zh?'删除这条候选？':'Delete this candidate?'))void sync(scope,0,'delete',item.id);},true)))),
      row(offset>0 && button(zh?'上一页':'Previous',()=>void sync(scope,offset-10)),view?.more && button(zh?'下一页':'Next',()=>void sync(scope,offset+10)))));
}
