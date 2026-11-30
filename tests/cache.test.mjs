import './setup.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../dist/lib/prisma.js';
import { bookListCache } from '../dist/lib/cache.js';
import { bookListCacheKey } from '../dist/lib/book-cache-key.js';
import { getBooks } from '../dist/services/book.service.js';

test('cache-aside avoids database on hits, separates queries, clones values and falls back on cache failure', async () => {
 const original=prisma.book.findMany; let calls=0;
 prisma.book.findMany=async()=>{calls++;return [];};
 try {
 bookListCache.flushAll();
 assert.equal(bookListCacheKey('b=2&a=1'),bookListCacheKey('a=1&b=2'));
 assert.notEqual(bookListCacheKey('a=1'),bookListCacheKey('a=2'));
 assert.notEqual(bookListCacheKey('a=1&a=2'),bookListCacheKey('a=2&a=1'));
 assert.deepEqual(await getBooks('a=1'),[]);assert.equal(calls,1);
 const hit=await getBooks('a=1');hit.push({title:'changed'});
 assert.deepEqual(await getBooks('a=1'),[]);assert.equal(calls,1);
 await getBooks('a=2');assert.equal(calls,2);
 const set=bookListCache.set;bookListCache.set=()=>{throw Error('full');};
 try {assert.deepEqual(await getBooks('a=3'),[]);} finally {bookListCache.set=set;}
 assert.equal(calls,3);
 prisma.book.findMany=async()=>{throw Error('database unavailable');};
 await assert.rejects(getBooks('failure'),/database unavailable/);
 assert.equal(bookListCache.has(bookListCacheKey('failure')),false);
 } finally {prisma.book.findMany=original;bookListCache.flushAll();bookListCache.close();await prisma.$disconnect();}
});
