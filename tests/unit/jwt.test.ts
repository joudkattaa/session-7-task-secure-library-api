import { describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { generateAccessToken, generateRefreshToken, verifyAccessToken, verifyRefreshToken } from '../../src/lib/jwt.js';
describe('JWT utility functions',()=>{
 it.each(['USER','ADMIN'] as const)('round-trips access claims for %s with 15-minute lifetime',role=>{
  const claims=verifyAccessToken(generateAccessToken('user-id',role)) as jwt.JwtPayload;
  expect(claims).toMatchObject({sub:'user-id',role,type:'access'});expect(claims.exp! - claims.iat!).toBe(900);
 });
 it('creates unique refresh tokens with seven-day lifetimes',()=>{
  const first=generateRefreshToken('user-id');const second=generateRefreshToken('user-id');
  expect(first).not.toBe(second);const claims=verifyRefreshToken(first) as jwt.JwtPayload;
  expect(claims).toMatchObject({sub:'user-id',type:'refresh'});expect(claims.jti).toBeTruthy();expect(claims.exp! - claims.iat!).toBe(604800);
 });
 it('rejects cross-secret token use',()=>{
  expect(()=>verifyAccessToken(generateRefreshToken('u'))).toThrow();expect(()=>verifyRefreshToken(generateAccessToken('u','USER'))).toThrow();
 });
 it.each(['','invalid','a.b.c'])('rejects malformed token %#',token=>expect(()=>verifyAccessToken(token)).toThrow());
 it('rejects expired and unsupported-algorithm tokens',()=>{
  const secret=process.env.JWT_ACCESS_SECRET!;
  expect(()=>verifyAccessToken(jwt.sign({exp:1},secret))).toThrow();
  expect(()=>verifyAccessToken(jwt.sign({sub:'u'},secret,{algorithm:'HS384'}))).toThrow();
 });
});
