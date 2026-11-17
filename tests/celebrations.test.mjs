import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openDatabase } from '../server/database.mjs';
import { client } from './client.mjs';
import { essentialPrice } from '../src/celebration.js';
import { celebrationView } from '../src/celebration-views.js';

const details={venueId:'olive-garden',spaceId:'garden',packageId:'essential',date:'2027-12-12',guests:100,event:'wedding',session:'evening',budget:150000,partnerEmail:'partner@example.test',notes:'',extras:[{kind:'music',choice:'hamaki',style:'pop',quantity:1}]};
async function setup(t){
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const user=client(db),admin=client(db),other=client(db);
  for(const [c,email] of [[user,'couple@example.test'],[admin,'admin@example.test'],[other,'other@example.test']]){
    await c.call('GET','/api/session');
    assert.equal((await c.call('POST','/api/auth/register',{email,password:'Local-example-password-2026',role:'customer'})).status,200);
  }
  db.prepare('UPDATE accounts SET is_admin=1 WHERE email=?').run('admin@example.test');return {db,user,admin,other};
}
test('celebration follows admin quote, acceptance and verified external payment',async t=>{
  const {db,user,admin,other}=await setup(t);
  let result=await user.call('POST','/api/celebrations',{...details,essential:{amount:1},extras:[{...details.extras[0],price:1}]});
  assert.equal(result.status,201);let order=result.data.order;
  assert.equal(order.essential.amount,108000);assert.equal(order.extras[0].price,undefined);
  assert.equal((await other.call('GET',`/api/celebrations/${order.id}`)).status,404);
  assert.equal((await user.call('GET','/api/admin/celebrations')).status,403);
  assert.equal((await admin.call('GET','/api/admin/celebrations')).data.items.length,0);
  assert.equal((await other.call('GET',`/api/plans/${order.planId}`)).status,404);
  let plan=(await user.call('GET',`/api/plans/${order.planId}`)).data.plan;
  plan=(await user.call('POST',`/api/plans/${plan.id}`,{...plan,guests:[{id:randomUUID(),name:'Dummy guest',email:'private@example.test',notes:'Private planning note'}]})).data.plan;
  order=(await user.call('POST',`/api/celebrations/${order.id}`,{version:order.version,action:'submit',planVersion:plan.version})).data.order;
  assert.equal(order.status,'PENDING');assert.ok(order.layout);assert.equal(order.layout.guests[0].email,undefined);assert.equal(order.layout.guests[0].notes,undefined);
  assert.equal((await admin.call('GET','/api/admin/celebrations')).data.items.length,1);
  assert.equal((await user.call('POST',`/api/celebrations/${order.id}`,{...details,version:order.version,action:'save'})).status,409);
  const lines=[{key:'essential',amount:110000},{key:'music',amount:50000},{key:'tax',amount:1000},{key:'service',amount:1000}];
  assert.equal((await admin.call('POST',`/api/admin/celebrations/${order.id}`,{version:order.version,action:'quote',lines:lines.slice(1),terms:'All fees included.'})).status,422);
  order=(await admin.call('POST',`/api/admin/celebrations/${order.id}`,{version:order.version,action:'quote',lines,terms:'All fees included.'})).data.order;
  assert.equal(order.quote.total,162000);assert.deepEqual(order.quote.recipients,['couple@example.test','partner@example.test']);
  const malicious='<img src=x onerror=alert(1)>';
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const html=celebrationView({order:{...order,notes:malicious,quote:{...order.quote,terms:malicious}},params:new URLSearchParams(),admin:true,account:{isAdmin:true,email:'admin@example.test'},lang:'ar',escape});
  assert.ok(!html.includes(malicious));assert.ok(html.includes('&lt;img'));
  assert.equal((await user.call('POST',`/api/celebrations/${order.id}`,{version:0,action:'accept'})).status,409);
  order=(await user.call('POST',`/api/celebrations/${order.id}`,{version:order.version,action:'accept'})).data.order;
  assert.equal(order.status,'PAYMENT_PENDING');
  assert.equal((await admin.call('POST',`/api/admin/celebrations/${order.id}`,{version:order.version,action:'confirm-payment',reference:'dummy'})).status,422);
  order=(await user.call('POST',`/api/celebrations/${order.id}`,{version:order.version,action:'payment',reference:'DUMMY-TRANSFER-123'})).data.order;
  assert.equal(order.status,'PAYMENT_REVIEW');assert.equal(order.payment.verified,false);
  assert.equal((await user.call('POST',`/api/celebrations/${order.id}`,{version:order.version,action:'confirm-payment',reference:'fake'})).status,422);
  order=(await admin.call('POST',`/api/admin/celebrations/${order.id}`,{version:order.version,action:'confirm-payment',reference:'DUMMY-LEDGER-123'})).data.order;
  assert.equal(order.status,'CONFIRMED');assert.equal(order.payment.verified,true);
  assert.equal((await other.call('POST','/api/celebrations',details)).status,409);
  assert.equal((await user.call('POST','/api/requests',details)).status,409);
  const catalog=(await user.call('GET','/api/venues')).data.items.find(v=>v.id===details.venueId);
  assert.ok(catalog.availability.some(x=>x.spaceId===details.spaceId&&x.date===details.date&&x.blocked===1));
  for(const expected of ['PREPARING','COMPLETED']){
    order=(await admin.call('POST',`/api/admin/celebrations/${order.id}`,{version:order.version,action:'progress'})).data.order;
    assert.equal(order.status,expected);
  }
  assert.equal(db.prepare("SELECT count(*) AS n FROM notifications WHERE kind='CELEBRATION_QUOTE'").get().n,1);
});
test('celebration rejects invalid extras, stale designs, CSRF and unavailable dates',async t=>{
  const {db,user}=await setup(t);
  assert.equal(essentialPrice({price:1000,perGuest:50},100).amount,6000);
  assert.equal(essentialPrice({price:1000},100).pricedForGuests,false);
  assert.equal((await user.call('POST','/api/celebrations',{...details,extras:[{kind:'decor',choice:'hamaki',style:'full',quantity:1}]})).status,422);
  assert.equal((await user.call('POST','/api/celebrations',{...details,extras:[...details.extras,...details.extras]})).status,422);
  assert.equal((await user.call('POST','/api/celebrations',details,{'x-csrf-token':'0'.repeat(64)})).status,403);
  const clientId=randomUUID();
  const order=(await user.call('POST','/api/celebrations',{...details,clientId})).data.order;
  const duplicate=await user.call('POST','/api/celebrations',{...details,clientId});
  assert.equal(duplicate.data.order.id,order.id);
  assert.equal(db.prepare('SELECT count(*) AS n FROM celebrations').get().n,1);
  assert.equal((await user.call('POST',`/api/celebrations/${order.id}`,{version:0,action:'submit',planVersion:99})).status,409);
  const plan=(await user.call('GET',`/api/plans/${order.planId}`)).data.plan;
  await user.call('POST',`/api/plans/${plan.id}`,{...plan,date:'2027-12-13'});
  assert.equal((await user.call('POST',`/api/celebrations/${order.id}`,{version:0,action:'submit',planVersion:1})).data.error.code,'PLAN_DATE_MISMATCH');
  const venue=JSON.parse(db.prepare('SELECT data FROM venues WHERE id=?').get('olive-garden').data);
  venue.spaces[0].enabled=false;
  db.prepare('UPDATE venues SET data=? WHERE id=?').run(JSON.stringify(venue),'olive-garden');
  assert.equal((await user.call('POST',`/api/celebrations/${order.id}`,{version:0,action:'submit',planVersion:1})).status,422);
});
