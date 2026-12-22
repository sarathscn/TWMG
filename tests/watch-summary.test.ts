import test from 'node:test';
import assert from 'node:assert/strict';
import {watchSummary,WATCH_LIMITS} from '../lib/watch-summary.ts';
import type {Data} from '../lib/finance.ts';

const today='2026-12-21';
const empty:Data={accounts:[],transactions:[],budgets:[],goals:[],debts:[],shared:[],recurring:[]};
function data():Data{
 return {...empty,
  accounts:[{id:'bank',name:'Bank',type:'Bank account',currency:'INR',opening:500000,emoji:'🏦',lastFour:'1234'},{id:'cash',name:'Cash',type:'Cash',currency:'INR',opening:0}],
  transactions:[
   {id:'t1',name:'Salary',type:'income',amount:5000000,account:'bank',category:'Salary',date:'2026-12-01',notes:'private note'},
   {id:'t2',name:'Rent',type:'expense',amount:1500000,account:'bank',category:'Housing',date:'2026-12-05'},
   {id:'t3',name:'Tea',type:'expense',amount:2000,account:'cash',category:'Food & dining',date:'2026-12-20'},
   {id:'t4',name:'Old',type:'expense',amount:9900,account:'bank',category:'Food & dining',date:'2026-11-30'},
  ],
  recurring:[{id:'r1',name:'Internet',amount:79900,due:'2026-12-24',type:'Monthly'},{id:'r2',name:'Gym',amount:150000,due:'2026-12-19',type:'Monthly'}]};
}

test('the watch gets this month\'s totals, balances, newest transactions and due items, formatted',()=>{
 const w=watchSummary({id:'p1',name:'Personal',currency:'INR'},data(),'en',today);
 assert.equal(w.v,1);assert.equal(w.profile,'Personal');
 assert.equal(w.month.label,'December 2026');
 assert.equal(w.month.income,'₹50,000.00');
 assert.equal(w.month.spent,'₹15,020.00','November is not counted');
 assert.deepEqual(w.accounts.map(a=>[a.name,a.balance,a.negative]),[['Bank','₹39,901.00',false],['Cash','-₹20.00',true]]);
 assert.equal(w.accounts[0].emoji,'🏦');
 assert.deepEqual(w.recent.map(r=>r.name),['Tea','Rent','Salary','Old'],'newest first');
 assert.equal(w.recent[0].amount,'−₹20.00');assert.equal(w.recent[2].amount,'+₹50,000.00');assert.equal(w.recent[0].date,'20 Dec');
 assert.deepEqual(w.due.map(d=>[d.name,d.when,d.overdue]),[['Gym','Overdue by 2 days',true],['Internet','Due in 3 days',false]]);
 assert.equal(w.labels.due,'Coming up');
});

test('nothing private or internal reaches the watch',()=>{
 const json=JSON.stringify(watchSummary({id:'p1',name:'Personal',currency:'INR'},data(),'en',today));
 for(const secret of ['private note','1234','"t1"','r1'])assert.ok(!json.includes(secret),secret+' leaked');
});

test('long lists are cut to what fits on a watch',()=>{
 const d=data();
 d.accounts=Array.from({length:20},(_,i)=>({id:'a'+i,name:'A'+i,type:'Cash',currency:'INR',opening:0}));
 d.transactions=Array.from({length:30},(_,i)=>({id:'x'+i,name:'X'+i,type:'expense' as const,amount:100,account:'a0',category:'Other',date:'2026-12-0'+(1+i%9)}));
 const w=watchSummary({id:'p1',name:'P',currency:'INR'},d,'en',today);
 assert.equal(w.accounts.length,WATCH_LIMITS.accounts);assert.equal(w.recent.length,WATCH_LIMITS.recent);
 assert.ok(JSON.stringify(w).length<10_000);
});

test('labels and wording follow the app language',()=>{
 const w=watchSummary({id:'p1',name:'Persönlich',currency:'EUR'},{...empty},'de',today);
 assert.equal(w.labels.due,'Demnächst');assert.equal(w.labels.none,'Bald nichts fällig');
 assert.equal(w.month.label,'Dezember 2026');
 assert.deepEqual([w.accounts,w.recent,w.due],[[],[],[]]);
});

test('quick add on the watch gets accounts with their money scale and the most used categories first',()=>{
 const w=watchSummary({id:'p1',name:'Personal',currency:'INR'},data(),'en',today,'guest');
 assert.equal(w.profileId,'p1');assert.equal(w.mode,'guest');
 assert.deepEqual(w.pick.accounts,[{id:'bank',name:'Bank',currency:'INR',scale:100},{id:'cash',name:'Cash',currency:'INR',scale:100}]);
 assert.deepEqual(w.pick.categories.slice(0,2),['Food & dining','Housing'],'Food & dining was used twice, Housing once');
 assert.ok(w.pick.categories.length<=12&&new Set(w.pick.categories).size===w.pick.categories.length);
 assert.equal(w.month.spentShort,'₹15K');
 assert.equal(w.labels.add,'Add expense');
});
