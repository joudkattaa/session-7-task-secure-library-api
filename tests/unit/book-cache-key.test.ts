import { describe, expect, it } from 'vitest';
import { bookListCacheKey } from '../../src/lib/book-cache-key.js';
describe('book list cache keys', () => {
  it('normalizes parameter-name order', () => {
    expect(bookListCacheKey('genre=Fantasy&available=true')).toBe(bookListCacheKey('available=true&genre=Fantasy'));
  });
  it('normalizes equivalent URL encoding and empty query forms', () => {
    expect(bookListCacheKey('title=The+Hobbit')).toBe(bookListCacheKey('title=The%20Hobbit'));
    expect(bookListCacheKey()).toBe(bookListCacheKey('?'));
  });
  it.each([['a=1','a=2'],['a=1','b=1'],['a=1&a=2','a=2&a=1'],['a=1','a=1&a=1'],['','a=']])('separates %s from %s', (left,right) => {
    expect(bookListCacheKey(left)).not.toBe(bookListCacheKey(right));
  });
  it('handles Unicode and reserved delimiters without exposing raw query values', () => {
    const key=bookListCacheKey('title='+encodeURIComponent('?stanbul & books=??'));
    expect(key).toMatch(/^books:list:[a-f0-9]{64}$/);
    expect(key).not.toContain('??');
  });
});
