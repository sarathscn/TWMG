import {balance,categories as defaultCategories,newestFirst,totals,type Data} from './finance.ts';
import {reminders} from './reminders.ts';
import {translate} from './localization.ts';
import {languages} from './i18n.ts';
import {fractionDigits,currencyScale} from './countries.ts';
// What the TWMG watch app shows, for the active profile, already formatted and worded in the person's language,
// so the watch needs no currency or translation logic of its own. The Android app sends it to the paired watch
// (WatchSync.kt) whenever it changes. Kept small: a few accounts, transactions and due items. No notes, card digits
// or other record details; account ids only so an expense added on the watch can name its account.
export const WATCH_LIMITS={accounts:8,recent:6,due:5,categories:12};
export type WatchSummary={v:1;profile:string;profileId:string;mode:'account'|'guest';currency:string;today:string;month:{label:string;spent:string;spentShort:string;income:string};
 // What quick add on the watch picks from: account ids and money scale (minor units per unit), and category names.
 pick:{accounts:{id:string;name:string;currency:string;scale:number}[];categories:string[]};
 accounts:{name:string;emoji?:string;balance:string;negative:boolean}[];
 recent:{name:string;date:string;amount:string;type:'income'|'expense'|'transfer'}[];
 due:{name:string;when:string;amount:string;overdue:boolean}[];
 labels:Record<'spent'|'income'|'accounts'|'recent'|'due'|'none'|'empty'|'add'|'amount'|'category'|'account'|'sent'|'queued'|'failed'|'spentMonth'|'next',string>};
const daysBetween=(a:string,b:string)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/864e5);
export function watchSummary(profile:{id:string;name:string;currency:string},data:Data,lang:string,today:string,mode:'account'|'guest'='account'):WatchSummary{
 const locale=languages[lang]?.locale||'en-IN',tr=(k:string,...v:unknown[])=>translate(lang,k,...v);
 const money=(n:number,c:string)=>new Intl.NumberFormat(locale,{style:'currency',currency:c,minimumFractionDigits:fractionDigits(c),maximumFractionDigits:fractionDigits(c)}).format(n/currencyScale(c));
 const day=(iso:string)=>new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(iso+'T00:00:00Z'));
 const month=today.slice(0,7),inMonth=totals(data.transactions.filter(t=>t.date.startsWith(month)));
 const due=reminders(data,profile.currency,today).sort((a,b)=>a.due.localeCompare(b.due)).slice(0,WATCH_LIMITS.due).map(r=>{
  const d=daysBetween(today,r.due);
  const when=d<-1?tr('Overdue by {0} days',-d):d===-1?tr('Overdue by 1 day'):d===0?tr('Due today'):d===1?tr('Due tomorrow'):tr('Due in {0} days',d);
  return {name:r.name,when,amount:money(r.amount,r.currency),overdue:d<0};
 });
 // Most used categories in the last 90 days first, then the rest of the profile's (or the default) list.
 const since=new Date(Date.parse(today+'T00:00:00Z')-90*864e5).toISOString().slice(0,10),use=new Map<string,number>();
 for(const t of data.transactions)if(t.type==='expense'&&t.date>=since)use.set(t.category,(use.get(t.category)||0)+1);
 const names=[...new Set([...[...use.entries()].sort((a,b)=>b[1]-a[1]).map(e=>e[0]),...(data.categories?.length?data.categories.map(c=>c.name):defaultCategories)])].filter(Boolean).slice(0,WATCH_LIMITS.categories);
 return {v:1,profile:profile.name,profileId:profile.id,mode,currency:profile.currency,today,
  month:{label:new Intl.DateTimeFormat(locale,{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T00:00:00Z')),spent:money(inMonth.expense,profile.currency),spentShort:new Intl.NumberFormat(locale,{style:'currency',currency:profile.currency,notation:'compact',maximumFractionDigits:1}).format(inMonth.expense/currencyScale(profile.currency)),income:money(inMonth.income,profile.currency)},
  accounts:data.accounts.slice(0,WATCH_LIMITS.accounts).map(a=>{const b=balance(a,data.transactions);return {name:a.name,...(a.emoji?{emoji:a.emoji}:{}),balance:money(b,a.currency),negative:b<0};}),
  recent:[...data.transactions].sort(newestFirst).slice(0,WATCH_LIMITS.recent).map(t=>({name:t.name,date:day(t.date),type:t.type,amount:(t.type==='expense'?'−':t.type==='income'?'+':'')+money(t.amount,data.accounts.find(a=>a.id===t.account)?.currency||profile.currency)})),
  due,
  pick:{accounts:data.accounts.slice(0,WATCH_LIMITS.accounts).map(a=>({id:a.id,name:a.name,currency:a.currency,scale:currencyScale(a.currency)})),categories:names},
  labels:{spent:tr('Spent'),income:tr('Income'),accounts:tr('Accounts'),recent:tr('Recent transactions'),due:tr('Coming up'),none:tr('Nothing due soon'),empty:tr('No transactions yet'),add:tr('Add expense'),amount:tr('Amount'),category:tr('Category'),account:tr('Account'),sent:tr('Saved on your phone'),queued:tr('Sent. It will be added when TWMG opens on your phone.'),failed:tr('Could not reach your phone. Try again.'),spentMonth:tr('Spent this month'),next:tr('Next')}};
}
