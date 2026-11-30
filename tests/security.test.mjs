import './setup.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { configureSecurity, loginLimiter } from '../dist/middleware/security.js';
import { errorHandler } from '../dist/middleware/error-handler.js';
test('headers, CORS, CSRF and both rate limits', async () => {
 const app = express(); configureSecurity(app); app.post('/api/auth/login', loginLimiter, (_q,s)=>s.sendStatus(204)); app.post('/api/write', (_q,s)=>s.sendStatus(204)); app.get('/api/check', (_q,s)=>s.sendStatus(204)); app.use(errorHandler);
 const server = app.listen(0,'127.0.0.1'); await new Promise(r=>server.once('listening',r)); const url=`http://127.0.0.1:${server.address().port}`;
 try {
 let r=await fetch(url+'/api/check'); assert.equal(r.headers.get('x-content-type-options'),'nosniff');
 r=await fetch(url+'/api/check',{headers:{Origin:'https://untrusted.test'}}); assert.equal(r.status,403);
 r=await fetch(url+'/api/check',{headers:{Origin:'http://localhost:5173'}}); assert.equal(r.headers.get('access-control-allow-origin'),'http://localhost:5173');
 r=await fetch(url+'/api/auth/csrf'); const token=(await r.json()).data.csrfToken; assert.match(r.headers.get('set-cookie'),/HttpOnly/i); assert.match(r.headers.get('set-cookie'),/SameSite=Strict/i);
 const cookie=`refreshToken=test; csrfToken=${token}`;
 assert.equal((await fetch(url+'/api/write',{method:'POST',headers:{Cookie:cookie}})).status,403);
 assert.equal((await fetch(url+'/api/write',{method:'POST',headers:{Cookie:cookie,'X-CSRF-Token':token}})).status,204);
 for(let i=0;i<5;i++) assert.equal((await fetch(url+'/api/auth/login',{method:'POST'})).status,204);
 assert.equal((await fetch(url+'/api/auth/login',{method:'POST'})).status,429);
 let limited=false; for(let i=0;i<100;i++) { r=await fetch(url+'/api/check'); if(r.status===429) {limited=true;break;} } assert.ok(limited);
 } finally {server.closeAllConnections(); await new Promise(r=>server.close(r));}
});
