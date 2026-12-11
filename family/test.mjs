import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import worker from './worker.mjs';

// Exercise the actual Worker, signature checks and SQL against an isolated SQLite database.
function database() {
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  function prepare(query,params=[]) {
    const stmt=sqlite.prepare(query);
    return {
      bind:(...args)=>prepare(query,args),
      first:()=>stmt.get(...params),
      run:()=>({meta:{changes:stmt.run(...params).changes}}),
      execute:()=>stmt.columns().length?{results:stmt.all(...params)}:{meta:{changes:stmt.run(...params).changes}}
    };
  }
  return {prepare,batch(statements){
    sqlite.exec('BEGIN');
    try {const out=statements.map(s=>s.execute());sqlite.exec('COMMIT');return out}
    catch(e){sqlite.exec('ROLLBACK');throw e}
  }};
}
const origin='https://test.invalid', token='fake:offline';
function sign(id,{start,age=0}={}) {
  const p=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)-age),user:JSON.stringify({id})});
  if(start)p.set('start_param',start);
  p.sort();
  const secret=createHmac('sha256','WebAppData').update(token).digest();
  const signature=createHmac('sha256',secret).update(Array.from(p,([k,v])=>k+'='+v).join('\n')).digest('hex');
  p.set('hash',signature);return p.toString();
}
test('Семейный дневник — два аккаунта, перенос, конкурентная запись и отзыв',async()=>{
  const env={BOT_TOKEN:token,OWNER_ID:'101',APP_ORIGIN:origin,APP_LINK:'https://t.me/test_bot',DB:database()};
  async function call(id,path,body,options={}) {
    const req=new Request('https://family.invalid'+path,{method:body===undefined?'GET':'POST',
      headers:{Origin:origin,'X-Telegram-Init-Data':options.raw??sign(id,options)},body:JSON.stringify(body)});
    const res=await worker.fetch(req,env);
    return {status:res.status,...await res.json()};
  }
  const diary={profile:{name:'Тест',birth:'',avatar:'🐼'},foodState:{Груша:'intro'},favorites:[3,0],
    entries:[{id:'old',date:'2026-01-03',food:'Груша',meal:'Перекус',reaction:'Не понравилось'}]};
  const entry=id=>({...diary.entries[0],id}), add=id=>({kind:'entry',key:id,before:null,after:entry(id)});
  assert.equal((await call(101,'/diary')).diary,null);
  assert.equal((await call(303,'/migrate',diary)).status,403);
  assert.equal((await call(101,'/migrate',diary)).status,200);
  assert.equal((await call(101,'/migrate',diary)).status,409);
  assert.deepEqual((await call(101,'/diary',undefined,{age:1})).diary,diary);
  assert.equal((await call(303,'/diary')).status,403);
  assert.equal((await call(303,'/change',add('outsider'))).status,403);
  assert.equal((await call(303,'/diary',undefined,{raw:sign(303).replace('303','101')})).status,401);
  assert.equal((await call(101,'/diary',undefined,{age:3700})).status,401);
  const invite=await call(101,'/invite',{target:'202'});
  const start=new URL(invite.link).searchParams.get('startapp');
  assert.equal((await call(303,'/join',{},{start})).status,403);
  assert.equal((await call(202,'/join',{},{start})).status,200);
  assert.equal((await call(202,'/join',{},{start})).status,403);
  assert.deepEqual((await call(202,'/diary')).diary,diary);
  assert.equal((await call(202,'/invite',{target:'303'})).status,403);
  assert.equal((await call(202,'/revoke',{})).status,403);
  const writes=await Promise.all([call(101,'/change',add('mom')),call(202,'/change',add('dad'))]);
  assert.deepEqual(writes.map(w=>w.status),[200,200]);
  assert.equal((await call(202,'/change',add('dad'))).status,200);
  const edit={kind:'entry',key:'mom',before:entry('mom'),after:{...entry('mom'),note:'Обновлено'}};
  assert.equal((await call(202,'/change',edit)).status,200);
  assert.equal((await call(101,'/change',{...edit,after:{...entry('mom'),note:'Конфликт'}})).status,409);
  const updated=(await call(101,'/diary')).diary;
  assert.deepEqual(updated.entries.map(e=>e.id).sort(),['dad','mom','old']);
  assert.equal(updated.entries.find(e=>e.id==='mom').note,'Обновлено');
  assert.equal((await call(101,'/revoke',{})).status,200);
  assert.equal((await call(202,'/diary')).status,403);
  assert.equal((await call(202,'/change',add('revoked'))).status,403);
  assert.equal((await call(202,'/join',{},{start})).status,403);
  assert.equal((await call(101,'/diary')).diary.entries.length,3);
  const second=await call(101,'/invite',{target:'202'});
  const pasted={invite:new URL(second.link).searchParams.get('startapp')};
  assert.equal((await call(303,'/join',pasted)).status,403);
  assert.equal((await call(202,'/join',pasted)).status,200);
  assert.equal((await call(202,'/join',pasted)).status,403);
  assert.deepEqual((await call(202,'/diary')).diary,updated);
  const profile={...diary.profile,allergies:['Арахис'],customFoods:[{n:'Каша семьи',g:'Злаки',months:8}]};
  assert.equal((await call(202,'/change',{kind:'profile',key:'profile',before:diary.profile,after:profile})).status,200);
  assert.deepEqual((await call(101,'/diary')).diary.profile,profile);
  assert.equal(globalThis.DiarySchema.validateBackup((await call(101,'/diary')).diary),'');
});

test('Открытый дневник владельца получает изменения участника без перезапуска',async()=>{
  const env={BOT_TOKEN:token,OWNER_ID:'101',APP_ORIGIN:origin,APP_LINK:'https://t.me/test_bot',DB:database()};
  const clientCode=readFileSync(new URL('../family-client.js',import.meta.url),'utf8');
  function phone(id) {
    const elements=new Map();
    const document={hidden:false,addEventListener(){},querySelector(selector){
      if(selector.includes('data-dirty')) return null;
      if(!elements.has(selector)) elements.set(selector,{});
      return elements.get(selector);
    }};
    let tick;
    const context=createContext({document,AbortSignal,queueMicrotask,encodeURIComponent,
      window:{FAMILY_API:origin,Telegram:{WebApp:{initData:sign(id)}},addEventListener(){}},
      setInterval:(fn,ms)=>{assert.equal(ms,5000);tick=fn},fetch:(url,opts)=>
        worker.fetch(new Request(url,{...opts,headers:{...opts.headers,Origin:origin}}),env)
    });
    const run=code=>runInContext(code,context);
    run("let data={},tab='home';function render(){};function go(t){tab=t};function foodList(){};"+clientCode);
    return {run,tick:()=>tick()};
  }
  const wife=phone(101),husband=phone(202);
  await wife.run("familyRequest('/migrate',{profile:{name:'',birth:'',avatar:'🐻'},entries:[],foodState:{},favorites:[]})");
  const {link}=await wife.run("familyRequest('/invite',{target:'202'})");
  await husband.run("familyRequest('/join',{invite:"+JSON.stringify(new URL(link).searchParams.get('startapp'))+"})");
  await Promise.all([wife.run('openFamily()'),husband.run('openFamily()')]);
  const old=wife.run('family.revision');
  assert.equal((await wife.run("familyRequest('/diary?since='+family.revision)")).unchanged,true);
  const entry={id:'test',date:'2026-12-11',food:'Тыква',meal:'Обед'};
  assert.equal(await husband.run("saveFamily("+JSON.stringify({kind:'entry',key:entry.id,before:null,after:entry})+")"),true);
  await wife.tick();
  assert.equal(wife.run('data.entries[0].id'),'test');
  assert.notEqual(wife.run('family.revision'),old);
  wife.run("tab='foods'");
  assert.equal(await husband.run("saveFamily({kind:'food',key:'Груша',before:null,after:'done'})"),true);
  await wife.tick();
  assert.equal(wife.run("data.foodState['Груша']"),'done');
  wife.run("tab='add'");
  assert.equal(await husband.run("saveFamily({kind:'favorite',key:'1',before:null,after:1})"),true);
  await wife.tick();
  assert.equal(wife.run('data.favorites.length'),0);
  wife.run("tab='home'");
  await wife.tick();
  assert.equal(wife.run('data.favorites[0]'),1);
});
