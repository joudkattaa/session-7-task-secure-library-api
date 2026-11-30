import '../tests/setup.mjs';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const newman = createRequire(import.meta.url)(process.env.NEWMAN_PATH || 'newman');
process.env.COOKIE_SECURE='true';
process.env.CACHE_TTL_SECONDS='2';
process.env.CORS_ORIGINS='http://localhost:5173';
const {app}=await import('../dist/app.js');
const {bookListCache}=await import('../dist/lib/cache.js');
const {prisma}=await import('../dist/lib/prisma.js');
const {generateAccessToken}=await import('../dist/lib/jwt.js');
const {default:argon2}=await import('argon2');
const password=randomBytes(24).toString('hex'); const email=`postman-${randomUUID()}@example.test`;let user,admin,server;
try {
 user=await prisma.user.create({data:{name:'Postman fixture',email,passwordHash:await argon2.hash(password)}});
 admin=await prisma.user.create({data:{name:'Postman admin',email:`admin-${email}`,passwordHash:await argon2.hash(password),role:'ADMIN'}});
 server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const collection=JSON.parse(fs.readFileSync('postman/secure-library-api.postman_collection.json'));
 let observationErrors=[];let before;
 const summary=await new Promise((resolve,reject)=>newman.run({collection,folder:'Session 8 caching',delayRequest:20,envVar:Object.entries({baseUrl:`http://127.0.0.1:${server.address().port}`,email,password,userToken:generateAccessToken(user.id,'USER'),adminToken:generateAccessToken(admin.id,'ADMIN')}).map(([key,value])=>({key,value})),reporters:'cli'},(error,result)=>error?reject(error):resolve(result)).on('beforeRequest',(_error,args)=>{ before={...bookListCache.getStats()}; }).on('request',(_error,args)=>{const name=args.item.name;const after=bookListCache.getStats();if(name.startsWith('HIT') && after.hits!==before.hits+1)observationErrors.push(name+' did not hit');if(name.startsWith('MISS') && after.misses!==before.misses+1)observationErrors.push(name+' did not miss');if(name.endsWith('invalidates') && bookListCache.keys().length!==0)observationErrors.push(name+' left cached keys');}));
 console.log('Cache observations:',observationErrors.length ? observationErrors : 'all hit/miss/invalidation counters passed');
 if(summary.run.failures.length || observationErrors.length) process.exitCode=1;
 const id=summary.collection.variables.get('cacheBookId');if(id)await prisma.book.deleteMany({where:{id}});
} finally {
 if(user||admin)await prisma.user.deleteMany({where:{id:{in:[user?.id,admin?.id].filter(Boolean)}}});await prisma.$disconnect();if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}
}


