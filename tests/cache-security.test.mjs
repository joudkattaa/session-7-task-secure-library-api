import './setup.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
process.env.JWT_ACCESS_SECRET=randomBytes(48).toString('hex');
process.env.JWT_REFRESH_SECRET=randomBytes(48).toString('hex');
const { app }=await import('../dist/app.js');
const { prisma }=await import('../dist/lib/prisma.js');
const { bookListCache }=await import('../dist/lib/cache.js');
const { bookListCacheKey }=await import('../dist/lib/book-cache-key.js');

test('warm shared cache cannot bypass JWT/roles or retain private fields',async()=>{
 const original=prisma.book.findMany;let reads=0;
 const safe={id:'book',title:'Shared',author:'Author',genre:'Test',available:true};
 prisma.book.findMany=async(args)=>{reads++;assert.deepEqual(Object.keys(args.select).sort(),Object.keys(safe).sort());return [{...safe,password:'secret',passwordHash:'hash',accessToken:'token',refreshToken:'refresh',email:'private@example.test',user:{id:'private'}}];};
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base=`http://127.0.0.1:${server.address().port}`;
 const token=(sub,role,extra={})=>jwt.sign({sub,role,type:'access',...extra},process.env.JWT_ACCESS_SECRET);
 const request=(path,auth,method='GET')=>fetch(base+path,{method,headers:auth?{Authorization:`Bearer ${auth}`}:{}});
 try {
  bookListCache.flushAll();
  for(const [id,role] of [['first','USER'],['second','USER'],['admin','ADMIN']]) {
   const response=await request('/api/books',token(id,role));assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.deepEqual(await response.json(),{data:[safe]});
  }
  assert.equal(reads,1);assert.deepEqual(bookListCache.get(bookListCacheKey()),[safe]);
  const hits=bookListCache.getStats().hits;
  for(const auth of [null,'invalid',token('u','USER',{exp:1}),token('u','OWNER'),token('u','ADMIN',{type:'refresh'})]) assert.equal((await request('/api/books',auth)).status,401);
  for(const [method,path] of [['POST','/api/books'],['PATCH','/api/books/book'],['DELETE','/api/books/book']]) assert.equal((await request(path,token('u','USER'),method)).status,403);
  assert.equal(bookListCache.getStats().hits,hits);assert.equal(reads,1);
  const keys=bookListCache.keys();const response=await request('/api/auth/login',null,'POST');assert.equal(response.headers.get('cache-control'),'no-store');assert.deepEqual(bookListCache.keys(),keys);
 } finally {prisma.book.findMany=original;bookListCache.flushAll();bookListCache.close();server.closeAllConnections();await new Promise(r=>server.close(r));await prisma.$disconnect();}
});
