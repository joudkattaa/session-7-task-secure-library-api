import { describe, expect, it } from 'vitest';
import { createBookSchema, updateBookSchema } from '../../src/schemas/book.schema.js';
import { registerSchema, loginSchema, refreshSchema } from '../../src/schemas/auth.schema.js';
const book={title:'  Title  ',author:' Author ',genre:' Fiction ',available:false};
const account={name:' Reader ',email:' READER@EXAMPLE.TEST ',password:'  secret password  '};
describe('book input validation',()=>{
 it('trims text and preserves false availability',()=>expect(createBookSchema.parse(book)).toEqual({title:'Title',author:'Author',genre:'Fiction',available:false}));
 it.each([{},null,[],{...book,title:' '},{...book,author:''},{...book,available:'false'},{...book,id:'injected'},{...book,genre:null}])('rejects invalid creation %#',input=>expect(createBookSchema.safeParse(input).success).toBe(false));
 it('accepts a partial update without adding absent fields',()=>expect(updateBookSchema.parse({available:false})).toEqual({available:false}));
 it.each([{}, {unknown:true},{title:' '},{available:0},null])('rejects invalid updates %#',input=>expect(updateBookSchema.safeParse(input).success).toBe(false));
});
describe('authentication input validation',()=>{
 it('normalizes identity but preserves password whitespace',()=>expect(registerSchema.parse(account)).toEqual({...account,name:'Reader',email:'reader@example.test'}));
 it.each([8,128])('accepts registration password boundary %i',length=>expect(registerSchema.safeParse({...account,password:'a'.repeat(length)}).success).toBe(true));
 it.each([{...account,password:'a'.repeat(7)},{...account,password:'a'.repeat(129)},{...account,role:'ADMIN'},{...account,email:'invalid'},{...account,name:' A '},null])('rejects invalid registration %#',input=>expect(registerSchema.safeParse(input).success).toBe(false));
 it('allows short login passwords for credential verification and normalizes email',()=>expect(loginSchema.parse({email:account.email,password:'x'})).toEqual({email:'reader@example.test',password:'x'}));
 it.each([{email:account.email,password:''},{email:account.email,password:'a'.repeat(129)},{email:account.email,password:'x',role:'ADMIN'}])('rejects invalid login %#',input=>expect(loginSchema.safeParse(input).success).toBe(false));
 it('preserves refresh token values for later cryptographic verification',()=>expect(refreshSchema.parse({refreshToken:'opaque-token'})).toEqual({refreshToken:'opaque-token'}));
 it.each([{}, {refreshToken:''},{refreshToken:123},{refreshToken:'token',userId:'other'}])('rejects invalid refresh input %#',input=>expect(refreshSchema.safeParse(input).success).toBe(false));
});
