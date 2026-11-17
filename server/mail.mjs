import { randomUUID } from 'node:crypto';
import { runtimeFor } from './runtime.mjs';
import { extraNames } from '../src/celebration.js';
import { transaction } from './database.mjs';

export const mailMode=req=>runtimeFor(req).mailMode||(runtimeFor(req).mailPreview?'preview':'disabled');
export function publicOrigin(req){
  const runtime=runtimeFor(req);
  return runtime.production?runtime.publicOrigins[0]:`http://${req.headers.host}`;
}
export function queueMail(db,req,{accountId,entityId,purpose,recipient,subject,text,expires}){
  const mode=mailMode(req),now=Date.now(),status=mode==='resend'?'PENDING':mode==='preview'?'PREVIEW':'DISABLED';
  if(typeof recipient!=='string'||recipient.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))throw new Error('Invalid mail recipient');
  db.prepare('INSERT OR IGNORE INTO mail_outbox (id,account_id,entity_id,purpose,recipient,subject,text,status,next_attempt,expires,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),accountId||null,entityId,purpose,recipient,subject,mode==='disabled'?'':text,status,now,Math.min(expires,now+23*3600000),now);
  return {delivery:mode==='resend'?'QUEUED':mode==='preview'?'LOCAL_PREVIEW':'DISABLED'};
}
export function queueQuoteMail(db,req,{id,accountId,data,quote}){
  db.prepare("UPDATE mail_outbox SET status='CANCELLED',text='' WHERE purpose='QUOTE' AND entity_id LIKE ? AND status IN ('PENDING','PREVIEW','FAILED','SENDING')").run(`${id}:%`);
  const title='Weddo | عرض سعر مناسبتكم / Celebration quote';
  const labels={essential:'Essential — القاعة وتجهيز العدد والديكور الستاندرد',service:'Service fees / رسوم الخدمة',tax:'Taxes / الضرائب'};
  const lines=quote.lines.map(line=>`${labels[line.key]||`${extraNames[line.key]?.en} / ${extraNames[line.key]?.ar}`} ${data.extras.find(x=>x.kind===line.key)?.name?.ar||''}: ${line.amount} EGP`);
  const text=[title,data.snapshot.name.ar,data.date,`${data.guests} guests / ضيف`,...lines,`Total / الإجمالي: ${quote.total} EGP`,quote.terms,`${publicOrigin(req)}/#/celebrations/${id}`].join('\n');
  let result;
  for(const recipient of quote.recipients)result=queueMail(db,req,{accountId,entityId:`${id}:${quote.sentAt}`,purpose:'QUOTE',recipient,subject:title,text,expires:Date.now()+23*3600000});
  quote.delivery=result?.delivery||'DISABLED';
}
export function cancelSecurityMail(db,accountId,purpose){
  db.prepare("UPDATE mail_outbox SET status='CANCELLED',text='' WHERE account_id=? AND purpose=? AND status IN ('PENDING','PREVIEW','FAILED','SENDING')").run(accountId,purpose);
}
export function orderMailStatus(db,id){
  return db.prepare("SELECT id,recipient,status,attempts,last_error AS error,provider_id AS providerId FROM mail_outbox WHERE purpose='QUOTE' AND entity_id LIKE ? ORDER BY created_at DESC LIMIT 20").all(`${id}:%`);
}
// Retry only within the provider's idempotency window; uncertain old sends require operator review.
export async function deliverMail(db,{apiKey,from,fetcher=fetch,now=Date.now,limit=25}={}){
  if(typeof apiKey!=='string'||!apiKey||/\s/.test(apiKey)||typeof from!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from))throw new Error('Configure the mail API key and verified sender.');
  const clock=typeof now==='function'?now:()=>now;
  const summary={sent:0,retried:0,failed:0,cancelled:0};
  let current=clock();
  db.prepare("UPDATE mail_outbox SET status='FAILED',last_error='EXPIRED',text='' WHERE status IN ('PENDING','SENDING') AND expires<=?").run(current);
  db.prepare("UPDATE mail_outbox SET text='' WHERE expires<=?").run(current);
  db.prepare("UPDATE mail_outbox SET status='PENDING' WHERE status='SENDING' AND next_attempt<=? AND expires>?").run(current,current);
  for(let index=0;index<Math.min(100,Math.max(1,limit));index++){
    current=clock();
    const row=transaction(db,()=>{
      const selected=db.prepare("SELECT * FROM mail_outbox WHERE status='PENDING' AND next_attempt<=? AND expires>? ORDER BY created_at,id LIMIT 1").get(current,current);
      if(selected)db.prepare("UPDATE mail_outbox SET status='SENDING',attempts=attempts+1,next_attempt=? WHERE id=? AND status='PENDING'").run(current+120000,selected.id);
      return selected;
    });
    if(!row)break;
    const claim=row.attempts+1;
    const update=(sql,...values)=>db.prepare(sql+" WHERE id=? AND status='SENDING' AND attempts=?").run(...values,row.id,claim);
    if(row.expires<=clock()){update("UPDATE mail_outbox SET status='FAILED',last_error='EXPIRED',text=''");summary.failed++;continue;}
    if(['VERIFY','RESET'].includes(row.purpose)&&!db.prepare('SELECT 1 FROM account_tokens WHERE token_hash=? AND account_id=? AND purpose=? AND used=0 AND expires>?').get(row.entity_id,row.account_id,row.purpose,clock())){update("UPDATE mail_outbox SET status='CANCELLED',text=''");summary.cancelled++;continue;}
    if(row.purpose==='QUOTE'){
      const orderId=row.entity_id.split(':')[0],order=db.prepare('SELECT status,quote FROM celebrations WHERE id=?').get(orderId);
      if(!order||!['OFFERED','PAYMENT_PENDING','PAYMENT_REVIEW','CONFIRMED','PREPARING','COMPLETED'].includes(order.status)||!row.entity_id.endsWith(JSON.parse(order.quote||'{}').sentAt||'invalid')){
        update("UPDATE mail_outbox SET status='CANCELLED',text=''");summary.cancelled++;continue;
      }
    }
    try{
      const response=await fetcher('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json','Idempotency-Key':`weddo-mail/${row.id}`},body:JSON.stringify({from,to:[row.recipient],subject:row.subject,text:row.text}),signal:AbortSignal.timeout(15000),redirect:'error'});
      if(!response.ok){const error=new Error('Provider rejected mail');error.status=response.status;throw error;}
      const receipt=await response.json();
      if(typeof receipt.id!=='string'||receipt.id.length>200)throw new Error('Invalid provider receipt');
      if(update("UPDATE mail_outbox SET status='SENT',provider_id=?,last_error='',text=''",receipt.id).changes)summary.sent++;
    }catch(error){
      const attempts=claim,retry=attempts<5&&row.expires>clock()+Math.min(3600000,30000*2**attempts)&&(!error.status||error.status===429||error.status>=500);
      if(update('UPDATE mail_outbox SET status=?,next_attempt=?,last_error=?',retry?'PENDING':'FAILED',clock()+Math.min(3600000,30000*2**attempts),error.status?`HTTP_${error.status}`:'NETWORK_OR_RECEIPT_ERROR').changes)summary[retry?'retried':'failed']++;
    }
  }
  return summary;
}
