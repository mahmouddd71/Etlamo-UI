import { randomUUID } from 'node:crypto';
import { transaction } from './database.mjs';
import { notify } from './notifications.mjs';
import { orderMailStatus } from './mail.mjs';

export async function celebrationMessagesApi(db,req,res,url,{account,body,ErrorType:E,json,pagination,page}){
  const match=/^\/api\/(admin\/)?celebrations\/([a-f0-9-]{36})\/(messages|mail)(?:\/([a-f0-9-]{36})\/retry)?$/.exec(url.pathname);
  if(!match)return false;
  const admin=!!match[1],id=match[2],fail=(status,code)=>{throw new E(status,code,'This request is unavailable.');};
  if(!account)fail(401,'ACCOUNT_REQUIRED');
  if(admin&&!account.is_admin)fail(403,'ADMIN_REQUIRED');
  const order=db.prepare('SELECT account_id,status FROM celebrations WHERE id=?').get(id);
  if(!order||(!admin&&order.account_id!==account.id)||(admin&&order.status==='DRAFT'))fail(404,'NOT_FOUND');
  if(match[3]==='mail'){
    if(req.method==='GET'&&!match[4]){json(res,200,{items:orderMailStatus(db,id).map(({providerId,...item})=>item)});return true;}
    if(req.method==='POST'&&admin&&match[4]){
      const result=db.prepare("UPDATE mail_outbox SET status='PENDING',next_attempt=?,last_error='' WHERE id=? AND entity_id LIKE ? AND purpose='QUOTE' AND status='FAILED' AND expires>? AND attempts<5").run(Date.now(),match[4],`${id}:%`,Date.now());
      if(!result.changes)fail(409,'MAIL_RETRY_UNAVAILABLE');
      json(res,200,{ok:true});return true;
    }
    fail(404,'NOT_FOUND');
  }
  if(match[4])fail(404,'NOT_FOUND');
  if(req.method==='GET'){
    const {limit,offset}=pagination(url.searchParams),rows=db.prepare('SELECT id,kind,text,created_at AS createdAt FROM celebration_messages WHERE order_id=? ORDER BY created_at,id LIMIT ? OFFSET ?').all(id,limit+1,offset);
    json(res,200,page(rows,limit,offset));return true;
  }
  if(req.method==='POST'){
    if(order.status==='DRAFT')fail(409,'ORDER_NOT_SUBMITTED');
    const input=await body(req);
    if(typeof input.text!=='string'||!input.text.trim()||input.text.length>2000||typeof input.nonce!=='string'||!/^[a-f0-9-]{36}$/.test(input.nonce))fail(422,'INVALID_MESSAGE');
    transaction(db,()=>{
      const duplicate=db.prepare('SELECT id FROM celebration_messages WHERE order_id=? AND sender=? AND nonce=?').get(id,account.id,input.nonce);
      if(!duplicate&&db.prepare('SELECT count(*) AS n FROM celebration_messages WHERE order_id=?').get(id).n>=400)fail(422,'MESSAGE_LIMIT');
      const result=db.prepare('INSERT OR IGNORE INTO celebration_messages (id,order_id,sender,kind,text,nonce,created_at) VALUES (?,?,?,?,?,?,?)').run(randomUUID(),id,account.id,admin?'ADMIN':'CUSTOMER',input.text.trim(),input.nonce,new Date().toISOString());
      if(result.changes){
        if(admin)notify(db,order.account_id,'CELEBRATION_MESSAGE',{orderId:id});
        else for(const a of db.prepare('SELECT id FROM accounts WHERE is_admin=1').all())notify(db,a.id,'CELEBRATION_MESSAGE_ADMIN',{orderId:id});
      }
    });
    json(res,200,{ok:true});return true;
  }
  fail(404,'NOT_FOUND');
}
