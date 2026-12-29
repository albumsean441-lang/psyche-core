import * as React from 'react';

const h=React.createElement;
const names:Record<string,string>={
  observed:'仅观察',dropped:'已拦截',queued:'已入队',delivered:'确认送达',pending:'等待投递',dry_run:'试运行',
  cancelled:'已撤销',expired:'已过期',channel_gone:'目标失效',channel_ignored:'渠道未投递',unverified:'无法确认',
  morning_wake:'晨间问候',floating_meal:'饭点分享',anniversary:'纪念日',open_followup:'续聊',
  calendar_share:'日程分享',reminiscence:'回忆',other:'其他',
  research_bypass:'研究模式跳过审核',empty:'草稿过短',manipulation:'催促回应',nagging:'无依据的提醒',
  duplicate:'近期重复',rewrite_unsafe:'改写未通过',judge_parse_error:'裁判结果无效',judge_error:'裁判不可用',
  rubric:'本地规则未通过',rubric_ok:'本地规则通过',llm_judge:'模型审核',unknown:'历史判定',
  quiet_hours:'安静时段',role_sleeping:'角色睡眠中',wake_grace_active:'刚醒来',closing_silence_hold:'已结束对话',
  post_reply_cooldown:'刚收到回复',daily_contact_cap_reached:'达到当日上限',unanswered_backoff_cap:'暂缓继续联系',
  preview_daily_cap:'观察已达每日上限',preview_cooldown:'观察间隔内',no_new_trigger:'没有新触发条件',
  observe_mode_would_send:'生成了观察候选',min_gap_not_elapsed:'未达到最小间隔',
};
type Counts=Record<string,number>;
export type ContactView={
  total:number;counts:Counts;items:{at:string;trigger:string;decision:string;category:string;mode:string;
    score:number|null;rewritten:boolean;result?:string}[];
  outbox:{total:number;counts:Counts};candidates:{total:number;reviewed:number};
};
export function ContactAudit({view,zh,clock}:{view:ContactView;zh:boolean;clock?:{at:string;data?:{reason?:string}}}) {
  const {counts:c,candidates:q,outbox:o}=view;
  const label=(k:string)=>zh?names[k]??'其他':k.replaceAll('_',' ');
  const list=(obj:Counts)=>Object.entries(obj).filter(([,value])=>value>0).map(([k,v])=>label(k)+' '+v).join('　');
  const why=clock?.data?.reason?.split('(')[0];
  return h('details',{style:{marginBlock:12,overflowWrap:'anywhere'}},
    h('summary',{style:{cursor:'pointer',fontWeight:600}},zh?
      '主动联系审计 · 待阅 '+(q.total-q.reviewed)+' 条，已阅 '+q.reviewed+' 条':
      'Outreach review · '+(q.total-q.reviewed)+' unread, '+q.reviewed+' reviewed'),
    h('p',null,zh?'定时检查只生成观察候选。已阅不会入队，跳过审核不计分。':'Scheduled checks only produce previews. Reading never queues them. Bypasses are unscored.'),
    clock && why && h('p',null,(zh?'最近检查 · ':'Last check · ')+new Date(clock.at).toLocaleString()+' · '+label(why)),
    h('strong',null,(zh?'近期草稿判定 · ':'Draft decisions · ')+view.total),
    h('p',null,list({observed:c.observed,dropped:c.dropped,queued:c.queued})||(zh?'暂无草稿':'No drafts')),
    h('p',null,zh?'其中跳过审核 '+c.bypassed+' 次，改写入队 '+c.rewritten+' 次，已核对送达 '+c.delivered+' 次。':
      c.bypassed+' unscored bypasses, '+c.rewritten+' rewrites, '+c.delivered+' verified deliveries.'),
    h('strong',null,(zh?'发件箱 · ':'Outbox · ')+o.total),
    h('p',null,list(o.counts)||(zh?'暂无队列记录':'No queued messages')),
    h('p',null,zh?'两个统计各取本范围最近 100 条。发件箱还包括手动测试、后台任务等消息。':'Each window covers up to 100 records. Outbox includes manual tests and tasks.'),
    ...view.items.map((entry,i)=>h('div',{key:entry.at+i,style:{paddingBlock:7,borderTop:'1px solid #8884'}},
      h('div',null,new Date(entry.at).toLocaleString()+' · '+label(entry.trigger)),
      h('div',null,[label(entry.category)+(entry.score==null?'':' '+entry.score+'/100'),
        entry.rewritten?(zh?'改写入队':'Rewritten'):label(entry.decision),entry.result&&label(entry.result)].filter(Boolean).join(' · ')))));
}
