import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/database.mjs';
import {queueMail,deliverMail,cancelSecurityMail,publicOrigin} from '../server/mail.mjs';
test('mail outbox retries with stable identity, expires safely and never sends previews',async t=>{
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const now=Date.now(),req={headers:{host:'localhost:4173'},weddoRuntime:{mailMode:'resend'}};
  const input={entityId:'fixture',purpose:'NOTICE',recipient:'dummy@example.test',subject:'Fixture',text:'Dummy recovery link',expires:now+1000000};
  queueMail(db,req,input);queueMail(db,req,input);
  queueMail(db,{headers:{host:'localhost:4173'}},{...input,entityId:'preview'});
  assert.equal(db.prepare('SELECT count(*) AS n FROM mail_outbox').get().n,2);
  const seen=[];
  const first=await deliverMail(db,{apiKey:'dummy-key',from:'from@example.test',now:now+10,fetcher:async(url,options)=>{seen.push({url,...options});return {ok:false,status:503};}});
  assert.equal(first.retried,1);assert.equal(seen.length,1);assert.equal(seen[0].url,'https://api.resend.com/emails');
  const second=await deliverMail(db,{apiKey:'dummy-key',from:'from@example.test',now:now+61000,fetcher:async(url,options)=>{seen.push({url,...options});return {ok:true,json:async()=>({id:'provider-fixture'})};}});
  assert.equal(second.sent,1);assert.equal(seen[0].headers['Idempotency-Key'],seen[1].headers['Idempotency-Key']);
  assert.equal(db.prepare("SELECT status FROM mail_outbox WHERE entity_id='preview'").get().status,'PREVIEW');
  assert.equal(db.prepare("SELECT text FROM mail_outbox WHERE entity_id='fixture'").get().text,'');
  queueMail(db,req,{...input,entityId:'expired',expires:now+1});
  const expired=await deliverMail(db,{apiKey:'dummy-key',from:'from@example.test',now:now+100,fetcher:async()=>{throw new Error('Must not send expired message');}});
  assert.equal(expired.sent,0);assert.equal(db.prepare("SELECT last_error FROM mail_outbox WHERE entity_id='expired'").get().last_error,'EXPIRED');
  assert.equal(publicOrigin({headers:{host:'attacker.test'},weddoRuntime:{production:true,publicOrigins:['https://weddo.example.test']}}),'https://weddo.example.test');
  cancelSecurityMail(db,'nonexistent','RESET');
});

test('revoked leased security mail cannot be revived or sent, and cancellation wins over provider completion',async t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());const user='mail-user',now=Date.now(),req={headers:{host:'localhost:4173'},weddoRuntime:{mailMode:'resend'}};
 db.prepare('INSERT INTO sessions (id,csrf,expires) VALUES (?,?,?)').run('fixture-owner','dummy',now+1000000);
 db.prepare('INSERT INTO accounts (id,email,password,role,request_owner) VALUES (?,?,?,?,?)').run(user,'dummy@example.test','not-a-real-password','customer','fixture-owner');
 const input={accountId:user,entityId:'a'.repeat(64),purpose:'RESET',recipient:'dummy@example.test',subject:'Fixture',text:'Dummy token',expires:now+1000000};
 queueMail(db,req,input);db.prepare("UPDATE mail_outbox SET status='SENDING',next_attempt=?").run(now-1);
 let calls=0;const deliver=()=>deliverMail(db,{apiKey:'dummy',from:'from@example.test',now:()=>now+100,fetcher:async()=>{calls++;cancelSecurityMail(db,user,'RESET');return {ok:true,json:async()=>({id:'provider-dummy'})};}});
 assert.equal((await deliver()).cancelled,1);assert.equal(calls,0);
 queueMail(db,req,{...input,entityId:'b'.repeat(64)});
 db.prepare('INSERT INTO account_tokens (token_hash,account_id,purpose,expires) VALUES (?,?,?,?)').run('b'.repeat(64),user,'RESET',now+1000000);
 assert.equal((await deliver()).sent,0);assert.equal(calls,1);
 assert.equal(db.prepare("SELECT status FROM mail_outbox WHERE entity_id=?").get('b'.repeat(64)).status,'CANCELLED');
});

test('mail delivery rechecks the current clock rather than sending later batch items after expiry',async t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());const start=Date.now();let clock=start+10,calls=0;
 const req={headers:{host:'localhost:4173'},weddoRuntime:{mailMode:'resend'}};
 for(const id of ['one','two'])queueMail(db,req,{entityId:id,purpose:'NOTICE',recipient:'dummy@example.test',subject:id,text:'Fixture',expires:start+1000});
 await deliverMail(db,{apiKey:'dummy',from:'from@example.test',now:()=>clock,fetcher:async()=>{calls++;clock=start+2000;return {ok:true,json:async()=>({id:'dummy'})};}});
 assert.equal(calls,1);
});
