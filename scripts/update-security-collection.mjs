import fs from 'node:fs';
const cases=[];
const add=(name,method,path,status,headers={},body,extra=[])=>cases.push({name,request:{method,url:'{{baseUrl}}'+path,header:Object.entries(headers).map(([key,value])=>({key,value})),...(body?{body:{mode:'raw',raw:JSON.stringify(body)}}:{}),auth:{type:'noauth'}},event:[{listen:'test',script:{type:'text/javascript',exec:[`pm.test('status ${status}',()=>pm.response.to.have.status(${status}));`,...extra]}}]});
add('Helmet and trusted CORS','GET','/health',200,{Origin:'http://localhost:5173'},null,["pm.test('CORS credentials',()=>{pm.expect(pm.response.headers.get('Access-Control-Allow-Origin')).to.eql('http://localhost:5173');pm.expect(pm.response.headers.get('Access-Control-Allow-Credentials')).to.eql('true');});","pm.test('Helmet headers',()=>{pm.expect(pm.response.headers.get('X-Content-Type-Options')).to.eql('nosniff');pm.expect(pm.response.headers.get('Content-Security-Policy')).to.be.a('string');pm.expect(pm.response.headers.has('X-Powered-By')).to.eql(false);});"]);
add('Untrusted origin','GET','/api/books',403,{Origin:'https://untrusted.test'});
add('USER reads','GET','/api/books',200,{Authorization:'Bearer {{userToken}}'});
add('USER cannot create','POST','/api/books',403,{Authorization:'Bearer {{userToken}}','Content-Type':'application/json'},{title:'Postman',author:'Test',genre:'Test',available:true});
add('ADMIN creates','POST','/api/books',201,{Authorization:'Bearer {{adminToken}}','Content-Type':'application/json'},{title:'Postman',author:'Test',genre:'Test',available:true},["pm.collectionVariables.set('bookId',pm.response.json().data.id);"]);
for(const method of ['PATCH','DELETE']) add('USER denied '+method,method,'/api/books/{{bookId}}',403,{Authorization:'Bearer {{userToken}}','Content-Type':'application/json'},method==='PATCH'?{available:false}:null);
add('ADMIN deletes','DELETE','/api/books/{{bookId}}',204,{Authorization:'Bearer {{adminToken}}'});
add('Cookie login','POST','/api/auth/login',200,{'Content-Type':'application/json'},{email:'{{email}}',password:'{{password}}'},["pm.test('Secure HttpOnly Strict cookie',()=>{const cookie=pm.response.headers.all().filter(h=>h.key.toLowerCase()==='set-cookie').map(h=>h.value).join(';');pm.expect(cookie).to.include('HttpOnly');pm.expect(cookie).to.include('Secure');pm.expect(cookie).to.include('SameSite=Strict');});pm.collectionVariables.set('refresh',pm.response.json().data.refreshToken);"]);
add('CSRF bootstrap','GET','/api/auth/csrf',200,{},null,["pm.collectionVariables.set('csrf',pm.response.json().data.csrfToken);"]);
add('Missing CSRF','POST','/api/auth/refresh',403,{Cookie:'refreshToken={{refresh}}; csrfToken={{csrf}}'});
add('Wrong CSRF','POST','/api/auth/refresh',403,{Cookie:'refreshToken={{refresh}}; csrfToken={{csrf}}','X-CSRF-Token':'wrong'});
add('Valid CSRF rotates','POST','/api/auth/refresh',200,{Cookie:'refreshToken={{refresh}}; csrfToken={{csrf}}','X-CSRF-Token':'{{csrf}}'},null,["pm.collectionVariables.set('refresh',pm.response.json().data.refreshToken);"]);
add('Cookie logout','POST','/api/auth/logout',204,{Cookie:'refreshToken={{refresh}}; csrfToken={{csrf}}','X-CSRF-Token':'{{csrf}}'});
for(let i=1;i<=5;i++) add('Login limit '+i,'POST','/api/auth/login',i===5?429:400);
for(let i=0;i<101;i++) add('API limit '+i,'GET','/api/books',null);
// Exact general budget: count all prior API requests (health excluded).
let used=cases.slice(0,-101).filter(c=>c.request.url.includes('/api/') && c.name!=='Untrusted origin').length;
for(const c of cases.slice(-101)){used++;const status=used>100?429:401;c.event[0].script.exec=[`pm.test('API budget ${used}: ${status}',()=>pm.response.to.have.status(${status}));`];}
const p='postman/secure-library-api.postman_collection.json';const collection=JSON.parse(fs.readFileSync(p));collection.item=collection.item.filter(x=>x.name!=='Session 8 security');collection.item.push({name:'Session 8 security',item:cases});fs.writeFileSync(p,JSON.stringify(collection,null,2)+'\n');

