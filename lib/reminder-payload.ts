import {reminders,LEAD_DAYS,OVERDUE_DAYS} from './reminders.ts';
import {translate} from './localization.ts';
import {languages} from './i18n.ts';
import {fractionDigits,currencyScale} from './countries.ts';
import type {Data} from './finance.ts';
// Open financial reminders across profiles, already worded in the person's language: what the Android app
// schedules as notifications. The server builds it for accounts (/api/reminders); guest mode builds it on the phone.
export function reminderPayload(profiles:{id:string;name:string;currency:string}[],dataFor:(id:string)=>Data,lang:string,today:string){
 const locale=languages[lang]?.locale||'en-IN',tr=(k:string,...v:unknown[])=>translate(lang,k,...v),multi=profiles.length>1;
 const money=(n:number,c:string)=>new Intl.NumberFormat(locale,{style:'currency',currency:c,minimumFractionDigits:fractionDigits(c),maximumFractionDigits:fractionDigits(c)}).format(n/currencyScale(c));
 const items=profiles.flatMap(p=>reminders(dataFor(p.id),p.currency,today).map(x=>({id:p.id+':'+x.id,due:x.due,view:x.view,profile:p.id,
  title:tr(x.kind==='card'?'{0} payment due':x.kind==='goal'?'{0} goal deadline':'{0} is due',x.name),
  body:(x.kind==='goal'?tr('{0} still to save',money(x.amount,x.currency)):money(x.amount,x.currency))+(multi?' · '+p.name:'')})));
 return {today,leadDays:LEAD_DAYS,overdueDays:OVERDUE_DAYS,items,labels:{inDays:tr('Due in {0} days'),tomorrow:tr('Due tomorrow'),today:tr('Due today'),overdue:tr('Overdue by {0} days'),overdueOne:tr('Overdue by 1 day')}};
}
