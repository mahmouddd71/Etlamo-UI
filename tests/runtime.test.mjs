import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRuntime, isAllowedOrigin, sessionCookie, mailPreviewAllowed, clientAddress } from '../server/runtime.mjs';

const production={NODE_ENV:'production',WEDDO_ALLOW_PRODUCTION:'true',WEDDO_HOST:'0.0.0.0',WEDDO_DB_PATH:'/data/weddo.sqlite',WEDDO_PUBLIC_ORIGINS:'https://weddo.example',WEDDO_MAIL_MODE:'disabled',WEDDO_TRUST_PROXY:'false'};

test('preview stays loopback-only, with exact same-origin mutations',()=>{
  const runtime=loadRuntime({},'/app');
  assert.equal(runtime.host,'127.0.0.1');assert.equal(runtime.port,4173);assert.equal(runtime.dbPath,'/app/.data/weddo.sqlite');
  const req={headers:{host:'localhost:4173',origin:'http://localhost:4173'},weddoRuntime:runtime};
  assert.equal(isAllowedOrigin(req),true);assert.equal(mailPreviewAllowed(req),true);
  assert.doesNotMatch(sessionCookie(req,'a'.repeat(64)),/Secure/);
  assert.equal(isAllowedOrigin({...req,headers:{...req.headers,origin:'https://attacker.example'}}),false);
  assert.throws(()=>loadRuntime({WEDDO_HOST:'0.0.0.0'},'/app'),/loopback/);
});

test('production configuration fails closed without explicit safe settings',()=>{
  assert.equal(loadRuntime(production,'/app').mode,'production');
  for(const patch of [
    {WEDDO_ALLOW_PRODUCTION:undefined},{WEDDO_HOST:undefined},{WEDDO_DB_PATH:undefined},
    {WEDDO_DB_PATH:'relative.sqlite'},{WEDDO_DB_PATH:'/app/.data/weddo.sqlite'},
    {WEDDO_PUBLIC_ORIGINS:''},{WEDDO_PUBLIC_ORIGINS:'http://weddo.example'},
    {WEDDO_PUBLIC_ORIGINS:'https://weddo.example/path'},{WEDDO_PUBLIC_ORIGINS:'https://weddo.example/'},
    {WEDDO_PUBLIC_ORIGINS:'https://*.example'},{WEDDO_PUBLIC_ORIGINS:'https://user:secret@weddo.example'},
    {WEDDO_MAIL_MODE:'preview'},{WEDDO_TRUST_PROXY:'true'},{PORT:'0'},{PORT:'65536'},{PORT:'1e3'},
    {NODE_ENV:'prod'}
  ])assert.throws(()=>loadRuntime({...production,...patch},'/app'));
});

test('production origin and cookie decisions ignore spoofed forwarding headers',()=>{
  const runtime=loadRuntime(production,'/app');
  const req={headers:{host:'weddo.example',origin:'https://weddo.example','x-forwarded-proto':'http','x-forwarded-host':'attacker.example'},weddoRuntime:runtime};
  assert.equal(isAllowedOrigin(req),true);assert.equal(mailPreviewAllowed(req),false);
  assert.match(sessionCookie(req,'b'.repeat(64)),/HttpOnly; SameSite=Strict; Path=\/; Max-Age=2592000; Secure$/);
  assert.equal(isAllowedOrigin({...req,headers:{...req.headers,origin:'http://weddo.example','x-forwarded-proto':'https'}}),false);
  assert.equal(isAllowedOrigin({...req,headers:{...req.headers,origin:undefined}}),false);
  assert.throws(()=>sessionCookie(req,'invalid\r\ncookie'));
  assert.deepEqual(runtime.allowedHosts,['weddo.example']);
});

test('real email configuration requires a sender and credentials without exposing them in runtime',()=>{
  assert.throws(()=>loadRuntime({...production,WEDDO_MAIL_MODE:'resend'},'/app'),/Resend requires/);
  assert.throws(()=>loadRuntime({...production,WEDDO_MAIL_MODE:'resend',RESEND_API_KEY:'test-key',WEDDO_MAIL_FROM:'invalid\r\nheader'},'/app'));
  const runtime=loadRuntime({...production,WEDDO_MAIL_MODE:'resend',RESEND_API_KEY:'dummy-api-key',WEDDO_MAIL_FROM:'hello@weddo.example'},'/app');
  assert.equal(runtime.mailMode,'resend');assert.equal(runtime.mailPreview,false);assert.equal(runtime.RESEND_API_KEY,undefined);
});

test('client rate limits trust only exact configured proxy peers and a single valid real IP',()=>{
  const runtime=loadRuntime({...production,WEDDO_TRUSTED_PROXIES:'127.0.0.1,::1'},'/app');
  const req={weddoRuntime:runtime,socket:{remoteAddress:'::ffff:127.0.0.1'},headers:{'x-real-ip':'203.0.113.7','x-forwarded-for':'198.51.100.4'}};
  assert.equal(clientAddress(req),'203.0.113.7');
  assert.equal(clientAddress({...req,socket:{remoteAddress:'192.0.2.5'}}),'192.0.2.5');
  assert.equal(clientAddress({...req,headers:{'x-real-ip':'203.0.113.7,192.0.2.5'}}),'127.0.0.1');
  assert.equal(clientAddress({...req,weddoRuntime:loadRuntime(production,'/app')}),'127.0.0.1');
  for(const value of ['*','127.0.0.0/8','hostname',''])if(value)assert.throws(()=>loadRuntime({...production,WEDDO_TRUSTED_PROXIES:value},'/app'));
});
