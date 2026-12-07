import {sameOrigin} from '../../../lib/request-origin';
import {createClient} from '../../../lib/supabase/server';
import {validateTransaction,type Transaction,categories as defaultCategories} from '../../../lib/finance';
import {ServiceError,databaseFailure,fetchAll,isAuthOutage} from '../../../lib/api-errors';
import {z} from 'zod';
import {recordColors} from '../../../lib/card-options';
import {categorySchema,paymentMethodSchema,defaultMethods} from '../../../lib/preferences';
import {planDelete,planSave,type Records} from '../../../lib/record-rules';
import {profileDetailsSchema,countryCurrencies} from '../../../lib/profile';
import {accountSchema as account,itemSchema as item,sharedSchema,partySchema,loanSchema,payLaterSchema,transactionSchema as transaction} from '../../../lib/record-schemas';
import {allowRequest,tooManyRequests} from '../../../lib/rate-limit';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const kinds=['accounts','transactions','budgets','goals','debts','shared','recurring','categories','paymentMethods','parties','loans','payLater'] as const;
const money=z.number().int().safe().nonnegative().max(1e12);
const label=z.string().trim().min(1).max(120);

async function context(){const db=await createClient();const {data:{user},error}=await db.auth.getUser();if(isAuthOutage(error))throw new ServiceError();if(error||!user)throw Error('Unauthorized');return {db,user};}
function check(error:{message:string;code?:string}|null){if(error)throw databaseFailure(error);}
async function owned(db:Awaited<ReturnType<typeof createClient>>,id:string,owner:string){const {data,error}=await db.from('profiles').select('*').eq('id',id).eq('owner',owner).maybeSingle();check(error);if(!data)throw Error('Profile not found');return data;}
async function load(db:Awaited<ReturnType<typeof createClient>>,id:string){const rows=await fetchAll<{id:string;kind:string;data:Record<string,unknown>}>((from,to)=>db.from('records').select('id,kind,data').eq('profile',id).order('id').range(from,to));const data:Record<string,any[]>={};kinds.forEach(k=>data[k]=[]);rows.forEach(r=>data[r.kind]?.push({...r.data,id:r.id}));return data;}
// Several records saved together (a group with its linked transactions and parties, a category rename) land in
// one database transaction, so a failure leaves nothing half-saved. Until the apply_record_changes migration is
// in place the same writes run one after another, as before.
type Change={id:string;kind:string;data:object};
async function applyChanges(db:Awaited<ReturnType<typeof createClient>>,profile:string,upserts:Change[],deletes:{id:string;kind:string}[]=[]){
 if(!upserts.length&&!deletes.length)return;
 const atomic=await db.rpc('apply_record_changes',{target:profile,upserts,deletes});
 if(!atomic.error)return;
 if(atomic.error.code!=='PGRST202'&&atomic.error.code!=='42883')check(atomic.error);
 if(upserts.length){const {error}=await db.from('records').upsert(upserts.map(c=>({id:c.id,profile,kind:c.kind,data:c.data})),{onConflict:'id'});check(error);}
 for(const d of deletes){const {error}=await db.from('records').delete().eq('id',d.id).eq('profile',profile).eq('kind',d.kind);check(error);}
}
// Sync support (used by the Android app's offline queue). The audit trigger writes one history row
// per insert/update/delete, so history.created is each record's last-changed time: no extra column.
type Db=Awaited<ReturnType<typeof createClient>>;
async function latestVersion(db:Db,profile:string){const {data,error}=await db.from('history').select('created').eq('profile',profile).order('created',{ascending:false}).limit(1).maybeSingle();check(error);return data?.created||null;}
const isoTime=(v:unknown)=>typeof v==='string'&&v.length<=40&&!Number.isNaN(Date.parse(v));
// Same content regardless of key order, so a retried write that already landed is not a conflict.
function sameData(a:unknown,b:unknown):boolean{if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;if(Array.isArray(a)!==Array.isArray(b))return false;if(Array.isArray(a))return a.length===(b as unknown[]).length&&a.every((x,i)=>sameData(x,(b as unknown[])[i]));const ka=Object.keys(a).filter(k=>(a as any)[k]!==undefined),kb=Object.keys(b).filter(k=>(b as any)[k]!==undefined);return ka.length===kb.length&&ka.every(k=>sameData((a as any)[k],(b as any)[k]));}
// Records this request changed, with their change time, so a queued follow-up edit of the same
// record is not mistaken for a conflict. Includes rows the database triggers touched in the same
// transactions (linked shared-group entries).
async function touched(db:Db,profile:string,ids:string[]){if(!ids.length)return [];const own=await db.from('history').select('record,created').eq('profile',profile).in('record',ids).order('created',{ascending:false}).limit(50);check(own.error);const times=[...new Set((own.data||[]).map(h=>h.created))].slice(0,20);if(!times.length)return [];const all=await db.from('history').select('record,created').eq('profile',profile).in('created',times);check(all.error);const out=new Map<string,string>();for(const h of all.data||[])if(!out.has(h.record)||out.get(h.record)!<h.created)out.set(h.record,h.created);return [...out].map(([id,at])=>({id,at}));}
function failure(e:unknown){const requestId=crypto.randomUUID();
 if(e instanceof ServiceError){console.error('finance api unavailable',requestId);return Response.json({error:e.message,requestId},{status:e.status,headers:{'Cache-Control':'no-store'}})}
 // Messages this code writes (plain Error) and validation issues are for the reader; anything else, such as malformed JSON, is not.
 const message=e instanceof z.ZodError?e.issues.map(i=>i.message).join(' '):e instanceof Error&&e.name==='Error'?e.message:'The request could not be processed.';const status=message==='Unauthorized'?401:message==='Profile not found'?404:message==='Invalid request origin'?403:400;return Response.json({error:message,requestId},{status,headers:{'Cache-Control':'no-store'}})}
export async function GET(req:Request){try{
 const {db,user}=await context();let {data:ps,error}=await db.from('profiles').select('*').eq('owner',user.id).order('slot');check(error);
 if(!ps?.length){const result=await db.from('profiles').upsert({owner:user.id,slot:0,name:'Personal',country:'India',currency:'INR'},{onConflict:'owner,slot',ignoreDuplicates:true});check(result.error);const result2=await db.from('profiles').select('*').eq('owner',user.id).order('slot');check(result2.error);ps=result2.data;}
 if(!ps?.length)throw Error('Could not load your profiles.');
 const params=new URL(req.url).searchParams,id=params.get('profile')||ps[0].id;const selected=ps.find(p=>p.id===id);if(!selected)throw Error('Profile not found');
 if(!selected.options_initialized||!selected.payment_countries?.includes(selected.country)){
 const current=await load(db,id);const names=[...new Set([...defaultCategories,...current.transactions.flatMap((t:Transaction)=>[t.category,...(t.splits?.map(s=>s.category)||[])]),...current.budgets.map(b=>b.category).filter(Boolean)])];
 const {error}=await db.rpc('initialize_profile_options',{target:id,category_rows:names.map((name,i)=>({id:id+'-cat-'+i,name,color:recordColors[i%recordColors.length]})),method_rows:defaultMethods(selected.country).map((m,i)=>({id:id+'-pay-'+selected.country.replaceAll(' ','')+'-'+i,name:m.name,country:selected.country,enabled:true,custom:false,source:m.source}))});check(error);
 }
 const [accountSettings,version]=await Promise.all([db.from('account_settings').select('username,display_name').eq('user_id',user.id).maybeSingle(),latestVersion(db,id)]);check(accountSettings.error);
 if(params.has('history')){const result=await db.from('history').select('action,created,before,after').eq('profile',id).eq('record',params.get('history')!).order('created',{ascending:false}).limit(100);check(result.error);return Response.json({history:result.data},{headers:{'Cache-Control':'no-store'}})}
 const who={id:user.id,name:user.user_metadata?.full_name||user.email?.split('@')[0]||'You',email:user.email,username:accountSettings.data?.username||'',displayName:accountSettings.data?.display_name||''};
 // ?since=<version>: only records changed after it (deleted ones as tombstones). Falls back to a full
 // load when too much changed. Callers pass an earlier time than their version, so a write that
 // committed late is still included; applying a change twice is harmless.
 const since=params.get('since');
 if(since&&isoTime(since)){const changed=await db.from('history').select('record,kind,created').eq('profile',id).gt('created',since).order('created').limit(501);check(changed.error);
  if((changed.data?.length||0)<=500){const kindOf=new Map((changed.data||[]).map(h=>[h.record,h.kind]));const ids=[...kindOf.keys()];const rows=ids.length?await db.from('records').select('id,kind,data').eq('profile',id).in('id',ids):{data:[],error:null};check(rows.error);
   const present=new Set((rows.data||[]).map(r=>r.id));
   return Response.json({profiles:ps,profile:id,user:who,version,changes:{upserts:(rows.data||[]).map(r=>({id:r.id,kind:r.kind,data:{...r.data,id:r.id}})),deletes:ids.filter(x=>!present.has(x)).map(x=>({id:x,kind:kindOf.get(x)}))}},{headers:{'Cache-Control':'no-store'}});}
 }
 return Response.json({profiles:ps,profile:id,data:await load(db,id),user:who,version},{headers:{'Cache-Control':'no-store'}});
}catch(e){return failure(e)}}
export async function POST(req:Request){try{
 if(!sameOrigin(req))throw Error('Invalid request origin');
 const {db,user}=await context();if(!allowRequest('finance:'+user.id,240))return tooManyRequests();const raw=await req.text();if(raw.length>200000)throw Error('Request too large');
 const body=z.object({action:z.string().optional(),profile:z.string().optional(),kind:z.string().optional(),id:z.string().optional(),value:z.record(z.string(),z.unknown()).optional(),base:z.string().max(40).optional()}).parse(JSON.parse(raw));
 if(body.action==='profile_update'||body.action==='profile'){
 const p=profileDetailsSchema.parse(body.value);
 if(body.action==='profile_update'){const id=z.string().uuid().parse(body.profile);await owned(db,id,user.id);const existing=await load(db,id);const {error}=await db.from('profiles').update({name:p.name,username:null,bio:p.bio||null,avatar:p.avatar||null,emoji:p.emoji||null,color:p.color||null,country:p.country,...(!existing.accounts.length&&!existing.transactions.length?{currency:countryCurrencies[p.country]}:{})}).eq('id',id).eq('owner',user.id);check(error);return Response.json({id})}
 const result=await db.from('profiles').select('slot').eq('owner',user.id);check(result.error);const slot=[0,1,2].find(s=>!result.data?.some(p=>p.slot===s));if(slot===undefined)throw Error('You can create up to three profiles.');
 const id=crypto.randomUUID();const {error}=await db.from('profiles').insert({id,owner:user.id,slot,name:p.name,country:p.country,currency:countryCurrencies[p.country],username:null,bio:p.bio||null,avatar:p.avatar||null,emoji:p.emoji||null,color:p.color||null});check(error);return Response.json({id});
 }
 const profile=z.string().uuid().parse(body.profile),profileRow=await owned(db,profile,user.id);
 if(body.action==='import'){
 const input=z.object({accounts:z.array(account).max(50),transactions:z.array(transaction).max(150),budgets:z.array(item).max(50),goals:z.array(item).max(50),debts:z.array(item).max(50),shared:z.array(sharedSchema).max(50),recurring:z.array(item).max(50),parties:z.array(partySchema).max(100).optional(),loans:z.array(loanSchema).max(100).optional(),payLater:z.array(payLaterSchema).max(100).optional(),categories:z.array(categorySchema).max(100).optional(),paymentMethods:z.array(paymentMethodSchema).max(100).optional()}).parse(body.value?.data);
 const rows=Object.entries(input).flatMap(([kind,list])=>(list||[]).map(value=>({kind,value})));if(rows.length>200)throw Error('Import up to 200 records at a time.');const linkIds=new Map(rows.filter(r=>['parties','shared','recurring'].includes(r.kind)).map(r=>[r.value.id,crypto.randomUUID()]));const transactionIds=new Map(input.transactions.map(t=>[t.id,crypto.randomUUID()]));const methodIds=new Map((input.paymentMethods||[]).map(m=>[m.id,crypto.randomUUID()]));const ids=new Map(input.accounts.map(a=>[a.id,crypto.randomUUID()]));if(ids.size!==input.accounts.length)throw Error('Duplicate account identifiers in backup.');input.transactions.forEach(t=>validateTransaction(t,input.accounts));
 const mapped=rows.map(({kind,value})=>{const id=kind==='accounts'?ids.get(value.id)!:kind==='paymentMethods'?methodIds.get(value.id)!:kind==='transactions'?transactionIds.get(value.id)!:linkIds.get(value.id)||crypto.randomUUID(),tx=value as Transaction;return{id,profile,kind,data:{...value,id,...(kind==='parties'&&(value as any).sharedGroupIds?{sharedGroupIds:(value as any).sharedGroupIds.map((g:string)=>linkIds.get(g)).filter(Boolean)}:{}),...(kind==='shared'?{expenses:(value as any).expenses?.map((e:any)=>({...e,transactionId:e.transactionId?transactionIds.get(e.transactionId):undefined}))}:{}),...(kind==='transactions'?{partyId:tx.partyId?linkIds.get(tx.partyId):undefined,sharedGroupId:tx.sharedGroupId?linkIds.get(tx.sharedGroupId):undefined,recurringId:tx.recurringId?linkIds.get(tx.recurringId):undefined,account:ids.get(tx.account),to:tx.to?ids.get(tx.to):undefined,paymentMethod:tx.paymentMethod?methodIds.get(tx.paymentMethod):undefined}:{})}}});const {error}=await db.from('records').insert(mapped);check(error);return Response.json({ok:true});
 }
 const kind=z.enum(kinds).parse(body.kind);
 // Offline edits carry the version the device last saw. If someone changed the record on another
 // device since then, refuse rather than overwrite newer data (the app shows it as a conflict).
 // A retry of a write that already landed has identical content and is not a conflict.
 const recordId=body.action==='delete'?body.id:(body.value?.id as string|undefined);
 if(body.base&&isoTime(body.base)&&recordId){const cur=await db.from('records').select('data').eq('id',recordId).eq('profile',profile).eq('kind',kind).maybeSingle();check(cur.error);
  if(cur.data){const later=await db.from('history').select('created').eq('profile',profile).eq('record',recordId).gt('created',body.base).limit(1);check(later.error);
   if(later.data?.length&&!(body.action!=='delete'&&sameData(cur.data.data,{...body.value,id:recordId})))return Response.json({error:'This record was changed on another device after your offline edit. Review it and try again.',conflict:true,current:cur.data.data},{status:409,headers:{'Cache-Control':'no-store'}});}}
 // The rules live in lib/record-rules.ts, shared with guest mode on the phone. Everything a change touches
 // (linked transactions, member parties, renamed categories) is written in one database transaction.
 const data=await load(db,profile) as Records;
 const plan=body.action==='delete'?planDelete(data,kind,z.string().parse(body.id)):planSave(data,{currency:profileRow.currency,country:profileRow.country},kind,body.value);
 await applyChanges(db,profile,plan.upserts,plan.deletes);
 return Response.json({ok:true,touched:await touched(db,profile,plan.touched)});
}catch(e){return failure(e)}}
export const PUT=POST;
