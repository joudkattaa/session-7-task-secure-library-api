import { afterAll, beforeAll, expect, it } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { randomUUID, createHash } from 'node:crypto';
process.env.COOKIE_SECURE='true';
const {app}=await import('../../src/app.js');
const {prisma}=await import('../../src/lib/prisma.js');
const {bookListCache}=await import('../../src/lib/cache.js');
const {generateAccessToken,generateRefreshToken}=await import('../../src/lib/jwt.js');
let first: string, second: string, admin: string;
let refresh: string;
const password='Security-test-password-123';
beforeAll(async()=>{
 const hash=(await import('argon2')).default;
 for(const role of ['USER','USER','ADMIN'] as const){const user=await prisma.user.create({data:{name:'Security fixture',email:`${randomUUID()}@example.test`,passwordHash:await hash.hash(password),role}});if(!first)first=user.id;else if(!second)second=user.id;else admin=user.id;}
 refresh=generateRefreshToken(first);
 await prisma.refreshToken.create({data:{userId:first,tokenHash:createHash('sha256').update(refresh).digest('hex'),expiresAt:new Date(Date.now()+60000)}});
});
afterAll(async()=>{bookListCache.close();await prisma.$disconnect();});
it('warm catalogue rejects missing, invalid and expired JWTs before cache access',async()=>{
 await request(app).get('/api/books').auth(generateAccessToken(first,'USER'),{type:'bearer'}).expect(200);
 const hits=bookListCache.getStats().hits;
 for(const token of [undefined,'invalid',jwt.sign({sub:first,role:'USER',type:'access',exp:1},process.env.JWT_ACCESS_SECRET!)]){
 const call=request(app).get('/api/books');if(token)call.auth(token,{type:'bearer'});await call.expect(401);
 }
 expect(bookListCache.getStats().hits).toBe(hits);
});
it('USER mutations are denied while ADMIN can mutate the shared catalogue',async()=>{
 const userToken=generateAccessToken(second,'USER');const adminToken=generateAccessToken(admin,'ADMIN');
 const data={title:'Permissions',author:'Test',genre:'Test',available:true};
 const created=await request(app).post('/api/books').auth(adminToken,{type:'bearer'}).send(data).expect(201);const id=created.body.data.id;
 for(const method of ['post','patch','delete'] as const)await request(app)[method](method==='post'?'/api/books':`/api/books/${id}`).auth(userToken,{type:'bearer'}).send(data).expect(403);
 await request(app).patch(`/api/books/${id}`).auth(adminToken,{type:'bearer'}).send({available:false}).expect(200);
 await request(app).delete(`/api/books/${id}`).auth(adminToken,{type:'bearer'}).expect(204);
});
it('refresh subject cannot consume another owner record; successful rotation stays with its owner',async()=>{
 const hash=createHash('sha256').update(refresh).digest('hex');
 await prisma.refreshToken.update({where:{tokenHash:hash},data:{userId:second}});
 await request(app).post('/api/auth/refresh').send({refreshToken:refresh}).expect(401);
 expect(await prisma.refreshToken.findUnique({where:{tokenHash:hash}})).toMatchObject({userId:second});
 await prisma.refreshToken.update({where:{tokenHash:hash},data:{userId:first}});
 const response=await request(app).post('/api/auth/refresh').send({refreshToken:refresh}).expect(200);
 expect(jwt.decode(response.body.data.accessToken)).toMatchObject({sub:first});
 expect(await prisma.refreshToken.findUnique({where:{tokenHash:createHash('sha256').update(response.body.data.refreshToken).digest('hex')}})).toMatchObject({userId:first});
 await request(app).post('/api/auth/refresh').send({refreshToken:refresh}).expect(401);
});
it('credentialed CORS and Helmet are applied to allowed and rejected requests',async()=>{
 const response=await request(app).get('/health').set('Origin','http://localhost:5173').expect(200);
 expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');expect(response.headers['access-control-allow-credentials']).toBe('true');
 expect(response.headers['x-content-type-options']).toBe('nosniff');expect(response.headers['content-security-policy']).toBeTruthy();expect(response.headers['x-powered-by']).toBeUndefined();
 const denied=await request(app).get('/api/books').set('Origin','https://evil.test').expect(403);expect(denied.headers['access-control-allow-origin']).toBeUndefined();
 await request(app).options('/api/books').set('Origin','http://localhost:5173').set('Access-Control-Request-Method','POST').expect(204);
});
it('Secure HttpOnly Strict cookies require CSRF for refresh and logout; private records stay outside shared cache',async()=>{
 const account=await prisma.user.findUniqueOrThrow({where:{id:second}});
 const login=await request(app).post('/api/auth/login').send({email:account.email,password}).expect(200);
 const cookies=login.headers['set-cookie'] as unknown as string[];
 expect(cookies.join(';')).toMatch(/HttpOnly/);expect(cookies.join(';')).toMatch(/Secure/);expect(cookies.join(';')).toMatch(/SameSite=Strict/);
 expect(login.headers['cache-control']).toBe('no-store');
 const csrf=await request(app).get('/api/auth/csrf').expect(200);const value=csrf.body.data.csrfToken;
 const cookie=`refreshToken=${login.body.data.refreshToken}; csrfToken=${value}`;
 await request(app).post('/api/auth/refresh').set('Cookie',cookie).expect(403);
 await request(app).post('/api/auth/refresh').set('Cookie',cookie).set('X-CSRF-Token','wrong').expect(403);
 const rotated=await request(app).post('/api/auth/refresh').set('Cookie',cookie).set('X-CSRF-Token',value).expect(200);
 await request(app).post('/api/auth/logout').set('Cookie',`refreshToken=${rotated.body.data.refreshToken}; csrfToken=${value}`).set('X-CSRF-Token',value).expect(204);
 const response=await request(app).get('/api/books').auth(generateAccessToken(first,'USER'),{type:'bearer'}).expect(200);
 for(const book of response.body.data)expect(Object.keys(book).sort()).toEqual(['author','available','genre','id','title']);
 for(const key of bookListCache.keys()) {const serialized=JSON.stringify(bookListCache.get(key));for(const secret of [password,account.email,login.body.data.accessToken,login.body.data.refreshToken,account.passwordHash])expect(serialized).not.toContain(secret);}
});
it('enforces exact login and general API limits without raising production thresholds',async()=>{
 // This separate app gets fresh general counters; login limiter has one prior login in this file.
 for(let i=0;i<4;i++)await request(app).post('/api/auth/login').send({}).expect(400);
 const login=await request(app).post('/api/auth/login').send({}).expect(429);expect(login.headers['retry-after']).toBeTruthy();
 const {configureSecurity}=await import('../../src/middleware/security.js');const express=(await import('express')).default;
 const isolated=express();configureSecurity(isolated);isolated.get('/api/probe',(_req,res)=>res.sendStatus(204));
 for(let i=0;i<100;i++)await request(isolated).get('/api/probe').expect(204);
 const limited=await request(isolated).get('/api/probe').expect(429);expect(limited.body).toEqual({error:{message:'Too many requests'}});expect(limited.headers['retry-after']).toBeTruthy();
});
