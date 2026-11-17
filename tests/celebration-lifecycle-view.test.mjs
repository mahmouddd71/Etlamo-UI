import test from 'node:test';
import assert from 'node:assert/strict';
import { lifecycleView } from '../src/celebration-lifecycle-views.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const base={id:'dummy-order',version:4,status:'OFFERED'};
const view=(order,admin=false,lang='en')=>lifecycleView({...base,...order},{admin,lang,escape});

test('lifecycle view escapes stored reasons, references, quote contents and form attributes',()=>{
  const payload='<img src=x onerror=alert(1)>"',escaped=escape(payload);
  const html=view({id:payload,amendment:{state:'RETURNED',reason:payload,decisionReason:payload},cancellation:{state:'APPROVED',reason:payload,decisionReason:payload,refund:{amount:1,state:'RECORDED',reference:payload}},quoteHistory:[{total:10,terms:payload,lines:[{key:payload,amount:10}],reason:payload,sentAt:'invalid',archivedAt:'invalid'}]});
  assert.ok(!html.includes(payload));assert.ok(html.includes(escaped));assert.ok(html.includes(`data-id="${escaped}"`));
  assert.ok(!html.includes('<script'));assert.ok(html.includes('Previous quotes · reference only'));
});

test('pending cancellation exposes only admin decisions and requires explicit refund and external payment reconciliation',()=>{
  const order={status:'PAYMENT_REVIEW',payment:{amount:120000,verified:false},cancellation:{state:'REQUESTED',reason:'Dummy cancellation'}};
  const admin=view(order,true);
  assert.equal((admin.match(/data-action="decide-cancellation"/g)||[]).length,2);
  assert.ok(admin.includes('name="decision" value="approve"'));assert.ok(admin.includes('name="decision" value="decline"'));
  assert.ok(admin.includes('name="paymentReceived" required'));assert.ok(admin.includes('name="reference" minlength="3" maxlength="120" required'));
  assert.ok(admin.includes('name="refundAmount" min="0" max="120000" step="1" required'));
  assert.ok(!admin.includes('data-action="return-draft"'));assert.ok(!admin.includes('data-action="record-refund"'));
  const customer=view(order);assert.ok(!customer.includes('<form'));assert.ok(customer.includes('stays reserved until the admin approves'));
});

test('pending amendment leaves cancellation available and returns unpaid requests to draft',()=>{
  const order={amendment:{state:'REQUESTED',reason:'Change the layout'}};
  const customer=view(order);assert.ok(!customer.includes('data-action="request-amendment"'));assert.ok(customer.includes('data-action="request-cancellation"'));
  const admin=view(order,true);assert.ok(admin.includes('data-action="return-draft"'));assert.ok(!admin.includes('data-action="request-cancellation"'));
  assert.ok(view({status:'DRAFT',amendment:{state:'RETURNED',decisionReason:'Update room details'}},false,'ar').includes('عدّل التفاصيل'));
  assert.ok(!view({status:'PAYMENT_PENDING',payment:null},true).includes('data-action="return-draft"'));
});

test('approved cancellations expose a manual refund form only until its reference is recorded',()=>{
  const cancellation={state:'APPROVED',reason:'Dummy',refund:{amount:500,state:'PENDING'}};
  const pending=view({status:'CANCELLED',cancellation},true,'ar');
  assert.ok(pending.includes('data-action="record-refund"'));assert.ok(pending.includes('مرجع التحقق من الاسترداد الخارجي'));
  assert.ok(!view({status:'CANCELLED',cancellation}).includes('data-action="record-refund"'));
  const recorded=view({status:'CANCELLED',cancellation:{...cancellation,refund:{...cancellation.refund,state:'RECORDED',reference:'DUMMY-REFUND'}}},true);
  assert.ok(!recorded.includes('data-action="record-refund"'));assert.ok(recorded.includes('DUMMY-REFUND'));
});
