import { isIP } from 'node:net';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const localRuntime = Object.freeze({ production:false, mode:'local-preview', mailMode:'preview', mailPreview:true, publicOrigins:Object.freeze([]) });

export function loadRuntime(env=process.env, sourceRoot=root) {
  const production=env.NODE_ENV==='production';
  if(env.NODE_ENV && !['development','test','production'].includes(env.NODE_ENV))throw new Error('NODE_ENV must be development, test, or production.');
  const portText=env.PORT || '4173';
  if(!/^\d{1,5}$/.test(portText) || Number(portText)<1 || Number(portText)>65535)throw new Error('PORT must be an integer from 1 to 65535.');
  const port=Number(portText),host=env.WEDDO_HOST || '127.0.0.1';
  if(!isIP(host) && host!=='localhost')throw new Error('WEDDO_HOST must be an IP address or localhost.');
  if(env.WEDDO_TRUST_PROXY && env.WEDDO_TRUST_PROXY!=='false')throw new Error('Forwarded headers are not trusted. WEDDO_TRUST_PROXY must be false.');
  const trustedProxies=env.WEDDO_TRUSTED_PROXIES?env.WEDDO_TRUSTED_PROXIES.split(',').map(value=>value.trim()):[];
  if(trustedProxies.some(value=>!isIP(value)))throw new Error('WEDDO_TRUSTED_PROXIES must contain only exact proxy IP addresses.');
  if(!production&&trustedProxies.length)throw new Error('Trusted proxies are only supported in production.');
  let publicOrigins=[],dbPath=env.WEDDO_DB_PATH || resolve(sourceRoot,'.data/weddo.sqlite');
  const mailMode=env.WEDDO_MAIL_MODE || (production?'disabled':'preview');
  if(!['preview','disabled','resend'].includes(mailMode))throw new Error('WEDDO_MAIL_MODE must be preview, disabled, or resend.');
  if(mailMode==='resend' && (typeof env.RESEND_API_KEY!=='string' || !env.RESEND_API_KEY.trim() || /\s/.test(env.RESEND_API_KEY) || typeof env.WEDDO_MAIL_FROM!=='string' || env.WEDDO_MAIL_FROM.length>254 || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(env.WEDDO_MAIL_FROM)))throw new Error('Resend requires RESEND_API_KEY and a valid bare sender email in WEDDO_MAIL_FROM.');
  if(production) {
    if(env.WEDDO_ALLOW_PRODUCTION!=='true')throw new Error('Production requires WEDDO_ALLOW_PRODUCTION=true and the deployment prerequisites in DEPLOYMENT.md.');
    if(!env.WEDDO_HOST)throw new Error('Production requires an explicit WEDDO_HOST.');
    if(mailMode==='preview')throw new Error('Local email previews must be disabled in production.');
    if(!env.WEDDO_DB_PATH || !isAbsolute(env.WEDDO_DB_PATH))throw new Error('Production requires an absolute WEDDO_DB_PATH on persistent storage outside the application directory.');
    dbPath=resolve(env.WEDDO_DB_PATH);
    const rel=relative(resolve(sourceRoot),dbPath);
    if(!rel || (rel!=='..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)))throw new Error('Production database storage must be outside the application directory.');
    const entries=(env.WEDDO_PUBLIC_ORIGINS || '').split(',').map(value=>value.trim());
    if(!entries.length || entries.some(value=>!value))throw new Error('Production requires WEDDO_PUBLIC_ORIGINS as exact HTTPS origins.');
    publicOrigins=[...new Set(entries.map(value=>{
      let url;
      try {url=new URL(value);} catch {throw new Error('WEDDO_PUBLIC_ORIGINS contains an invalid HTTPS origin.');}
      if(url.protocol!=='https:' || url.username || url.password || url.pathname!=='/' || url.search || url.hash || url.hostname.includes('*') || url.origin!==value)throw new Error('WEDDO_PUBLIC_ORIGINS accepts exact HTTPS origins without paths, credentials, trailing slashes, or wildcards.');
      return url.origin;
    }))];
  } else {
    if(!['127.0.0.1','::1','localhost'].includes(host))throw new Error('Local preview must listen on a loopback address. Enable the explicit production configuration for external access.');
    if(env.WEDDO_PUBLIC_ORIGINS)throw new Error('WEDDO_PUBLIC_ORIGINS is only supported in production.');
    publicOrigins=[`http://127.0.0.1:${port}`,`http://localhost:${port}`,`http://[::1]:${port}`];
  }
  return Object.freeze({production,mode:production?'production':'local-preview',host,port,dbPath,mailMode,publicOrigins:Object.freeze(publicOrigins),allowedHosts:Object.freeze([...new Set(publicOrigins.map(origin=>new URL(origin).host))]),mailPreview:mailMode==='preview',trustedProxies:Object.freeze(trustedProxies)});
}

export function runtimeFor(req) {return req.weddoRuntime || localRuntime;}
export function isAllowedOrigin(req) {
  const runtime=runtimeFor(req),origin=req.headers.origin;
  return typeof origin==='string' && (runtime.production?runtime.publicOrigins.includes(origin):origin===`http://${req.headers.host}`);
}
export function sessionCookie(req,token,maxAge=2592000) {
  if(!/^[a-f0-9]{64}$/.test(token) || !Number.isSafeInteger(maxAge) || maxAge<0)throw new Error('Invalid session cookie.');
  return `weddo_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${runtimeFor(req).production?'; Secure':''}`;
}
export function mailPreviewAllowed(req) {return runtimeFor(req).mailPreview===true && !runtimeFor(req).production;}

// Only an explicitly configured socket peer may supply one overwritten X-Real-IP.
export function clientAddress(req){
  const normalize=value=>value?.startsWith('::ffff:')&&isIP(value.slice(7))===4?value.slice(7):value;
  const peer=normalize(req.socket?.remoteAddress||'local'),forwarded=req.headers?.['x-real-ip'];
  const trusted=runtimeFor(req).trustedProxies||[];
  return trusted.some(ip=>normalize(ip)===peer)&&typeof forwarded==='string'&&isIP(forwarded)?normalize(forwarded):peer;
}
