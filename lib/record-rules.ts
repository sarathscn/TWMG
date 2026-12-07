import {validateTransaction,overdrawn,cashLikeTypes,isCashMethod,categoryRenameUpdates,groupMembers,removedMembers,withoutMembers,partySyncPlan,sharedEntries,type Account,type Item,type Party,type Transaction} from './finance.ts';
import {validateLinks} from './transaction-links.ts';
import {countryForCurrency} from './countries.ts';
import {categorySchema,paymentMethodSchema,defaultMethods} from './preferences.ts';
import {accountSchema,itemSchema,sharedSchema,partySchema,loanSchema,payLaterSchema,transactionSchema} from './record-schemas.ts';
import {creditChangeError,type CreditRecord} from './credit.ts';
// The rules for saving or deleting one record, shared by the server and by guest mode on the phone.
// Each call works out every record that changes with it (linked transactions, member parties, renamed
// categories) without writing anything: the server applies the result in one database transaction, and
// guest mode applies it to the copy kept on the device.
export const recordKinds=['accounts','transactions','budgets','goals','debts','shared','recurring','categories','paymentMethods','parties','loans','payLater'] as const;
export type RecordKind=typeof recordKinds[number];
export type Change={id:string;kind:string;data:Record<string,any>};
export type Removal={id:string;kind:string};
export type Plan={id:string;upserts:Change[];deletes:Removal[];touched:string[]};
export type ProfileContext={currency:string;country:string};
export type Records=Record<RecordKind,any[]>;
const newId=()=>crypto.randomUUID();
const partyChanges=(plan:ReturnType<typeof partySyncPlan>)=>({upserts:plan.upserts.map(p=>({id:p.id,kind:'parties',data:p as Record<string,any>})),deletes:plan.deletes.map(p=>({id:p.id,kind:'parties'}))});
export const isRecordKind=(k:unknown):k is RecordKind=>typeof k==='string'&&(recordKinds as readonly string[]).includes(k);

export function planDelete(data:Records,kind:RecordKind,id:string):Plan{
 if(kind==='accounts'&&data.transactions.some((t:Transaction)=>t.account===id||t.to===id))throw Error('This account has transaction history. Remove its transactions first.');
 if(kind==='transactions'){const gone=data.transactions.find((x:Transaction)=>x.id===id),over=gone?overdrawn(data.accounts as Account[],data.transactions,data.transactions.filter((x:Transaction)=>x.id!==id),[gone.account,gone.to]):[];if(over.length)throw Error(`Deleting this would take ${over[0].name} below zero. Cash and wallet balances can't be negative.`);}
 if(kind==='parties'){const party=data.parties.find((p:Party)=>p.id===id),group=party?.sharedGroupIds?.map((g:string)=>data.shared.find((x:Item)=>x.id===g)).find(Boolean);if(group)throw Error(`${party.name} is a member of ${group.name}. Remove them from the group first.`);}
 if(kind==='shared'){const before=data.shared.find((g:Item)=>g.id===id);if(before){const plan=partyChanges(partySyncPlan(data.parties,data.transactions,before,undefined));return {id,upserts:plan.upserts,deletes:[{id,kind},...plan.deletes],touched:[id]};}}
 return {id,upserts:[],deletes:[{id,kind}],touched:[id]};
}

export function planSave(data:Records,profile:ProfileContext,kind:RecordKind,input:Record<string,unknown>|undefined):Plan{
 let raw:any={...(input||{})};
 // Split groups: members who leave drop out of every split, including the account transactions
 // linked to the group, and the debt parties follow the member list.
 let groupSync:{before?:Item;transactions:Transaction[]}|undefined;
 if(kind==='shared'){const before=data.shared.find((g:Item)=>g.id===raw.id) as Item|undefined;
  const gone=before&&Array.isArray(raw.memberNames)?removedMembers(groupMembers(before),raw.memberNames):[];
  if(gone.length&&Array.isArray(raw.expenses))raw.expenses=withoutMembers(raw.expenses,gone);
  groupSync={before,transactions:[]};}
 const value:any=(kind==='loans'?loanSchema:kind==='payLater'?payLaterSchema:kind==='parties'?partySchema:kind==='categories'?categorySchema:kind==='paymentMethods'?paymentMethodSchema:kind==='accounts'?accountSchema:kind==='transactions'?transactionSchema:kind==='shared'?sharedSchema:itemSchema).parse({...raw,id:raw.id||newId()});
 if(groupSync){const g=value as Item;for(const t of data.transactions as Transaction[]){if(t.sharedGroupId!==g.id)continue;const e=g.expenses?.find(x=>x.transactionId===t.id);if(e?.participants&&JSON.stringify(e.participants)!==JSON.stringify(t.participants))groupSync.transactions.push({...t,participants:e.participants});}}
 if(kind==='loans'||kind==='payLater'){const problem=creditChangeError(data[kind].find((x:any)=>x.id===value.id) as CreditRecord|undefined,value as CreditRecord);if(problem)throw Error(problem);}
 if(kind==='parties'){const existing=data.parties.find((p:Party)=>p.id===value.id) as Party|undefined,v=value as Party;
  // Group links are managed here; editing a party by hand keeps it even after its groups go.
  if(existing?.sharedGroupIds?.length&&existing.name.trim().toLowerCase()!==v.name.trim().toLowerCase())throw Error('This person is a member of a shared group. Remove them from the group before renaming.');
  if(existing?.sharedGroupIds?.length)v.sharedGroupIds=existing.sharedGroupIds;else delete v.sharedGroupIds;delete v.autoCreated;}
 if(kind==='transactions'&&(value as Transaction).type!=='transfer'){delete value.to;delete value.received;}
 if(kind==='transactions'){validateTransaction(value as Transaction,data.accounts as Account[]);const t=value as Transaction;validateLinks(t,data as any,profile.currency);
  const prior=data.transactions.find((x:Transaction)=>x.id===t.id),src=data.accounts.find((a:Account)=>a.id===t.account);
  if(src&&t.type!=='transfer'&&(!prior||prior.account!==t.account||prior.paymentMethod!==t.paymentMethod)){const chosen=data.paymentMethods.find((m:any)=>m.id===t.paymentMethod);if(cashLikeTypes.includes(src.type)){if(chosen&&!isCashMethod(chosen.name))throw Error('Cash and wallet accounts record the Cash payment method.');if(!chosen){const country=src.country||countryForCurrency(src.currency,profile.country),cash=data.paymentMethods.find((m:any)=>isCashMethod(m.name)&&m.enabled&&m.country===country);if(cash)t.paymentMethod=cash.id;}}else if(chosen&&isCashMethod(chosen.name))throw Error('Cash payments must use a Cash or Wallet account.');}
  const over=overdrawn(data.accounts as Account[],data.transactions,[...data.transactions.filter((x:Transaction)=>x.id!==t.id),t],[t.account,t.to,prior?.account,prior?.to]);if(over.length)throw Error(`This would take ${over[0].name} below zero. Cash and wallet balances can't be negative.`);
  if(t.paymentMethod){const method=data.paymentMethods.find((m:any)=>m.id===t.paymentMethod);const previous=prior;const contextCountry=src?.country||countryForCurrency(src?.currency,profile.country);const keeping=previous?.paymentMethod===t.paymentMethod&&previous?.account===t.account;if(!method&&keeping){t.paymentMethodName=previous!.paymentMethodName;}else{if(!method||((!method.enabled||method.country!==contextCountry)&&!keeping))throw Error('Choose an enabled payment method for the account country.');t.paymentMethodName=keeping?(previous!.paymentMethodName||method.name):method.name}}else delete t.paymentMethodName;}
 if(kind==='accounts'){const existing=data.accounts.find((a:Account)=>a.id===value.id);if(existing&&existing.currency!==(value as Account).currency&&data.transactions.some((t:Transaction)=>t.account===value.id||t.to===value.id))throw Error('Currency cannot change once an account has transactions.');const next=value as Account,over=overdrawn(data.accounts as Account[],data.transactions,data.transactions,[next.id],[...data.accounts.filter((a:Account)=>a.id!==next.id),next]);if(over.length)throw Error(`${next.name} can't have a negative balance. Cash and wallet balances must stay at zero or above.`)}
 // Budgets and recurring bills link to a category by name, so a rename carries over to them.
 // Past transactions keep the category name they were recorded with.
 let renamed:ReturnType<typeof categoryRenameUpdates>=[];
 if(kind==='parties'||kind==='categories'||kind==='paymentMethods'){if(data[kind].some((x:any)=>x.id!==value.id&&x.name.trim().toLowerCase()===value.name.trim().toLowerCase()&&(kind!=='paymentMethods'||x.country===value.country)))throw Error('This name already exists.');if(kind==='paymentMethods'){const preset=defaultMethods(value.country).find(x=>x.name===value.name);value.custom=!preset;value.source=preset?.source;}
  const before=kind==='categories'?data.categories.find((x:any)=>x.id===value.id):undefined;if(before)renamed=categoryRenameUpdates(data as any,before.name,value.name);}
 if(!['accounts','transactions','categories','paymentMethods','parties'].includes(kind)){if(value.paid&&value.paid>value.amount)throw Error('Repaid amount cannot exceed the total.')}
 // Linked transactions first: they must still fit the old member list when they change.
 const parties=groupSync?partyChanges(partySyncPlan(data.parties,data.transactions,groupSync.before,value as Item)):{upserts:[],deletes:[]};
 return {id:value.id,
  upserts:[...(groupSync?.transactions||[]).map(t=>({id:t.id,kind:'transactions',data:t as Record<string,any>})),{id:value.id,kind,data:value},...parties.upserts,...renamed.map(({kind,value:r})=>({id:r.id,kind,data:r as Record<string,any>}))],
  deletes:parties.deletes,
  touched:[value.id,...(groupSync?.transactions||[]).map(t=>t.id),...renamed.map(x=>x.value.id)]};
}

// ---- Guest mode only ------------------------------------------------------------------------
// On the server the database keeps a shared group's list of expenses in step with the transactions
// linked to it, and refuses changes that would break a link. With no database, guest mode does the
// same here after a plan is applied. Returns the updated records (or throws, leaving nothing changed).
export function linkedGroupChanges(data:Records,before:Transaction|undefined,after:Transaction|undefined):Change[]{
 const id=(after||before)!.id,out:Change[]=[];
 for(const gid of [...new Set([before?.sharedGroupId,after?.sharedGroupId].filter(Boolean) as string[])]){
  const g=data.shared.find((x:Item)=>x.id===gid) as Item|undefined;if(!g)throw Error('Choose a shared group in this profile.');
  let entries=sharedEntries(g).filter(e=>(e.transactionId||'')!==id);
  if(after&&gid===after.sharedGroupId)entries=[...entries,{id:'tx-'+id,transactionId:id,name:after.name,amount:after.amount,date:after.date,paidBy:after.paidBy||'',...(after.participants?{participants:after.participants}:{}),...(after.notes?{notes:after.notes}:{})}];
  const total=entries.reduce((s,e)=>s+e.amount,0);
  if(total<(g.paid||0))throw Error('Group total cannot be lower than recorded settlements.');
  if(total>1e13||entries.length>100)throw Error('This shared group has reached its limit.');
  out.push({id:gid,kind:'shared',data:{...g,expenses:entries,amount:total}});
 }
 return out;
}
// Records that may not be deleted while transactions still point at them (the database's linked-record guard).
export function deleteBlocked(data:Records,kind:RecordKind,id:string){
 return ['parties','shared','recurring'].includes(kind)&&data.transactions.some((t:Transaction)=>t.partyId===id||t.sharedGroupId===id||t.recurringId===id);
}
// A full save or delete for guest mode: the plan, plus what the database would have done after it.
export function guestChange(data:Records,profile:ProfileContext,kind:RecordKind,action:'save'|'delete',input:any):Plan{
 if(action==='delete'){
  const id=String(input?.id||'');if(!id)throw Error('This item is no longer available.');
  if(deleteBlocked(data,kind,id))throw Error('This item has transaction history. Remove or unlink its transactions first.');
  const plan=planDelete(data,kind,id);
  if(kind==='transactions'){const gone=data.transactions.find((t:Transaction)=>t.id===id);if(gone?.sharedGroupId)plan.upserts.push(...linkedGroupChanges(data,gone,undefined));}
  return plan;
 }
 const plan=planSave(data,profile,kind,input);
 // A group edited by hand can't drop or rewrite an expense that belongs to a transaction.
 if(kind==='shared'){const g=plan.upserts.find(c=>c.kind==='shared'&&c.id===plan.id)!.data as Item;const linked=data.transactions.filter((t:Transaction)=>t.sharedGroupId===g.id);
  for(const t of linked){const e=g.expenses?.find(x=>x.transactionId===t.id);const tx=plan.upserts.find(c=>c.id===t.id)?.data as Transaction|undefined||t;if(!e)throw Error('A linked shared transaction cannot be removed from the group.');if(e.amount!==tx.amount||e.name!==tx.name||e.date!==tx.date||e.paidBy!==tx.paidBy||JSON.stringify(e.participants)!==JSON.stringify(tx.participants)||(e.notes||'')!==(tx.notes||''))throw Error('Edit linked shared expenses from the transaction.');}}
 if(kind==='transactions'){const before=data.transactions.find((t:Transaction)=>t.id===plan.id),after=plan.upserts.find(c=>c.kind==='transactions'&&c.id===plan.id)!.data as Transaction;if(before?.sharedGroupId||after.sharedGroupId)plan.upserts.push(...linkedGroupChanges(data,before,after));}
 return plan;
}
// Applies a plan to a copy of the records. The input is never changed.
export function applyPlan(data:Records,plan:Pick<Plan,'upserts'|'deletes'>):Records{
 const out={...data} as Records;
 for(const c of plan.upserts){if(!isRecordKind(c.kind))continue;const list=out[c.kind]||[];const i=list.findIndex((r:any)=>r.id===c.id);out[c.kind]=i<0?[...list,{...c.data,id:c.id}]:list.map((r:any,j:number)=>j===i?{...c.data,id:c.id}:r);}
 for(const d of plan.deletes){if(!isRecordKind(d.kind))continue;out[d.kind]=(out[d.kind]||[]).filter((r:any)=>r.id!==d.id);}
 return out;
}
export const emptyRecords=():Records=>Object.fromEntries(recordKinds.map(k=>[k,[]])) as unknown as Records;
