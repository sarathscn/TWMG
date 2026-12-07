import test from 'node:test';
import assert from 'node:assert/strict';
import {newGuestStore,createGuestProfile,updateGuestProfile,deleteGuestProfile,guestMutate,guestData,readGuestStore,guestRecordCount} from '../lib/guest.ts';
import {encryptBackup,decryptBackup} from '../lib/guest-backup.ts';

const today='2026-12-07';
function setup(){
 let s=newGuestStore({name:'Personal',country:'India'});const p=s.active;
 s=guestMutate(s,p,'accounts','save',{id:'cash',name:'Wallet cash',type:'Cash',currency:'INR',opening:10000}).store;
 s=guestMutate(s,p,'accounts','save',{id:'bank',name:'Bank',type:'Bank account',currency:'INR',opening:500000}).store;
 return {s,p};
}

test('a new guest store starts with one profile, its categories and payment methods',()=>{
 const s=newGuestStore({name:'Personal',country:'India'}),d=guestData(s,s.active);
 assert.equal(s.profiles.length,1);assert.equal(s.profiles[0].currency,'INR');
 assert.ok(d.categories!.length>=10);assert.ok(d.paymentMethods!.length>=1);assert.ok(d.paymentMethods!.every(m=>m.country==='India'));
 assert.deepEqual(d.transactions,[]);
});

test('guest saves follow the same rules as the server',()=>{
 const {s,p}=setup();
 const ok=guestMutate(s,p,'transactions','save',{id:'t1',name:'Tea',type:'expense',amount:2000,account:'cash',category:'Food & dining',date:today});
 assert.equal(guestData(ok.store,p).transactions.length,1);
 assert.ok(guestData(ok.store,p).transactions[0].paymentMethod,'a cash account records the Cash payment method');
 assert.throws(()=>guestMutate(ok.store,p,'transactions','save',{id:'t2',name:'Phone',type:'expense',amount:9000,account:'cash',category:'Shopping',date:today}),/below zero/);
 assert.throws(()=>guestMutate(ok.store,p,'accounts','delete',{id:'cash'}),/transaction history/);
 assert.throws(()=>guestMutate(ok.store,p,'categories','save',{id:'dup',name:'food & dining'}),/already exists/);
 assert.throws(()=>guestMutate(ok.store,p,'accounts','save',{id:'x',name:'Card',type:'Bank account',currency:'INR',opening:0,lastFour:'123456'}),/four digits/);
 assert.equal(guestData(s,p).transactions.length,0,'the earlier store is never changed');
});

test('a category rename carries into budgets',()=>{
 const {s,p}=setup();const cat=guestData(s,p).categories!.find(c=>c.name==='Shopping')!;
 let x=guestMutate(s,p,'budgets','save',{id:'b1',name:'Shopping budget',amount:500000,category:'Shopping'}).store;
 x=guestMutate(x,p,'categories','save',{...cat,name:'Purchases'}).store;
 assert.equal(guestData(x,p).budgets[0].category,'Purchases');
});

test('shared group expenses follow their linked transactions, as the database trigger does',()=>{
 const {s,p}=setup();
 let x=guestMutate(s,p,'shared','save',{id:'g1',name:'Trip',amount:0,members:2,memberNames:['Me','Asha'],self:'Me',expenses:[]}).store;
 x=guestMutate(x,p,'transactions','save',{id:'t1',name:'Hotel',type:'expense',amount:300000,account:'bank',category:'Travel',date:today,sharedGroupId:'g1',paidBy:'Me',participants:['Me','Asha']}).store;
 let g=guestData(x,p).shared[0];
 assert.equal(g.amount,300000);assert.equal(g.expenses!.length,1);assert.equal(g.expenses![0].transactionId,'t1');
 assert.throws(()=>guestMutate(x,p,'shared','delete',{id:'g1'}),/transaction history/);
 assert.throws(()=>guestMutate(x,p,'shared','save',{...g,expenses:[],amount:0}),/cannot be removed/);
 x=guestMutate(x,p,'transactions','delete',{id:'t1'}).store;g=guestData(x,p).shared[0];
 assert.equal(g.amount,0);assert.equal(g.expenses!.length,0);
 assert.doesNotThrow(()=>guestMutate(x,p,'shared','delete',{id:'g1'}));
});

test('loans keep their payments: a recorded payment cannot be removed',()=>{
 const {s,p}=setup();
 const loan={id:'l1',name:'Car loan',amount:100000,frequency:'Monthly',due:'2027-06-01',party:'Bank',direction:'borrowed',start:'2026-06-01',payments:[{id:'p1',date:today,amount:10000}]};
 const x=guestMutate(s,p,'loans','save',loan).store;
 assert.throws(()=>guestMutate(x,p,'loans','save',{...loan,payments:[]}));
});

test('profiles: up to three, and the currency is fixed once a profile has data',()=>{
 let {s,p}=setup();
 s=updateGuestProfile(s,p,{name:'Home',country:'Bahrain'});
 assert.equal(s.profiles[0].currency,'INR','currency stays once accounts exist');
 assert.ok(guestData(s,p).paymentMethods!.some(m=>m.country==='Bahrain'),'the new country gets its payment methods');
 const a=createGuestProfile(s,{name:'Work',country:'Bahrain'});assert.equal(a.store.profiles.find(x=>x.id===a.id)!.currency,'BHD');
 const b=createGuestProfile(a.store,{name:'Third',country:'India'});
 assert.throws(()=>createGuestProfile(b.store,{name:'Fourth',country:'India'}),/up to three/);
 const c=deleteGuestProfile(b.store,a.id);assert.equal(c.profiles.length,2);assert.ok(!c.records[a.id]);
});

test('a damaged or foreign store is refused',()=>{
 assert.equal(readGuestStore(null),null);
 assert.equal(readGuestStore({format:'twmg-guest',version:2,profiles:[],records:{}}),null);
 assert.equal(readGuestStore({format:'twmg-guest',version:1,profiles:[{id:'a',name:'A',currency:'INR',country:'India'}],records:{a:{transactions:'x'}}}),null);
 const {s}=setup();assert.deepEqual(readGuestStore(JSON.parse(JSON.stringify(s))),JSON.parse(JSON.stringify(s)));
});

test('backups are encrypted with the passphrase and restore exactly',async()=>{
 const {s}=setup();
 const file=await encryptBackup(s,'correct horse battery');
 assert.ok(!file.includes('Wallet cash'),'no readable data in the file');
 assert.deepEqual(await decryptBackup(file,'correct horse battery'),JSON.parse(JSON.stringify(s)));
 await assert.rejects(decryptBackup(file,'wrong passphrase!'),/Wrong passphrase/);
 await assert.rejects(encryptBackup(s,'short'),/at least 8/);
 await assert.rejects(decryptBackup('{"format":"other"}','whatever1'),/not a TWMG backup/);
 assert.equal(guestRecordCount(s)>0,true);
});

test('guest data uploads into an account in an order the server accepts, and a rerun has nothing left to do',async()=>{
 const {uploadSteps,emptyProfile}=await import('../lib/guest-upload.ts');
 let {s,p}=setup();
 const pm=guestData(s,p).paymentMethods!.find(m=>m.name!=='Cash')!;
 s=guestMutate(s,p,'parties','save',{id:'asha',name:'Asha'}).store;
 s=guestMutate(s,p,'shared','save',{id:'g1',name:'Trip',amount:0,members:2,memberNames:['Me','Asha'],self:'Me',expenses:[]}).store;
 s=guestMutate(s,p,'transactions','save',{id:'t0',name:'Snack',type:'expense',amount:9000,account:'cash',category:'Food & dining',date:'2026-12-01'}).store;
 s=guestMutate(s,p,'transactions','save',{id:'t1',name:'Refill',type:'transfer',amount:50000,account:'bank',to:'cash',category:'Transfer',date:'2026-12-02'}).store;
 s=guestMutate(s,p,'transactions','save',{id:'t2',name:'Lunch',type:'expense',amount:40000,account:'cash',category:'Food & dining',date:'2026-12-03'}).store;
 s=guestMutate(s,p,'transactions','save',{id:'t3',name:'Hotel',type:'expense',amount:300000,account:'bank',category:'Travel',date:today,sharedGroupId:'g1',paidBy:'Me',participants:['Me','Asha'],paymentMethod:pm.id}).store;
 s=guestMutate(s,p,'categories','save',{id:'c-new',name:'Pets',color:'#2d634a'}).store;
 const guest=s.records[p];
 // The account: a fresh profile with its own default categories and payment methods (different ids).
 let server=newGuestStore({name:'Personal',country:'India'});const sp=server.active;
 assert.ok(emptyProfile(server.records[sp]));
 const steps=uploadSteps(guest,server.records[sp]);
 assert.ok(steps.findIndex(x=>x.value.id==='t1')<steps.findIndex(x=>x.value.id==='t0'),'money moves into cash before it is spent');
 for(const step of steps)server=guestMutate(server,sp,step.kind,'save',step.value).store;
 const up=guestData(server,sp);
 assert.equal(up.transactions.length,4);assert.equal(up.accounts.length,2);
 assert.equal(up.categories!.filter(c=>c.name==='Food & dining').length,1,'default categories are not duplicated');
 assert.ok(up.categories!.some(c=>c.name==='Pets'));
 const hotel=up.transactions.find(t=>t.id==='t3')!;assert.ok(up.paymentMethods!.some(m=>m.id===hotel.paymentMethod&&m.name===pm.name),'payment methods map onto the account’s own');
 const g=up.shared.find(x=>x.id==='g1')!;assert.equal(g.amount,300000);assert.equal(g.expenses!.length,1);
 assert.deepEqual(uploadSteps(guest,server.records[sp]),[],'nothing left after a complete upload');
 assert.ok(!emptyProfile(server.records[sp]));
});
