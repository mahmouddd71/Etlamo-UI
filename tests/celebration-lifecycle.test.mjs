import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../server/database.mjs';
import { client } from './client.mjs';

const details={venueId:'olive-garden',spaceId:'garden',packageId:'essential',date:'2027-12-12',guests:100,event:'wedding',session:'evening',budget:150000,partnerEmail:'partner@example.test',notes:'',extras:[]};
const lines=[{key:'essential',amount:100000},{key:'tax',amount:0},{key:'service',amount:0}];

async function setup(t){
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const user=client(db),admin=client(db),other=client(db);
  for(const [c,email] of [[user,'couple@example.test'],[admin,'admin@example.test'],[other,'other@example.test']]){
    await c.call('GET','/api/session');
    assert.equal((await c.call('POST','/api/auth/register',{email,password:'Local-example-password-2026',role:'customer'})).status,200);
  }
  db.prepare('UPDATE accounts SET is_admin=1 WHERE email=?').run('admin@example.test');
  const created=await user.call('POST','/api/celebrations',details);assert.equal(created.status,201);
  let order=created.data.order;
  const act=async(c,action,input={},expected=200)=>{
    const path=`/api/${c===admin?'admin/':''}celebrations/${order.id}`;
    const result=await c.call('POST',path,{version:order.version,action,...input});
    assert.equal(result.status,expected,JSON.stringify(result.data));
    if(result.status===200)order=result.data.order;
    return result;
  };
  const submit=async()=>{
    const plan=(await user.call('GET',`/api/plans/${order.planId}`)).data.plan;
    return act(user,'submit',{planVersion:plan.version});
  };
  await submit();
  return {db,user,admin,other,act,submit,get order(){return order;}};
}

test('amendments require owner and admin review, retain quote revisions across save and resubmission',async t=>{
  const flow=await setup(t),{user,admin,other,act,submit}=flow;
  await act(admin,'quote',{lines,terms:'All agreed fees.'});
  await act(admin,'quote',{lines:[{key:'essential',amount:110000},...lines.slice(1)],terms:'Revised fees.'});
  assert.equal(flow.order.quoteHistory.length,1);assert.equal(flow.order.quoteHistory[0].total,100000);
  await act(other,'request-amendment',{reason:'Different date'},404);
  await act(user,'request-amendment',{reason:'   '},422);
  const stale=flow.order.version;
  await act(user,'request-amendment',{reason:'Change date and guest count'});
  assert.equal(flow.order.status,'OFFERED');assert.equal(flow.order.amendment.state,'REQUESTED');
  await act(user,'accept',{},409);
  await act(admin,'quote',{lines,terms:'Ignored while changes are pending.'},409);
  await act(admin,'return-draft',{reason:'Make the requested changes',version:stale},409);
  await act(admin,'return-draft',{reason:'Make the requested changes'});
  assert.equal(flow.order.status,'DRAFT');assert.equal(flow.order.quote,null);
  assert.equal(flow.order.quoteHistory.length,2);assert.equal(flow.order.quoteHistory[1].total,110000);
  assert.equal(flow.order.amendment.state,'RETURNED');
  await act(user,'save',{...details,date:'2027-12-13',guests:150});
  assert.equal(flow.order.quoteHistory.length,2);
  await submit();assert.equal(flow.order.status,'PENDING');assert.equal(flow.order.quoteHistory.length,2);
  assert.equal(flow.order.layout.date,'2027-12-13');assert.equal(flow.order.guests,150);
  await act(admin,'quote',{lines,terms:'Updated request quote.'});
  assert.equal(flow.order.quoteHistory.length,2);assert.ok(flow.order.history.some(item=>item.action==='request-amendment'));
  await act(user,'accept');await act(admin,'return-draft',{reason:'No accepted quote changes'},409);
});

test('a confirmed cancellation request retains the booking until explicit approval and tracks a verified external refund',async t=>{
  const flow=await setup(t),{db,user,admin,other,act}=flow;
  await act(admin,'quote',{lines,terms:'All agreed fees.'});await act(user,'accept');
  await act(user,'payment',{reference:'DUMMY-TRANSFER'});await act(admin,'confirm-payment',{reference:'DUMMY-VERIFIED'});
  await act(user,'request-cancellation',{reason:'Our plans changed'});
  assert.equal(flow.order.status,'CONFIRMED');assert.equal(flow.order.cancellation.state,'REQUESTED');
  assert.equal((await other.call('POST','/api/celebrations',details)).status,409);
  await act(admin,'progress',{},409);await act(user,'decide-cancellation',{decision:'approve',reason:'Fake approval',refundAmount:0},422);
  await act(admin,'decide-cancellation',{decision:'decline',reason:'Discuss revised dates first'});
  assert.equal(flow.order.status,'CONFIRMED');assert.equal(flow.order.cancellation.state,'DECLINED');
  assert.equal((await other.call('POST','/api/celebrations',details)).status,409);
  await act(user,'request-cancellation',{reason:'Please proceed with cancellation'});
  await act(admin,'decide-cancellation',{decision:'approve',reason:'Agreed with customer',refundAmount:100001},422);
  await act(admin,'decide-cancellation',{decision:'approve',reason:'Agreed refund after manual review',refundAmount:80000});
  assert.equal(flow.order.status,'CANCELLED');assert.deepEqual(flow.order.cancellation.refund,{amount:80000,state:'PENDING'});
  assert.equal((await other.call('POST','/api/celebrations',details)).status,201);
  await act(user,'record-refund',{reference:'DUMMY-REFUND'},422);
  await act(admin,'record-refund',{reference:'x'},422);
  await act(admin,'record-refund',{reference:'DUMMY-EXTERNAL-REFUND'});
  assert.equal(flow.order.cancellation.refund.state,'RECORDED');assert.equal(flow.order.cancellation.refund.reference,'DUMMY-EXTERNAL-REFUND');
  assert.equal(flow.order.payment.amount,100000);assert.equal(flow.order.payment.verified,true);
  await act(admin,'record-refund',{reference:'DUPLICATE'},409);await act(admin,'progress',{},409);
  assert.ok(db.prepare("SELECT count(*) AS n FROM notifications WHERE kind='CELEBRATION_CANCELLATION'").get().n>=4);
  assert.equal(db.prepare("SELECT count(*) AS n FROM notifications WHERE kind='CELEBRATION_REFUND'").get().n,1);
});

test('unpaid cancellation needs an explicit zero refund and cannot bypass pending amendment or cancellation decisions',async t=>{
  const flow=await setup(t),{user,admin,act}=flow;
  await act(user,'request-amendment',{reason:'Change the setup'});
  await act(user,'request-cancellation',{reason:'Cancel instead'});
  assert.equal(flow.order.status,'PENDING');
  await act(user,'request-cancellation',{reason:'Duplicate'},409);
  await act(admin,'return-draft',{reason:'Bypass cancellation'},409);
  await act(admin,'decide-cancellation',{decision:'approve',reason:'Accepted cancellation',refundAmount:1},422);
  await act(admin,'decide-cancellation',{decision:'approve',reason:'Accepted cancellation'},422);
  await act(admin,'decide-cancellation',{decision:'approve',reason:'No payment received',refundAmount:0});
  assert.equal(flow.order.status,'CANCELLED');assert.deepEqual(flow.order.cancellation.refund,{amount:0,state:'NOT_DUE'});
  assert.equal(flow.order.amendment.state,'CANCELLED');
  await act(admin,'record-refund',{reference:'No amount due'},409);await act(user,'request-amendment',{reason:'Reopen'},409);
});

test('cancellation reconciles a reported payment before recording its refund amount',async t=>{
  const flow=await setup(t),{user,admin,act}=flow;
  await act(admin,'quote',{lines,terms:'All agreed fees.'});await act(user,'accept');await act(user,'payment',{reference:'DUMMY-PAYMENT'});
  await act(user,'request-cancellation',{reason:'Cancel before confirmation'});
  await act(admin,'decide-cancellation',{decision:'approve',reason:'Reviewed',refundAmount:0},422);
  await act(admin,'decide-cancellation',{decision:'approve',reason:'Reviewed',paymentReceived:false,reference:'DUMMY-NOT-RECEIVED',refundAmount:1},422);
  assert.equal(flow.order.payment.verified,false);assert.equal(flow.order.status,'PAYMENT_REVIEW');
  assert.equal((await user.call('GET',`/api/celebrations/${flow.order.id}`)).data.order.payment.received,undefined);
  await act(admin,'decide-cancellation',{decision:'approve',reason:'Transfer received; full refund agreed',paymentReceived:true,reference:'DUMMY-RECEIPT-VERIFICATION',refundAmount:100000});
  assert.equal(flow.order.status,'CANCELLED');assert.equal(flow.order.payment.verified,true);
  assert.equal(flow.order.payment.verificationReference,'DUMMY-RECEIPT-VERIFICATION');assert.equal(flow.order.cancellation.refund.amount,100000);
});
