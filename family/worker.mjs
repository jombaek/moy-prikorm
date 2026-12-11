import '../diary-schema.js';

const {validateBackup, empty} = globalThis.DiarySchema;
const encoder = new TextEncoder();
const bytes = s => encoder.encode(s);
const hex = buffer => Array.from(new Uint8Array(buffer), b=>b.toString(16).padStart(2,'0')).join('');
const digest = async s => hex(await crypto.subtle.digest('SHA-256',bytes(s)));
const fail = (status,message) => {throw Object.assign(new Error(message),{status})};
const access = 'EXISTS (SELECT 1 FROM family WHERE id=1 AND owner=? AND (owner=? OR member=?))';

async function identity(raw,token) {
  if (!token || !raw || raw.length>16384) fail(401,'Откройте приложение заново из Telegram.');
  const fields=new URLSearchParams(raw);
  const hash=fields.get('hash');
  if (new Set(fields.keys()).size!==fields.size || !/^[0-9a-f]{64}$/.test(hash||'')) fail(401,'Некорректный вход.');
  fields.delete('hash');
  fields.sort();
  const check=Array.from(fields,([k,v])=>k+'='+v).join('\n');
  const hmac=(key,usage)=>crypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,[usage]);
  const secret=await crypto.subtle.sign('HMAC',await hmac(bytes('WebAppData'),'sign'),bytes(token));
  const signature=Uint8Array.from(hash.match(/../g),s=>parseInt(s,16));
  if (!await crypto.subtle.verify('HMAC',await hmac(secret,'verify'),signature,bytes(check))) fail(401,'Некорректный вход.');
  const now=Math.floor(Date.now()/1000), date=Number(fields.get('auth_date'));
  if (!Number.isInteger(date) || date>now+60 || now-date>3600) fail(401,'Сеанс истёк. Откройте приложение заново из Telegram.');
  let user;
  try {user=JSON.parse(fields.get('user'))} catch {}
  if (!Number.isSafeInteger(user?.id) || user.id<1) fail(401,'Нет пользователя Telegram.');
  return {id:String(user.id),start:fields.get('start_param')};
}

async function payload(req,limit) {
  const reader=req.body?.getReader();
  if (!reader) fail(400,'Пустой запрос.');
  const chunks=[]; let length=0;
  while (true) {
    const {value,done}=await reader.read();
    if (done) break;
    length+=value.length;
    if (length>limit) {await reader.cancel();fail(413,'Данные превышают размер переноса. Локальная копия сохранена.')}
    chunks.push(value);
  }
  try {return JSON.parse(await new Blob(chunks).text())} catch {fail(400,'Некорректный JSON.')}
}

function records(diary) {
  return [
    ['profile','profile',diary.profile],
    ...diary.entries.map(e=>['entry',e.id,e]),
    ...Object.entries(diary.foodState).map(([k,v])=>['food',k,v]),
    ...diary.favorites.map(i=>['favorite',String(i),i])
  ];
}
function applyItem(diary,kind,k,value) {
  switch(kind) {
    case 'profile': if(k!=='profile') return false; diary.profile=value;break;
    case 'entry': if(value?.id!==k) return false; diary.entries.push(value);break;
    case 'food': Object.defineProperty(diary.foodState,k,{value,enumerable:true});break;
    case 'favorite': if(String(value)!==k) return false; diary.favorites.push(value);break;
    default:return false;
  }
  return true;
}
async function handle(req,env) {
  const {id,start}=await identity(req.headers.get('X-Telegram-Init-Data'),env.BOT_TOKEN);
  const owner=env.OWNER_ID;
  if (!/^[1-9]\d*$/.test(owner||'')) fail(503,'Укажите Telegram ID владельца в настройках Worker.');
  const db=env.DB, sql=(q,...args)=>db.prepare(q).bind(...args);
  const path=new URL(req.url).pathname;
  const acl=[owner,id,id];
  if (req.method==='GET' && path==='/diary') {
    // The migration seed doubles as the snapshot identifier. Mutations replace it
    // in the same D1 transaction as the data, including membership changes.
    const since=new URL(req.url).searchParams.get('since');
    const infoQuery=sql('SELECT member,seed FROM family WHERE id=1 AND owner=? AND (owner=? OR member=?)',...acl);
    if(since && (await infoQuery.first())?.seed===since) return {unchanged:true};
    const [info,items]=await db.batch([
      infoQuery,
      sql('SELECT kind,item_key,value FROM items WHERE '+access+' ORDER BY rowid',...acl)
    ]);
    if (!info.results.length) {
      if (id===owner && !await db.prepare('SELECT id FROM family LIMIT 1').first()) return {role:'owner',diary:null};
      fail(403,'Нет доступа к семейному дневнику.');
    }
    const diary=empty();
    for(const row of items.results) applyItem(diary,row.kind,row.item_key,JSON.parse(row.value));
    return {diary,revision:info.results[0].seed,role:id===owner?'owner':'member',member:info.results[0].member};
  }
  if (req.method!=='POST') fail(404,'Неизвестная операция.');
  if(path==='/migrate') {
    if(id!==owner) fail(403,'Перенос доступен владельцу.');
    const copy=await payload(req,12*1024*1024);
    const error=validateBackup(copy);
    if(error) fail(400,error);
    const seed=crypto.randomUUID(), batch=[sql('INSERT OR IGNORE INTO family(id,owner,seed) VALUES(1,?,?)',owner,seed)];
    let chunk=[],size=0;
    const flush=()=>{
      batch.push(sql(`INSERT INTO items(kind,item_key,value)
        SELECT j.value->>0,j.value->>1,j.value->>2 FROM json_each(?) j
        WHERE EXISTS(SELECT 1 FROM family WHERE id=1 AND owner=? AND seed=?)`,JSON.stringify(chunk),owner,seed));
      chunk=[];size=0;
    };
    for(const [kind,k,v] of records(copy)) {
      const row=[kind,k,JSON.stringify(v)],n=bytes(JSON.stringify(row)).length;
      if(chunk.length && size+n>512*1024) flush();
      chunk.push(row);size+=n;
    }
    flush();
    const result=await db.batch(batch);
    if (!result[0].meta.changes) fail(409,'Семейный дневник уже создан. Откройте его снова.');
    return {ok:true};
  }
  if(path==='/join') {
    const invite=(await payload(req,4096))?.invite??start;
    if(typeof invite!=='string' || !/^family_[0-9a-f]{32}$/.test(invite)) fail(403,'Откройте или вставьте ссылку-приглашение.');
    const result=await sql(`UPDATE family SET member=?,seed=?,invite_hash=NULL,invite_target=NULL,invite_until=NULL
      WHERE id=1 AND owner=? AND member IS NULL AND invite_target=? AND invite_hash=? AND invite_until>unixepoch()`,
      id,crypto.randomUUID(),owner,id,await digest(invite)).run();
    if(!result.meta.changes) fail(403,'Приглашение не подошло. Проверьте Telegram ID получателя и используйте последнюю ссылку владельца. Ссылка действует сутки.');
    return {ok:true};
  }
  if(path==='/invite'||path==='/revoke') {
    if(id!==owner) fail(403,'Доступно только владельцу.');
    if(path==='/revoke') {
      const result=await sql('UPDATE family SET seed=?,member=NULL,invite_target=NULL,invite_hash=NULL,invite_until=NULL WHERE owner=?',crypto.randomUUID(),owner).run();
      if(!result.meta.changes) fail(404,'Сначала создайте дневник.');
      return {ok:true};
    }
    const target=(await payload(req,4096))?.target;
    if(typeof target!=='string'||!/^[1-9]\d{0,15}$/.test(target)||target===owner) fail(400,'Проверьте Telegram ID второго участника.');
    if(!/^https:\/\/t\.me\/[A-Za-z0-9_]+(?:\/[A-Za-z0-9_]+)?$/.test(env.APP_LINK)) fail(503,'Проверьте APP_LINK.');
    const token='family_'+crypto.randomUUID().replaceAll('-','');
    const result=await sql('UPDATE family SET invite_target=?,invite_hash=?,invite_until=unixepoch()+86400 WHERE owner=? AND member IS NULL',target,await digest(token),owner).run();
    if(!result.meta.changes) fail(409,'Сначала создайте дневник или отключите текущего участника.');
    return {link:env.APP_LINK+'?startapp='+token};
  }
  if(path==='/change') {
    if(!await sql('SELECT 1 WHERE '+access,...acl).first()) fail(403,'Нет доступа.');
    const c=await payload(req,2*1024*1024);
    if(!c || typeof c.key!=='string'||!('before' in c)||!('after' in c) ||
       (c.before===null && c.after===null) || (c.kind==='profile' && c.after===null)) fail(400,'Некорректное изменение.');
    for(const v of [c.before,c.after]) if(v!==null) {
      const test=empty();
      if(!applyItem(test,c.kind,c.key,v)||validateBackup(test)) fail(400,'Некорректные данные.');
    }
    let statement;
    if(c.before===null) statement=sql('INSERT OR IGNORE INTO items(kind,item_key,value) SELECT ?,?,? WHERE '+access,c.kind,c.key,JSON.stringify(c.after),...acl);
    else {
      const where=' WHERE kind=? AND item_key=? AND value=? AND '+access;
      const args=[c.kind,c.key,JSON.stringify(c.before),...acl];
      statement=c.after===null?sql('DELETE FROM items'+where,...args):sql('UPDATE items SET value=?'+where,JSON.stringify(c.after),...args);
    }
    const [write]=await db.batch([statement,sql('UPDATE family SET seed=? WHERE id=1 AND '+access,crypto.randomUUID(),...acl)]);
    if(!write.meta.changes) {
      // A committed request may be retried after its response was lost.
      const row=await sql(`SELECT (SELECT value FROM items WHERE kind=? AND item_key=?) AS value WHERE `+access,c.kind,c.key,...acl).first();
      if(!row) fail(403,'Нет доступа к семейному дневнику.');
      if(row.value!==(c.after===null?null:JSON.stringify(c.after))) fail(409,'Запись уже изменилась. Обновите дневник.');
    }
    return {ok:true};
  }
  fail(404,'Неизвестная операция.');
}
export default {async fetch(req,env) {
  const headers={'Cache-Control':'no-store','Vary':'Origin'};
  if(req.headers.get('Origin')!==env.APP_ORIGIN || !env.APP_ORIGIN) return new Response(null,{status:403,headers});
  headers['Access-Control-Allow-Origin']=env.APP_ORIGIN;
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'GET, POST','Access-Control-Allow-Headers':'Content-Type, X-Telegram-Init-Data'}});
  try {return Response.json(await handle(req,env),{headers})}
  catch(e) {return Response.json({error:e.status?e.message:'Семейный сервер временно недоступен.'},{headers,status:e.status||503})}
}};
