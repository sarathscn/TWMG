import {categories as defaultCategories,type Data,type Profile,type Transaction} from './finance.ts';
import {recordColors} from './card-options.ts';
import {defaultMethods} from './preferences.ts';
import {profileDetailsSchema,countryCurrencies} from './profile.ts';
import {applyPlan,emptyRecords,guestChange,isRecordKind,recordKinds,type Records} from './record-rules.ts';
// Guest mode: the Android app used with no account and no connection. Everything lives in one store kept
// on the phone (encrypted by the app, see GuestStore.kt). Saves follow the same rules as the server
// (lib/record-rules.ts), so data entered as a guest can later be uploaded to an account unchanged.
export const GUEST_USER='guest';
export const MAX_PROFILES=3;
export type GuestProfile=Profile&{slot:number;optionsReady?:boolean;paymentCountries?:string[]};
// uploads: which account profile each guest profile went into, so an upload that stopped can carry on.
export type GuestStore={format:'twmg-guest';version:1;profiles:GuestProfile[];records:Record<string,Records>;active:string;updatedAt:number;uploads?:Record<string,string>;uploadedTo?:string;uploadedAt?:number};
type Details={name:string;country:string;bio?:string;avatar?:string;emoji?:string;color?:string};
const now=()=>Date.now();

// The categories and payment methods a new profile starts with, as the server's initialize_profile_options does.
function withOptions(p:GuestProfile,records:Records):{profile:GuestProfile;records:Records}{
 let out=records,profile=p;
 if(!p.optionsReady){
  const used=[...out.transactions.flatMap((t:Transaction)=>[t.category,...(t.splits?.map(s=>s.category)||[])]),...out.budgets.map((b:any)=>b.category).filter(Boolean)];
  const names=[...new Set([...defaultCategories,...used])].filter(n=>!out.categories.some((c:any)=>c.name.trim().toLowerCase()===String(n).trim().toLowerCase()));
  out={...out,categories:[...out.categories,...names.slice(0,100).map((name,i)=>({id:p.id+'-cat-'+i,name,color:recordColors[i%recordColors.length]}))]};
  profile={...profile,optionsReady:true};
 }
 if(!(profile.paymentCountries||[]).includes(p.country)){
  const fresh=defaultMethods(p.country).filter(m=>!out.paymentMethods.some((x:any)=>x.country===p.country&&x.name.trim().toLowerCase()===m.name.trim().toLowerCase()));
  out={...out,paymentMethods:[...out.paymentMethods,...fresh.map((m,i)=>({id:p.id+'-pay-'+p.country.replaceAll(' ','')+'-'+i,name:m.name,country:p.country,enabled:true,custom:false,...(m.source?{source:m.source}:{})}))]};
  profile={...profile,paymentCountries:[...(profile.paymentCountries||[]),p.country]};
 }
 return {profile,records:out};
}
function profileFrom(id:string,slot:number,d:Details,currency:string):GuestProfile{
 return {id,slot,name:d.name,country:d.country,currency,...(d.bio?{bio:d.bio}:{}),...(d.avatar?{avatar:d.avatar}:{}),...(d.emoji?{emoji:d.emoji}:{}),...(d.color?{color:d.color}:{})};
}
export function newGuestStore(details:Details={name:'Personal',country:'India'}):GuestStore{
 const d=profileDetailsSchema.parse(details) as Details,id=crypto.randomUUID();
 const {profile,records}=withOptions(profileFrom(id,0,d,countryCurrencies[d.country as keyof typeof countryCurrencies]),emptyRecords());
 return {format:'twmg-guest',version:1,profiles:[profile],records:{[id]:records},active:id,updatedAt:now()};
}
export function createGuestProfile(store:GuestStore,details:Details):{store:GuestStore;id:string}{
 const d=profileDetailsSchema.parse(details) as Details;
 const slot=[0,1,2].find(s=>!store.profiles.some(p=>p.slot===s));if(slot===undefined)throw Error('You can create up to three profiles.');
 const id=crypto.randomUUID(),{profile,records}=withOptions(profileFrom(id,slot,d,countryCurrencies[d.country as keyof typeof countryCurrencies]),emptyRecords());
 return {store:{...store,profiles:[...store.profiles,profile].sort((a,b)=>a.slot-b.slot),records:{...store.records,[id]:records},updatedAt:now()},id};
}
export function updateGuestProfile(store:GuestStore,id:string,details:Details):GuestStore{
 const d=profileDetailsSchema.parse(details) as Details,old=store.profiles.find(p=>p.id===id);if(!old)throw Error('Profile not found');
 const records=store.records[id]||emptyRecords();
 // The currency follows the country only while the profile has no accounts or transactions.
 const currency=!records.accounts.length&&!records.transactions.length?countryCurrencies[d.country as keyof typeof countryCurrencies]:old.currency;
 const next=withOptions({...profileFrom(id,old.slot,d,currency),optionsReady:old.optionsReady,paymentCountries:old.paymentCountries},records);
 return {...store,profiles:store.profiles.map(p=>p.id===id?next.profile:p),records:{...store.records,[id]:next.records},updatedAt:now()};
}
export function deleteGuestProfile(store:GuestStore,id:string):GuestStore{
 if(store.profiles.length<=1)throw Error('Keep at least one profile.');
 const profiles=store.profiles.filter(p=>p.id!==id),records={...store.records};delete records[id];
 return {...store,profiles,records,active:store.active===id?profiles[0].id:store.active,updatedAt:now()};
}
// One save or delete. Returns the new store and the record's id; throws (changing nothing) when a rule refuses it.
export function guestMutate(store:GuestStore,profileId:string,kind:string,action:'save'|'delete',value:any):{store:GuestStore;id:string}{
 if(!isRecordKind(kind))throw Error('This change is not available.');
 const p=store.profiles.find(x=>x.id===profileId);if(!p)throw Error('Profile not found');
 const records=store.records[profileId]||emptyRecords();
 const plan=guestChange(records,{currency:p.currency,country:p.country},kind,action,value);
 return {store:{...store,records:{...store.records,[profileId]:applyPlan(records,plan)},updatedAt:now()},id:plan.id};
}
export const guestData=(store:GuestStore,profileId:string):Data=>({...emptyRecords(),...(store.records[profileId]||{})}) as unknown as Data;
// Records the person entered: the starting categories and payment methods are not counted.
export const guestRecordCount=(store:GuestStore)=>Object.values(store.records).reduce((n,r)=>n+recordKinds.filter(k=>k!=='categories'&&k!=='paymentMethods').reduce((m,k)=>m+(r[k]?.length||0),0),0);
// A store read back from the device or a backup file: anything malformed is refused rather than half-used.
export function readGuestStore(raw:unknown):GuestStore|null{
 const s=raw as GuestStore;
 if(!s||s.format!=='twmg-guest'||s.version!==1||!Array.isArray(s.profiles)||!s.profiles.length||s.profiles.length>MAX_PROFILES||!s.records||typeof s.records!=='object')return null;
 for(const p of s.profiles){if(!p||typeof p.id!=='string'||typeof p.name!=='string'||typeof p.currency!=='string'||typeof p.country!=='string')return null;const r=s.records[p.id];if(r&&(typeof r!=='object'||recordKinds.some(k=>r[k]!==undefined&&!Array.isArray(r[k]))))return null;}
 const records:Record<string,Records>={};for(const p of s.profiles)records[p.id]={...emptyRecords(),...(s.records[p.id]||{})};
 return {...s,records,active:s.profiles.some(p=>p.id===s.active)?s.active:s.profiles[0].id};
}
