import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { resolve, relative, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/database.mjs';
import { handleApi, ApiError, json } from '../server/api.mjs';
import { loadRuntime } from '../server/runtime.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const runtime=loadRuntime(process.env,root);
const {port,host}=runtime;
const db = openDatabase(runtime.dbPath);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8' };
const server = http.createServer({requestTimeout:30000,headersTimeout:10000,keepAliveTimeout:5000,maxHeaderSize:16384},async (req, res) => {
  req.weddoRuntime=runtime;
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(runtime.production)res.setHeader('Strict-Transport-Security','max-age=31536000');
  try {
    if (typeof req.headers.host!=='string' || !runtime.allowedHosts.includes(req.headers.host.toLowerCase())) throw new ApiError(403,'HOST_REJECTED','Host is not allowed.');
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) { await handleApi(db,req,res,url); return; }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return; }
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
    const rel = relative(root, file);
    const allowed = rel === 'index.html' || ['src', 'public'].some(dir => rel.startsWith(`${dir}${sep}`));
    const details=allowed?await stat(file):null;
    if (!details?.isFile()) { res.writeHead(404); res.end(req.method==='HEAD'?undefined:'Not found'); return; }
    res.writeHead(200, { 'Content-Type': extname(file)==='.glb'?'model/gltf-binary':types[extname(file)] || 'application/octet-stream', 'Content-Length':details.size,'Cache-Control': 'no-store' });
    if(req.method==='HEAD')res.end();else await pipeline(createReadStream(file),res);
  } catch (error) {
    if(res.headersSent){res.destroy();return;}
    if(!(error instanceof ApiError) && req.url.startsWith('/api/'))console.error('API failure',{method:req.method,path:req.url.split('?')[0],code:error.code || 'INTERNAL_ERROR'});
    if (req.url.startsWith('/api/') || error instanceof ApiError) json(res,error instanceof ApiError ? error.status : 500,{error:{code:error instanceof ApiError ? error.code : 'SERVER_ERROR',message:error instanceof ApiError ? error.message : 'The server could not complete this request.'}});
    else { res.writeHead(404); res.end(req.method==='HEAD'?undefined:'Not found'); }
  }
});
server.setTimeout(30000,socket=>socket.destroy());
server.maxRequestsPerSocket=1000;
server.on('error', error => { console.error(error.message); process.exitCode = 1; });
server.listen(port, host, () => console.log(runtime.production?'Weddo production service is listening behind the configured HTTPS proxy.':`Weddo is running at http://${host==='::1'?'[::1]':host}:${port}`));
let stopping=false;
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>{
  if(stopping)return;stopping=true;
  const timer=setTimeout(()=>{server.closeAllConnections();db.close();process.exit(1);},10000);timer.unref();
  server.close(()=>{clearTimeout(timer);db.close();process.exit(0);});
});
