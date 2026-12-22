import {balance,newestFirst,totals,type Data} from './finance.ts';
import {reminders} from './reminders.ts';
import {translate} from './localization.ts';
import {languages} from './i18n.ts';
import {fractionDigits,currencyScale} from './countries.ts';
// What the TWMG watch app shows, for the active profile, already formatted and worded in the person's language,
// so the watch needs no currency or translation logic of its own. The Android app sends it to the paired watch
// (WatchSync.kt) whenever it changes. Kept small: a few accounts, transactions and due items, no notes or ids.
export const WATCH_LIMITS={accounts:8,recent:6,due:5};
export type WatchSummary={v:1;profile:string;currency:string;today:string;month:{label:string;spent:string;income:string};
 accounts:{name:string;emoji?:string;balance:string;negative:boolean}[];
 recent:{name:string;date:string;amount:string;type:'income'|'expense'|'transfer'}[];
 due:{name:string;when:string;amount:string;overdue:boolean}[];
 labels:Record<'spent'|'income'|'accounts'|'recent'|'due'|'none'|'empty',string>};
const daysBetween=(a:string,b:string)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/864e5);
export function watchSummary(profile:{name:string;currency:string},data:Data,lang:string,today:string):WatchSummary{
 const locale=languages[lang]?.locale||'en-IN',tr=(k:string,...v:unknown[])=>translate(lang,k,...v);
 const money=(n:number,c:string)=>new Intl.NumberFormat(locale,{style:'currency',currency:c,minimumFractionDigits:fractionDigits(c),maximumFractionDigits:fractionDigits(c)}).format(n/currencyScale(c));
 const day=(iso:string)=>new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(iso+'T00:00:00Z'));
 const month=today.slice(0,7),inMonth=totals(data.transactions.filter(t=>t.date.startsWith(month)));
 const due=reminders(data,profile.currency,today).sort((a,b)=>a.due.localeCompare(b.due)).slice(0,WATCH_LIMITS.due).map(r=>{
  const d=daysBetween(today,r.due);
  const when=d<-1?tr('Overdue by {0} days',-d):d===-1?tr('Overdue by 1 day'):d===0?tr('Due today'):d===1?tr('Due tomorrow'):tr('Due in {0} days',d);
  return {name:r.name,when,amount:money(r.amount,r.currency),overdue:d<0};
 });
 return {v:1,profile:profile.name,currency:profile.currency,today,
  month:{label:new Intl.DateTimeFormat(locale,{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T00:00:00Z')),spent:money(inMonth.expense,profile.currency),income:money(inMonth.income,profile.currency)},
  accounts:data.accounts.slice(0,WATCH_LIMITS.accounts).map(a=>{const b=balance(a,data.transactions);return {name:a.name,...(a.emoji?{emoji:a.emoji}:{}),balance:money(b,a.currency),negative:b<0};}),
  recent:[...data.transactions].sort(newestFirst).slice(0,WATCH_LIMITS.recent).map(t=>({name:t.name,date:day(t.date),type:t.type,amount:(t.type==='expense'?'−':t.type==='income'?'+':'')+money(t.amount,data.accounts.find(a=>a.id===t.account)?.currency||profile.currency)})),
  due,
  labels:{spent:tr('Spent'),income:tr('Income'),accounts:tr('Accounts'),recent:tr('Recent transactions'),due:tr('Coming up'),none:tr('Nothing due soon'),empty:tr('No transactions yet')}};
}
