import {createClient} from '../../../lib/supabase/server';
import {reminderPayload} from '../../../lib/reminder-payload';
import type {Data} from '../../../lib/finance';
import {databaseFailure,fetchAll,isAuthOutage,ServiceError} from '../../../lib/api-errors';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const kinds=['accounts','transactions','budgets','goals','debts','shared','recurring','categories','paymentMethods','parties','loans','payLater'];
// Open financial reminders across all of the signed-in user's profiles, already worded in their
// language. The Android app polls this in the background so a bill paid anywhere stops notifying.
export async function GET(req:Request){try{
 const db=await createClient();const {data:{user},error}=await db.auth.getUser();
 if(isAuthOutage(error))throw new ServiceError();
 if(error||!user)return Response.json({error:'Unauthorized'},{status:401,headers:{'Cache-Control':'no-store'}});
 const lang=new URL(req.url).searchParams.get('lang')||'en';
 const ps=await db.from('profiles').select('id,name,currency').eq('owner',user.id).order('slot');if(ps.error)throw databaseFailure(ps.error);
 const ids=(ps.data||[]).map(p=>p.id);
 const rows=ids.length?await fetchAll<{profile:string;kind:string;data:any}>((from,to)=>db.from('records').select('profile,kind,data').in('profile',ids).order('id').range(from,to)):[];
 // The phone's own date, so a bill isn't a day out around midnight; anything else falls back to the server's.
 const asked=new URL(req.url).searchParams.get('today')||'',now=Date.now(),today=/^\d{4}-\d{2}-\d{2}$/.test(asked)&&Math.abs(Date.parse(asked)-now)<2*864e5?asked:new Date(now).toISOString().slice(0,10);
 const empty=()=>Object.fromEntries(kinds.map(k=>[k,[] as any[]])) as unknown as Data,byProfile=new Map<string,Data>();
 for(const r of rows){const data=byProfile.get(r.profile)||empty();(data as any)[r.kind]?.push(r.data);byProfile.set(r.profile,data);}
 return Response.json(reminderPayload(ps.data||[],id=>byProfile.get(id)||empty(),lang,today),{headers:{'Cache-Control':'no-store'}});
}catch(e){return Response.json({error:'Could not load reminders.'},{status:e instanceof ServiceError?503:500,headers:{'Cache-Control':'no-store'}})}}
