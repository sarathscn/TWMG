import test from 'node:test';
import assert from 'node:assert/strict';
import {groupSelf,removedMembers,withoutMembers,partySyncPlan,splitSharedExpense,sharedMemberBalances,type Item,type Party,type SharedExpense} from '../lib/finance.ts';
import {sharedSchema,partySchema} from '../lib/record-schemas.ts';
import {recordEmojis,emojiCatalog} from '../lib/card-options.ts';
const group=(names:string[],extra:Partial<Item>={}):Item=>({id:'g1',name:'Trip',amount:0,memberNames:names,members:names.length,...extra});
const entry=(id:string,paidBy:string,amount:number,participants?:string[]):SharedExpense=>({id,name:'E'+id,amount,date:'2026-10-25',paidBy,participants});
test('The signed-in user is the saved self member, or a member named after them or "Me"',()=>{
 assert.equal(groupSelf(group(['Sarath','Arjun'],{self:'Sarath'})),'Sarath');
 assert.equal(groupSelf(group(['sarath','Arjun']),'Sarath'),'sarath');
 assert.equal(groupSelf(group(['Me','Arjun'])),'Me');
 assert.equal(groupSelf(group(['Arjun','Meera'])),undefined);
 assert.equal(groupSelf(group(['Arjun','Meera'],{self:'Gone'})),undefined,'a self that is no longer a member is ignored');
});
test('Removing a member drops them from splits and the remaining people share the amount exactly',()=>{
 assert.deepEqual(removedMembers(['Sarath','Arjun','Meera'],['sarath','Arjun']),['Meera']);
 const before=[entry('1','Sarath',1000,['Sarath','Arjun','Meera']),entry('2','Arjun',301)];
 const after=withoutMembers(before,['Meera']);
 assert.deepEqual(after[0].participants,['Sarath','Arjun']);assert.equal(after[1],before[1],'untouched entries are kept as they are');
 assert.deepEqual(splitSharedExpense(after[0],['Sarath','Arjun']).map(s=>s.amount),[500,500]);
 const balances=sharedMemberBalances(group(['Sarath','Arjun'],{amount:1301,expenses:after}));
 assert.equal(balances.reduce((s,b)=>s+b.share,0),1301,'shares always add up to the total');
 assert.equal(balances.reduce((s,b)=>s+b.net,0),0);
});
test('A member who paid, or the last person in a split, cannot be removed silently',()=>{
 assert.throws(()=>withoutMembers([entry('1','Meera',500,['Sarath','Meera'])],['Meera']),/paid for/);
 assert.throws(()=>withoutMembers([entry('1','Sarath',500,['Meera'])],['Meera']),/nobody left/);
});
test('A group links members to existing debt parties but never creates one',()=>{
 const parties:Party[]=[{id:'arjun',name:'arjun'}];
 const g=group(['Sarath','Arjun','Meera'],{self:'Sarath'});
 const add=partySyncPlan(parties,[],undefined,g);
 assert.deepEqual(add.deletes,[]);
 assert.deepEqual(add.upserts.map(p=>[p.name,p.sharedGroupIds]),[['arjun',['g1']]],'existing party linked, no party created for Meera, self skipped');
 assert.deepEqual(partySyncPlan([],[],undefined,g),{upserts:[],deletes:[]},'a new group with no matching parties writes nothing');
 // Saving the same group again changes nothing.
 assert.deepEqual(partySyncPlan(add.upserts,[],g,g),{upserts:[],deletes:[]});
 // Arjun leaves: his own party is kept, only unlinked.
 const leave=partySyncPlan(add.upserts,[],g,group(['Sarath','Zoya'],{self:'Sarath'}));
 assert.deepEqual(leave.deletes,[]);assert.deepEqual(leave.upserts.map(p=>[p.name,p.sharedGroupIds]),[['arjun',[]]]);
 // Deleting the group unlinks everyone.
 assert.deepEqual(partySyncPlan(add.upserts,[],g,undefined).upserts.map(p=>p.sharedGroupIds),[[]]);
});
test('Parties older versions created for a group are tidied away, unless they hold debts',()=>{
 const g=group(['Sarath','Arjun','Meera'],{self:'Sarath'});
 const old:Party[]=[{id:'m',name:'Meera',autoCreated:true,sharedGroupIds:['g1']},{id:'a',name:'Arjun',autoCreated:true,sharedGroupIds:['g1']}];
 const tidy=partySyncPlan(old,[{partyId:'a'}],g,g);
 assert.deepEqual(tidy.deletes.map(p=>p.name),['Meera'],'an unused created party goes when the group is saved');
 assert.ok(!tidy.upserts.some(p=>p.name==='Arjun'),'a created party with debts stays linked and unchanged');
 // One that is also in another group is unlinked from this one, and stays for the other until that is saved.
 const one=partySyncPlan([{id:'m',name:'Meera',autoCreated:true,sharedGroupIds:['g1','g2']}],[],g,g);
 assert.ok(!one.deletes.length);assert.deepEqual(one.upserts[0].sharedGroupIds,['g2']);
 assert.deepEqual(partySyncPlan(old,[],g,undefined).deletes.map(p=>p.name),['Meera','Arjun'],'deleting the group removes unused created parties');
});
test('Schemas accept the self member and party links, and reject a self outside the group',()=>{
 assert.equal(sharedSchema.parse({id:'g',name:'T',amount:0,memberNames:['Sarath','Arjun'],members:2,self:'Sarath'}).self,'Sarath');
 assert.throws(()=>sharedSchema.parse({id:'g',name:'T',amount:0,memberNames:['Sarath','Arjun'],members:2,self:'Meera'}),/member of this group/);
 assert.deepEqual(partySchema.parse({id:'p',name:'Arjun',sharedGroupIds:['g'],autoCreated:true}).sharedGroupIds,['g']);
});
test('The emoji picker offers unique, categorised icons and keeps every earlier icon valid',()=>{
 const earlier=['🏦','💳','💵','👛','🐷','🏠','🚗','✈️','🛒','🍽️','☕','🎓','🏥','💪','💡','📱','🎮','🎁','👥','🤝','🎯','🌱','🌿','🌻','🏡','🌙','💼','🌊','🐱'];
 assert.ok(earlier.every(e=>recordEmojis.includes(e)));
 assert.equal(new Set(recordEmojis).size,recordEmojis.length);
 assert.ok(emojiCatalog.every(c=>c.emojis.length&&c.emojis.every(([,words])=>words.length>0)));
 assert.equal(partySchema.parse({id:'p',name:'A',emoji:'🧾'}).emoji,'🧾');
 assert.throws(()=>partySchema.parse({id:'p',name:'A',emoji:'not-an-emoji'}));
});
