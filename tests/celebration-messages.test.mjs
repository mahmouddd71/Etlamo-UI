import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openDatabase} from '../server/database.mjs';
import {client} from './client.mjs';
test('request conversations enforce ownership, admin role, CSRF and retry deduplication',async t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());const user=client(db),other=client(db),admin=client(db),guest=client(db);
 for(const [c,email] of [[user,'owner@example.test'],[other,'other@example.test'],[admin,'admin@example.test']]){await c.call('GET','/api/session');assert.equal((await c.call('POST','/api/auth/register',{email,password:'Fixture-password-2026',role:'customer'})).status,200);}
 db.prepare("UPDATE accounts SET is_admin=1 WHERE email='admin@example.test'").run();
 let order=(await user.call('POST','/api/celebrations',{venueId:'olive-garden',spaceId:'garden',packageId:'essential',date:'2027-12-12',guests:100,event:'wedding',session:'evening',budget:150000,partnerEmail:'',notes:'',extras:[]})).data.order;
 const path=`/api/celebrations/${order.id}/messages`,adminPath=`/api/admin/celebrations/${order.id}/messages`,input={text:'Can we adjust the room?',nonce:randomUUID()};
 assert.equal((await user.call('POST',path,input)).status,409);
 const plan=(await user.call('GET',`/api/plans/${order.planId}`)).data.plan;order=(await user.call('POST',`/api/celebrations/${order.id}`,{action:'submit',version:order.version,planVersion:plan.version})).data.order;
 assert.equal((await other.call('GET',path)).status,404);assert.equal((await user.call('GET',adminPath)).status,403);await guest.call('GET','/api/session');assert.equal((await guest.call('GET',path)).status,401);
 assert.equal((await user.call('POST',path,input,{'x-csrf-token':'bad'})).status,403);
 assert.equal((await user.call('POST',path,input)).status,200);assert.equal((await user.call('POST',path,input)).status,200);
 assert.equal((await user.call('GET',path)).data.items.length,1);
 assert.equal((await admin.call('POST',adminPath,{text:'Yes, please request your changes.',nonce:randomUUID()})).status,200);
 const messages=(await user.call('GET',path)).data.items;assert.deepEqual(messages.map(m=>m.kind).sort(),['ADMIN','CUSTOMER']);assert.ok(messages.every(m=>!('sender' in m)));
 assert.equal((await user.call('POST',path,{text:'x'.repeat(2001),nonce:randomUUID()})).status,422);
 assert.equal((await other.call('GET',`/api/celebrations/${order.id}/mail`)).status,404);
 const inbox=(await admin.call('GET','/api/notifications')).data.items;assert.ok(inbox.some(m=>m.kind==='CELEBRATION_MESSAGE_ADMIN'));
});
