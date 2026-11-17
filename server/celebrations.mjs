import { randomUUID } from 'node:crypto';
import { venues, conferenceKinds } from '../src/data.js';
import { validateRequest, validDate } from '../src/domain.js';
import { essentialPrice, extraKinds, extraStyles, preferenceDirectory, quoteKeys } from '../src/celebration.js';
import { transaction } from './database.mjs';
import { validatePlan } from './planning.mjs';
import { isBlocked } from './marketplace.mjs';
import { notify } from './notifications.mjs';
import { queueQuoteMail } from './mail.mjs';
import { runtimeFor } from './runtime.mjs';

const email=value=>typeof value==='string'&&value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const view=row=>({id:row.id,planId:row.plan_id,...JSON.parse(row.data),status:row.status,version:row.version,quote:row.quote?JSON.parse(row.quote):null,payment:row.payment?JSON.parse(row.payment):null,history:JSON.parse(row.history),createdAt:row.created_at,updatedAt:row.updated_at});
export async function celebrationApi(db,req,res,url,{account,body,ErrorType:E,json,pagination,page}) {
  const match=/^\/api\/(admin\/)?celebrations(?:\/([a-f0-9-]{36})(?:\/(floor-plan))?)?$/.exec(url.pathname);
  if(!match)return false;
  const fail=(status,code,message)=>{throw new E(status,code,message);};
  if(!account)fail(401,'ACCOUNT_REQUIRED','Sign in first.');
  const admin=!!match[1],id=match[2];
  if(admin&&!account.is_admin)fail(403,'ADMIN_REQUIRED','Admin access is required.');
  if(!admin&&req.method==='POST'&&runtimeFor(req).production&&!account.email_verified)fail(403,'EMAIL_VERIFY_REQUIRED','Verify your email before requesting an event.');
  const unavailable=data=>isBlocked(db,data,id||'');
  const normalize=input=>{
    const selection=Object.fromEntries(['venueId','spaceId','packageId','date','guests','event','session'].map(key=>[key,input[key]]));
    if(validateRequest(selection)||!['wedding','engagement','henna'].includes(selection.event))fail(422,'INVALID_ORDER','Choose the venue, date and guest count.');
    const venue=venues.find(v=>v.id===selection.venueId),space=venue.spaces.find(s=>s.id===selection.spaceId);
    if(runtimeFor(req).production&&venue.isSample!==false)fail(422,'INVALID_ORDER','Choose a published venue.');
    if(conferenceKinds.includes(space.kind||venue.kind))fail(422,'INVALID_ORDER','Choose a celebration space.');
    if(unavailable(selection))fail(409,'DATE_BLOCKED','Choose another date or session.');
    const pkg=venue.packages.find(p=>p.id===selection.packageId);
    if(!Number.isSafeInteger(input.budget)||input.budget<1||input.budget>1e9||typeof input.partnerEmail!=='string'||(input.partnerEmail!==''&&!email(input.partnerEmail.trim()))||typeof input.notes!=='string'||input.notes.length>1000)fail(422,'INVALID_ORDER','Check the budget and contact details.');
    if(!Array.isArray(input.extras)||input.extras.length>extraKinds.length||new Set(input.extras.map(x=>x?.kind)).size!==input.extras.length)fail(422,'INVALID_ORDER','Choose each extra once.');
    const extras=input.extras.map(item=>{
      if(!item||!extraKinds.includes(item.kind)||!extraStyles[item.kind].some(x=>x[0]===item.style)||!Number.isSafeInteger(item.quantity)||item.quantity<1||item.quantity>1200)fail(422,'INVALID_ORDER','Check the extras.');
      let name={en:'Weddo recommendation',ar:'ترشيح من ويدو'};
      if(item.choice!=='team'){
        const person=preferenceDirectory.find(x=>x.id===item.choice&&x.kind===item.kind);
        if(!person)fail(422,'INVALID_ORDER','Choose an available preference.');
        name=person.name;
      }
      return {kind:item.kind,choice:item.choice,style:item.style,quantity:item.kind==='catering'?item.quantity:1,name};
    });
    return {...selection,budget:input.budget,partnerEmail:input.partnerEmail.trim().toLowerCase(),notes:input.notes.trim(),extras,essential:essentialPrice(pkg,selection.guests),snapshot:{name:venue.name,space:space.name,package:pkg.name||{en:pkg.id,ar:pkg.id},isSample:venue.isSample!==false,includes:['spaceHire','tables','decor']}};
  };
  if(!id&&req.method==='GET'){
    const {limit,offset}=pagination(url.searchParams);
    const rows=admin?db.prepare("SELECT c.*,a.email AS customer_email FROM celebrations c JOIN accounts a ON a.id=c.account_id WHERE c.status!='DRAFT' ORDER BY c.updated_at DESC,c.id DESC LIMIT ? OFFSET ?").all(limit+1,offset):db.prepare('SELECT * FROM celebrations WHERE account_id=? ORDER BY updated_at DESC,id DESC LIMIT ? OFFSET ?').all(account.id,limit+1,offset);
    json(res,200,page(rows.map(row=>({...view(row),...(admin?{customerEmail:row.customer_email}:{})})),limit,offset));return true;
  }
  if(!id&&req.method==='POST'&&!admin){
    const input=await body(req),data=normalize(input);
    if(input.clientId!==undefined&&(typeof input.clientId!=='string'||!/^[a-f0-9-]{36}$/.test(input.clientId)))fail(422,'INVALID_ORDER','Invalid request identifier.');
    const result=transaction(db,()=>{
      if(input.clientId){
        const previous=db.prepare('SELECT * FROM celebrations WHERE id=?').get(input.clientId);
        if(previous){if(previous.account_id!==account.id)fail(409,'CONFLICT','Request identifier unavailable.');return view(previous);}
      }
      if(db.prepare('SELECT count(*) AS n FROM celebrations WHERE account_id=?').get(account.id).n>=50||db.prepare('SELECT count(*) AS n FROM event_plans WHERE account_id=?').get(account.id).n>=20)fail(422,'PLAN_LIMIT','This account has reached its event limit.');
      const planId=randomUUID(),orderId=input.clientId||randomUUID(),now=new Date().toISOString();
      const plan=validatePlan({name:`${data.snapshot.name.ar} — ${data.date}`.slice(0,100),type:'wedding',date:data.date,budget:data.budget,guests:[],tables:[]},E);
      db.prepare('INSERT INTO event_plans (id,account_id,data,created_at,updated_at) VALUES (?,?,?,?,?)').run(planId,account.id,JSON.stringify(plan),now,now);
      db.prepare('INSERT INTO celebrations (id,account_id,plan_id,data,created_at,updated_at) VALUES (?,?,?,?,?,?)').run(orderId,account.id,planId,JSON.stringify(data),now,now);
      return view(db.prepare('SELECT * FROM celebrations WHERE id=?').get(orderId));
    });
    json(res,201,{order:result});return true;
  }
  const row=id&&db.prepare('SELECT c.*,a.email AS customer_email FROM celebrations c JOIN accounts a ON a.id=c.account_id WHERE c.id=?').get(id);
  if(!row||(!admin&&row.account_id!==account.id)||(admin&&row.status==='DRAFT'))fail(404,'NOT_FOUND','Order not found.');
  if(match[3]){
    const data=JSON.parse(row.data),floor=data.layout?.floorPlan;
    const media=floor&&db.prepare('SELECT type,bytes FROM event_plan_media WHERE id=? AND plan_id=?').get(floor.id,row.plan_id);
    if(req.method!=='GET'||!media)fail(404,'NOT_FOUND','Floor plan not found.');
    res.writeHead(200,{'Content-Type':media.type,'Content-Length':media.bytes.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(media.bytes);return true;
  }
  if(req.method==='GET'){json(res,200,{order:{...view(row),...(admin?{customerEmail:row.customer_email}:{})}});return true;}
  if(req.method!=='POST')fail(404,'NOT_FOUND','Endpoint not found.');
  const input=await body(req);
  if(!Number.isSafeInteger(input.version)||input.version!==row.version)fail(409,'CONFLICT','This order changed. Refresh it.');
  const result=transaction(db,()=>{
    let data=JSON.parse(row.data),status=row.status,quote=row.quote?JSON.parse(row.quote):null,payment=row.payment?JSON.parse(row.payment):null;
    const reason=()=>{
      if(typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>1000)fail(422,'INVALID_REASON','Add a reason of up to 1000 characters.');
      return input.reason.trim();
    };
    const archiveQuote=why=>{
      if(!quote)return;
      const previous=data.quoteHistory||[];
      if(previous.length>=50)fail(422,'QUOTE_LIMIT','This request has reached its quote revision limit.');
      data.quoteHistory=[...previous,{...quote,archivedAt:new Date().toISOString(),archivedBy:account.id,reason:why}];
    };
    const notifyAdmins=kind=>{for(const reviewer of db.prepare('SELECT id FROM accounts WHERE is_admin=1').all())notify(db,reviewer.id,kind,{orderId:id,admin:true});};
    if(data.cancellation?.state==='REQUESTED'&&input.action!=='decide-cancellation')fail(409,'CANCELLATION_PENDING','The cancellation request needs an admin decision first.');
    if(data.amendment?.state==='REQUESTED'&&!['return-draft','decline','request-cancellation','decide-cancellation'].includes(input.action))fail(409,'AMENDMENT_PENDING','The requested changes need an admin review first.');
    if(!admin&&input.action==='save'){
      if(status!=='DRAFT')fail(409,'ORDER_LOCKED','Submitted orders cannot be edited.');
      data={...data,...normalize(input)};
      const plan=db.prepare('SELECT data FROM event_plans WHERE id=? AND account_id=?').get(row.plan_id,account.id),planData=JSON.parse(plan.data);
      if(planData.date!==data.date||planData.budget!==data.budget)db.prepare('UPDATE event_plans SET data=?,version=version+1,updated_at=? WHERE id=?').run(JSON.stringify({...planData,date:data.date,budget:data.budget}),new Date().toISOString(),row.plan_id);
    }else if(!admin&&input.action==='submit'){
      if(status!=='DRAFT')fail(409,'ORDER_LOCKED','This order is already submitted.');
      const plan=db.prepare('SELECT * FROM event_plans WHERE id=? AND account_id=?').get(row.plan_id,account.id);
      if(!plan||input.planVersion!==plan.version)fail(409,'CONFLICT','Review the latest saved design.');
      const validated=normalize(data),saved=JSON.parse(plan.data);
      if(saved.date!==data.date)fail(422,'PLAN_DATE_MISMATCH','Confirm the same date in the room details and event plan.');
      if(saved.guests.filter(g=>g.rsvp!=='no').length>data.guests)fail(422,'TOO_MANY_GUESTS','The guest list exceeds your requested guest count.');
      // Freeze execution details; guest contact details and unrelated planning notes stay private.
      data={...data,...validated,layout:{id:row.plan_id,version:plan.version,name:saved.name,date:data.date,type:'wedding',tables:saved.tables,features:saved.features||[],floorPlan:saved.floorPlan||null,guests:saved.guests.map(g=>({id:g.id,name:g.name,meal:g.meal,group:g.group,rsvp:g.rsvp}))}};
      status='PENDING';
      for(const reviewer of db.prepare('SELECT id FROM accounts WHERE is_admin=1').all())notify(db,reviewer.id,'CELEBRATION_NEW',{orderId:id});
    }else if(admin&&input.action==='quote'){
      if(!['PENDING','OFFERED'].includes(status))fail(409,'ORDER_LOCKED','This order cannot be repriced.');
      if(!validDate(data.date)||unavailable(data))fail(409,'DATE_BLOCKED','Reconfirm the date with the customer.');
      const keys=quoteKeys(data.extras);
      if(!Array.isArray(input.lines)||input.lines.length!==keys.length||new Set(input.lines.map(x=>x?.key)).size!==keys.length||input.lines.some(x=>!x||!keys.includes(x.key)||!Number.isSafeInteger(x.amount)||x.amount<0||x.amount>1e9)||typeof input.terms!=='string'||!input.terms.trim()||input.terms.length>2000)fail(422,'INVALID_QUOTE','Price every requested item and include the terms.');
      const total=input.lines.reduce((sum,x)=>sum+x.amount,0);
      if(total<1||total>1e9||input.lines.find(x=>x.key==='essential').amount<1)fail(422,'INVALID_QUOTE','Check the final total.');
      archiveQuote('REPRICED');
      quote={lines:keys.map(key=>({key,amount:input.lines.find(x=>x.key===key).amount})),total,terms:input.terms.trim(),sentAt:new Date().toISOString(),recipients:[...new Set([row.customer_email,data.partnerEmail].filter(Boolean))],delivery:'LOCAL_PREVIEW'};
      queueQuoteMail(db,req,{id,accountId:row.account_id,customerEmail:row.customer_email,data,quote});
      status='OFFERED';notify(db,row.account_id,'CELEBRATION_QUOTE',{orderId:id});
    }else if(!admin&&input.action==='request-amendment'){
      if(!['PENDING','OFFERED'].includes(status)||payment)fail(409,'ORDER_LOCKED','Only unpaid requests awaiting review can be amended.');
      data.amendment={state:'REQUESTED',reason:reason(),requestedAt:new Date().toISOString()};notifyAdmins('CELEBRATION_AMENDMENT');
    }else if(admin&&input.action==='return-draft'){
      if(!['PENDING','OFFERED'].includes(status)||payment)fail(409,'ORDER_LOCKED','Only unpaid requests awaiting review can return to draft.');
      const explanation=reason();archiveQuote(explanation);quote=null;status='DRAFT';
      data.amendment={...data.amendment,state:'RETURNED',decisionReason:explanation,decidedBy:account.id,decidedAt:new Date().toISOString()};
      notify(db,row.account_id,'CELEBRATION_AMENDMENT',{orderId:id});
    }else if(!admin&&input.action==='request-cancellation'){
      if(!['PENDING','OFFERED','PAYMENT_PENDING','PAYMENT_REVIEW','CONFIRMED','PREPARING'].includes(status))fail(409,'ORDER_LOCKED','This request cannot be cancelled.');
      data.cancellation={state:'REQUESTED',reason:reason(),requestedAt:new Date().toISOString()};notifyAdmins('CELEBRATION_CANCELLATION');
    }else if(admin&&input.action==='decide-cancellation'){
      if(data.cancellation?.state!=='REQUESTED'||!['approve','decline'].includes(input.decision))fail(409,'ORDER_LOCKED','There is no cancellation request awaiting this decision.');
      const explanation=reason();
      if(input.decision==='approve'){
        if(payment&&!payment.verified){
          if(typeof input.paymentReceived!=='boolean'||typeof input.reference!=='string'||input.reference.trim().length<3||input.reference.length>120)fail(422,'PAYMENT_UNRESOLVED','Verify whether the reported external payment was received and record its reference.');
          payment={...payment,verified:input.paymentReceived,received:input.paymentReceived,verifiedBy:account.id,verifiedAt:new Date().toISOString(),verificationReference:input.reference.trim()};
        }
        const paid=payment?.verified?payment.amount:0;
        if(!Number.isSafeInteger(input.refundAmount)||input.refundAmount<0||input.refundAmount>paid)fail(422,'INVALID_REFUND','Record the agreed refund amount within the verified payment total.');
        // Manual review records an agreed amount; it neither applies a refund policy nor transfers money.
        data.cancellation.refund={amount:input.refundAmount,state:input.refundAmount?'PENDING':'NOT_DUE'};status='CANCELLED';
        if(data.amendment?.state==='REQUESTED')data.amendment={...data.amendment,state:'CANCELLED',decidedBy:account.id,decidedAt:new Date().toISOString()};
      }
      data.cancellation={...data.cancellation,state:input.decision==='approve'?'APPROVED':'DECLINED',decisionReason:explanation,decidedBy:account.id,decidedAt:new Date().toISOString()};
      notify(db,row.account_id,'CELEBRATION_CANCELLATION',{orderId:id});
    }else if(admin&&input.action==='record-refund'){
      if(status!=='CANCELLED'||data.cancellation?.state!=='APPROVED'||data.cancellation.refund?.state!=='PENDING')fail(409,'ORDER_LOCKED','There is no agreed refund awaiting verification.');
      if(typeof input.reference!=='string'||input.reference.trim().length<3||input.reference.length>120)fail(422,'INVALID_REFUND','Record the verified external refund reference.');
      data.cancellation.refund={...data.cancellation.refund,state:'RECORDED',reference:input.reference.trim(),verifiedBy:account.id,verifiedAt:new Date().toISOString()};
      notify(db,row.account_id,'CELEBRATION_REFUND',{orderId:id});
    }else if(!admin&&input.action==='accept'){
      if(status!=='OFFERED'||!quote)fail(409,'ORDER_LOCKED','There is no current quote to accept.');
      if(!validDate(data.date)||unavailable(data))fail(409,'DATE_BLOCKED','Ask the team to reconfirm the date.');
      status='PAYMENT_PENDING';quote={...quote,acceptedAt:new Date().toISOString()};
    }else if(!admin&&input.action==='payment'){
      if(!['PAYMENT_PENDING','PAYMENT_REVIEW'].includes(status)||typeof input.reference!=='string'||input.reference.trim().length<3||input.reference.length>120)fail(422,'INVALID_PAYMENT','Enter your external payment reference.');
      payment={reference:input.reference.trim(),reportedAt:new Date().toISOString(),amount:quote.total,verified:false};status='PAYMENT_REVIEW';
      for(const reviewer of db.prepare('SELECT id FROM accounts WHERE is_admin=1').all())notify(db,reviewer.id,'CELEBRATION_PAYMENT',{orderId:id});
    }else if(admin&&input.action==='confirm-payment'){
      if(status!=='PAYMENT_REVIEW'||!payment||typeof input.reference!=='string'||input.reference.trim().length<3||input.reference.length>120)fail(422,'INVALID_PAYMENT','Verify the external payment and record its reference.');
      if(!validDate(data.date)||unavailable(data))fail(409,'DATE_BLOCKED','Reconfirm the date before confirming this order.');
      payment={...payment,verified:true,verifiedBy:account.id,verifiedAt:new Date().toISOString(),verificationReference:input.reference.trim()};status='CONFIRMED';notify(db,row.account_id,'CELEBRATION_UPDATE',{orderId:id});
    }else if(admin&&input.action==='progress'){
      const next={CONFIRMED:'PREPARING',PREPARING:'COMPLETED'}[status];
      if(!next)fail(409,'ORDER_LOCKED','This order cannot advance.');status=next;notify(db,row.account_id,'CELEBRATION_UPDATE',{orderId:id});
    }else if(admin&&input.action==='decline'){
      if(!['PENDING','OFFERED'].includes(status)||typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>1000)fail(422,'INVALID_ORDER','Add a reason for declining this request.');
      data.declineReason=input.reason.trim();status='DECLINED';notify(db,row.account_id,'CELEBRATION_UPDATE',{orderId:id});
    }else fail(422,'INVALID_ACTION','Choose an allowed action.');
    const now=new Date().toISOString(),history=JSON.parse(row.history);
    history.push({status,at:now,action:input.action,by:account.id,...(typeof input.reason==='string'?{reason:input.reason.trim()}:{}),...(input.action==='decide-cancellation'?{decision:input.decision,...(input.decision==='approve'?{refundAmount:input.refundAmount}:{})}:{}),...(input.action==='record-refund'?{reference:input.reference.trim()}:{})});
    const updated=db.prepare('UPDATE celebrations SET data=?,status=?,quote=?,payment=?,history=?,version=version+1,updated_at=? WHERE id=? AND version=?').run(JSON.stringify(data),status,quote?JSON.stringify(quote):null,payment?JSON.stringify(payment):null,JSON.stringify(history),now,id,input.version);
    if(!updated.changes)fail(409,'CONFLICT','This order changed. Refresh it.');
    return {...view(db.prepare('SELECT * FROM celebrations WHERE id=?').get(id)),...(admin?{customerEmail:row.customer_email}:{})};
  });
  json(res,200,{order:result});return true;
}
