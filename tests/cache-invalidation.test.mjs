import './setup.mjs';
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../dist/lib/prisma.js';
import { bookListCache } from '../dist/lib/cache.js';
import { bookListCacheKey } from '../dist/lib/book-cache-key.js';
import { getBooks, createBook, updateBook, deleteBook } from '../dist/services/book.service.js';

afterEach(()=>bookListCache.flushAll());

test('configured TTL expires and the next read reloads PostgreSQL', async (t)=>{
 const original=prisma.book.findMany;let calls=0;
 prisma.book.findMany=async()=>{calls++;return [];};
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 try {
  await getBooks('ttl=1');assert.equal(calls,1);
  const expiry=bookListCache.getTtl(bookListCacheKey('ttl=1'));
  t.mock.timers.setTime(expiry-1);await getBooks('ttl=1');assert.equal(calls,1);
  t.mock.timers.setTime(expiry+1);await getBooks('ttl=1');assert.equal(calls,2);
 } finally {prisma.book.findMany=original;t.mock.timers.reset();}
});

for(const mutation of ['create','update','delete']) test(`${mutation} invalidates every query key and reloads fresh data; failed writes preserve cache`, async()=>{
 const originals={findMany:prisma.book.findMany,findUnique:prisma.book.findUnique,create:prisma.book.create,update:prisma.book.update,delete:prisma.book.delete};
 let rows=[{id:'fixture',title:'Before',author:'Test',genre:'Test',available:true}];let reads=0;
 prisma.book.findMany=async()=>{reads++;return structuredClone(rows);};
 prisma.book.findUnique=async()=>rows[0];
 const operation=mutation==='create'?createBook:mutation==='update'?(data)=>updateBook('fixture',data):()=>deleteBook('fixture');
 try {
  await getBooks('a=1');await getBooks('a=2');assert.equal(reads,2);
  prisma.book[mutation]=async()=>{throw Error('write failed');};
  await assert.rejects(operation({title:'After'}),/write failed/);assert.equal(bookListCache.keys().length,2);
  prisma.book[mutation]=async()=>{rows=mutation==='delete'?[]:[{...rows[0],title:'After'}];return rows[0];};
  await operation({title:'After'});assert.equal(bookListCache.keys().length,0);
  assert.deepEqual(await getBooks('a=1'),rows);assert.deepEqual(await getBooks('a=2'),rows);assert.equal(reads,4);
 } finally {Object.assign(prisma.book,originals);}
});

test('an in-flight read cannot repopulate stale data after a successful mutation',async()=>{
 const originals={findMany:prisma.book.findMany,create:prisma.book.create};let resolve;
 prisma.book.findMany=()=>new Promise(r=>{resolve=r;});prisma.book.create=async()=>({id:'new'});
 try {
  const pending=getBooks('race=1');await createBook({title:'New',author:'Test',genre:'Test',available:true});resolve([]);await pending;
  assert.equal(bookListCache.has(bookListCacheKey('race=1')),false);
 } finally {Object.assign(prisma.book,originals);}
});
