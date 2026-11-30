import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import request from 'supertest';
import { app } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { bookListCache } from '../../src/lib/cache.js';
import { bookListCacheKey } from '../../src/lib/book-cache-key.js';
import { generateAccessToken } from '../../src/lib/jwt.js';
import { randomUUID } from 'node:crypto';
let token:string;
beforeAll(async()=>{const user=await prisma.user.create({data:{name:'Cache fixture',email:`${randomUUID()}@example.test`,passwordHash:'fixture-only',role:'ADMIN'}});token=generateAccessToken(user.id,'ADMIN');});
afterAll(async()=>{bookListCache.close();await prisma.$disconnect();});
const list=(query:string)=>request(app).get('/api/books?'+query).auth(token,{type:'bearer'}).expect(200);
it('misses query variants, shares canonical hits and excludes rejected callers before reads',async()=>{
 bookListCache.flushAll();const spy=vi.spyOn(prisma.book,'findMany');
 try {
 await list('a=1&b=2');expect(spy).toHaveBeenCalledTimes(1);
 await list('b=2&a=1');expect(spy).toHaveBeenCalledTimes(1);
 await list('a=2');expect(spy).toHaveBeenCalledTimes(2);
 await request(app).get('/api/books?a=2').expect(401);expect(spy).toHaveBeenCalledTimes(2);
 expect(bookListCache.has(bookListCacheKey('a=1&b=2'))).toBe(true);expect(bookListCache.has(bookListCacheKey('a=2'))).toBe(true);
 }finally{spy.mockRestore();}
});
it('expires at configured TTL and reloads an external PostgreSQL change',async()=>{
 bookListCache.flushAll();await list('ttl=1');const key=bookListCacheKey('ttl=1');const expiry=bookListCache.getTtl(key)!;
 const external=await prisma.book.create({data:{title:'External change',author:'Test',genre:'Test',available:true}});
 expect((await list('ttl=1')).body.data.some((b:{id:string})=>b.id===external.id)).toBe(false);
 // Advance only Date.now, leaving sockets/timers operational. No 60-second sleep.
 const clock=vi.spyOn(Date,'now').mockReturnValue(expiry+1);
 try{expect((await list('ttl=1')).body.data).toContainEqual(external);}finally{clock.mockRestore();}
});
it('all mutation types clear every warmed query and subsequent reads match PostgreSQL',async()=>{
 const data={title:'Fresh cache',author:'Test',genre:'Test',available:true};
 for(const query of ['mutation=1','mutation=2'])await list(query);
 const created=await request(app).post('/api/books').auth(token,{type:'bearer'}).send(data).expect(201);const id=created.body.data.id;
 expect(bookListCache.keys()).toEqual([]);
 for(const query of ['mutation=1','mutation=2'])expect((await list(query)).body.data).toContainEqual(await prisma.book.findUnique({where:{id}}));
 await request(app).patch(`/api/books/${id}`).auth(token,{type:'bearer'}).send({title:'Changed'}).expect(200);expect(bookListCache.keys()).toEqual([]);
 for(const query of ['mutation=1','mutation=2'])expect((await list(query)).body.data).toContainEqual(await prisma.book.findUnique({where:{id}}));
 await request(app).delete(`/api/books/${id}`).auth(token,{type:'bearer'}).expect(204);expect(bookListCache.keys()).toEqual([]);
 for(const query of ['mutation=1','mutation=2'])expect((await list(query)).body.data.some((b:{id:string})=>b.id===id)).toBe(false);
 expect(await prisma.book.findUnique({where:{id}})).toBeNull();
});
