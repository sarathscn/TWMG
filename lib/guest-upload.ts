import type {Item,Transaction} from './finance.ts';
import type {Records} from './record-rules.ts';
// Moving guest data into an account after signing in. Each record is saved through the normal API, so the
// server checks it exactly as if it had been entered online. The order matters: what a record links to is
// saved before it, money comes in before it goes out (cash balances never dip below zero on the way), and
// shared groups get their linked expenses from the transactions themselves. Records already on the server
// with the same content are skipped, so an upload that stopped part way can simply run again.
export type UploadStep={kind:string;value:Record<string,any>;label:string};
const lower=(s:unknown)=>String(s||'').trim().toLowerCase();
function same(a:unknown,b:unknown):boolean{if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;if(Array.isArray(a)!==Array.isArray(b))return false;if(Array.isArray(a))return a.length===(b as unknown[]).length&&a.every((x,i)=>same(x,(b as unknown[])[i]));const ka=Object.keys(a).filter(k=>(a as any)[k]!==undefined),kb=Object.keys(b).filter(k=>(b as any)[k]!==undefined);return ka.length===kb.length&&ka.every(k=>same((a as any)[k],(b as any)[k]));}
const without=(r:Record<string,any>,...keys:string[])=>{const o={...r};for(const k of keys)delete o[k];return o};
const rank={income:0,transfer:1,expense:2} as const;

export function uploadSteps(guest:Records,server:Records):UploadStep[]{
 const steps:UploadStep[]=[],onServer=(kind:keyof Records,id:string)=>(server[kind]||[]).find((x:any)=>x.id===id);
 const add=(kind:keyof Records,value:Record<string,any>,ignore:string[]=[])=>{const cur=onServer(kind,value.id);if(cur&&same(without(cur,...ignore),without(value,...ignore)))return;steps.push({kind,value,label:String(value.name||value.provider||value.party||kind)});};
 // Categories link by name: one the account already has (its defaults) is not added twice.
 for(const c of guest.categories)if(!server.categories.some((x:any)=>lower(x.name)===lower(c.name)))add('categories',c);
 // Payment methods link by id: a guest method the account already has (same name and country) is mapped onto it.
 const methods=new Map<string,string>();
 for(const m of guest.paymentMethods){const match=server.paymentMethods.find((x:any)=>x.country===m.country&&lower(x.name)===lower(m.name));if(match)methods.set(m.id,match.id);else add('paymentMethods',m,['custom','source']);}
 for(const a of guest.accounts)add('accounts',a);
 // Group membership on a party is set by the server from the groups themselves.
 for(const p of guest.parties)add('parties',without(p,'sharedGroupIds','autoCreated'),['sharedGroupIds','autoCreated']);
 for(const kind of ['recurring','budgets','goals','debts','loans','payLater'] as const)for(const r of guest[kind])add(kind,r);
 // Shared groups first without the expenses that come from transactions (the server adds those as each
 // transaction is saved), then once more at the end in full, for settlements and anything else.
 const groups=guest.shared as Item[];
 for(const g of groups){if(onServer('shared',g.id))continue;if(!g.expenses){add('shared',g);continue;}
  const own=g.expenses.filter(e=>!e.transactionId),total=own.reduce((s,e)=>s+e.amount,0);
  steps.push({kind:'shared',value:{...g,expenses:own,amount:total,paid:Math.min(g.paid||0,total)},label:g.name});}
 const txs=[...guest.transactions as Transaction[]].sort((a,b)=>rank[a.type]-rank[b.type]||a.date.localeCompare(b.date)||(a.time||'').localeCompare(b.time||''));
 for(const t of txs){const value:Record<string,any>=without(t as any,'paymentMethodName');if(t.paymentMethod&&methods.has(t.paymentMethod))value.paymentMethod=methods.get(t.paymentMethod);add('transactions',value,['paymentMethodName']);}
 for(const g of groups){const cur=onServer('shared',g.id);if(cur&&same(cur,g))continue;const first=steps.find(s=>s.kind==='shared'&&s.value.id===g.id);if(first&&same(first.value,g))continue;steps.push({kind:'shared',value:g as any,label:g.name});}
 return steps;
}
// A profile the account can take guest data into without mixing it with records already there.
export const emptyProfile=(r:Records)=>(['accounts','transactions','budgets','goals','debts','shared','recurring','parties','loans','payLater'] as const).every(k=>!(r[k]||[]).length);
