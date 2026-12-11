// The local diary and the live family diary never share a mutable object.
const family = {
  active:false, role:'', member:null, local:null, busy:false, generation:0,
  revision:null
};
const familyEnabled=()=>Boolean(window.FAMILY_API && window.Telegram?.WebApp?.initData);

async function familyRequest(path,body) {
  const headers={'X-Telegram-Init-Data':window.Telegram.WebApp.initData};
  if(body!==undefined) headers['Content-Type']='application/json';
  const response=await fetch(window.FAMILY_API.replace(/\/$/,'')+path,{
    method:body===undefined?'GET':'POST',headers,body:JSON.stringify(body),
    credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',
    signal:AbortSignal.timeout(20000)
  });
  const result=await response.json();
  if(!response.ok) throw Object.assign(new Error(result.error||'Ошибка семейного сервера.'),{status:response.status});
  return result;
}
function familyLock(busy) {
  family.busy=busy;
  family.generation++;
  document.querySelector('main').inert=busy;
  document.querySelector('#nav').inert=busy;
}
function useLocalDiary() {
  if(family.active) data=family.local;
  family.active=false;
  family.local=null;
  family.role='';
  family.member=null;
  family.revision=null;
  showSyncIssue('');
  family.generation++;
  editId=null;
  go('profile');
}
function useFamilyDiary(result) {
  if(!family.active) family.local=data;
  family.active=true;
  family.member=result.member;
  family.role=result.role;
  family.revision=result.revision;
  data=result.diary;
  showSyncIssue('');
}
function showSyncIssue(message) {
  const box=document.querySelector('#familySyncIssue');
  box.textContent=message;
  box.hidden=!message;
}
function familyError(err) {
  if(family.active && err.status===403) useLocalDiary();
  alert(err.status?err.message:'Нет связи с семейным сервером. Проверьте соединение и обновите дневник.');
}
async function saveFamily(change) {
  if(change.before===null && change.after===null) return true;
  familyLock(true);
  try {await familyRequest('/change',change);family.revision=null;showSyncIssue('');return true}
  catch(err) {
    // The caller rolls back its pending change before switching diaries.
    setTimeout(()=>familyError(err),0);
    return false;
  } finally {familyLock(false)}
}
async function openFamily() {
  const result=await familyRequest('/diary');
  family.role=result.role;
  if(result.diary) {useFamilyDiary(result);go('home')}
  else go('profile');
}
function familyPanel() {
  if(!familyEnabled()) return '';
  const btn=(action,label)=>'<button class="settingsrow" data-family="'+action+'">'+label+'</button>';
  let controls='';
  if(family.active) {
    controls='<p class="sub">'+(family.role==='owner'?'Вы владелец.':'У вас есть доступ к записям.')+'</p>'+btn('refresh','Обновить дневник');
    if(family.role==='owner') {
      controls+=family.member?'<p>Участник · '+esc(family.member)+'</p>':btn('invite','Пригласить по Telegram ID');
      controls+=btn('revoke',family.member?'Отключить участника':'Отменить выданную ссылку');
    }
    controls+=btn('local','Открыть локальный дневник');
  } else {
    controls='<p class="sub">Открыт локальный дневник. Ваш Telegram ID: '+esc(window.Telegram.WebApp.initDataUnsafe?.user?.id||'')+'</p>';
    if(family.role==='owner') controls+=btn('migrate','Перенести этот дневник в семейный');
    else {
      const start=new URLSearchParams(window.Telegram.WebApp.initData).get('start_param');
      if(/^family_[0-9a-f]{32}$/.test(start||'')) {
        controls+='<p>Вас пригласили в семейный дневник.</p>'+btn('join','Принять приглашение');
      } else {
        controls+='<label>Ссылка-приглашение<input id="familyInviteLink" type="text" inputmode="url" autocomplete="off" placeholder="Вставьте ссылку из Telegram"></label>'+btn('join','Принять приглашение');
      }
      controls+=btn('open','Открыть семейный дневник');
    }
  }
  return '<article><h3>Семейный дневник</h3>'+controls+'</article>';
}
async function familyAction(action) {
  if(family.busy || !familyEnabled()) return;
  familyLock(true);
  try {
    if(action==='local') {useLocalDiary();return}
    if(action==='migrate') {
      const error=validateBackup(data);
      if(error) throw Object.assign(new Error(error),{status:400});
      const preview=['Профиль: '+(data.profile.name||'Без имени'),'Записей: '+data.entries.length,
        'Отметок продуктов: '+Object.keys(data.foodState).length,'Избранных рецептов: '+data.favorites.length];
      if(!confirm(preview.join('\n')+'\n\nСоздать семейный дневник из этих данных? Локальная копия останется на устройстве.')) return;
      try {await familyRequest('/migrate',data)} catch(err) {if(err.status!==409) throw err}
    }
    if(action==='join') {
      const input=document.querySelector('#familyInviteLink');
      let body={};
      if(input) {
        let token;
        try {
          const url=new URL(input.value.trim());
          if(url.protocol==='https:' && url.hostname==='t.me') token=url.searchParams.get('startapp');
        } catch {}
        if(!/^family_[0-9a-f]{32}$/.test(token||'')) {
          alert('Скопируйте полную ссылку-приглашение из сообщения и вставьте её в поле.');
          return;
        }
        body={invite:token};
      }
      await familyRequest('/join',body);
    }
    if(action==='invite') {
      const id=prompt('Введите числовой Telegram ID мужа. Он указан в его профиле приложения.');
      if(!id) return;
      const result=await familyRequest('/invite',{target:id.trim()});
      prompt('Скопируйте и отправьте мужу. Ссылка действует сутки для указанного аккаунта.',result.link);
      return;
    }
    if(action==='revoke') {
      if(!confirm('Отключить второго участника и отменить выданную ссылку?')) return;
      await familyRequest('/revoke',{});
    }
    await openFamily();
  } catch(err) {familyError(err)}
  finally {familyLock(false)}
}
async function startFamily() {
  if(!familyEnabled()) return;
  familyLock(true);
  try {await openFamily()}
  catch(err) {
    go('profile');
    if(err.status!==403) familyError(err);
  } finally {familyLock(false)}
}
let readingFamily=false;
async function refreshFamily() {
  if(readingFamily || family.busy || !family.active || document.hidden) return;
  const gen=family.generation;
  readingFamily=true;
  try {
    const query=family.revision?'?since='+encodeURIComponent(family.revision):'';
    const result=await familyRequest('/diary'+query);
    if(gen!==family.generation || !family.active) return;
    showSyncIssue('');
    if(result.unchanged || tab==='add' || tab==='customFood' || document.querySelector('#profile[data-dirty]')) return;
    useFamilyDiary(result);
    if(tab==='foods') foodList();
    else if(tab==='recipes') document.querySelector('#recipegrid').innerHTML=recipeCards();
    else render();
  } catch(err) {
    if(gen!==family.generation || !family.active) return;
    if(err.status===403) familyError(err);
    else showSyncIssue(err.status===401?'Сеанс истёк. Закройте мини-приложение и откройте его из чата бота.':'Не удалось обновить семейный дневник. На экране последние полученные данные.');
  } finally {
    readingFamily=false;
    if(gen!==family.generation && family.active && !family.busy) queueMicrotask(refreshFamily);
  }
}
document.addEventListener('input',e=>{
  if(e.target.form?.id==='profile') e.target.form.dataset.dirty='1';
});
setInterval(refreshFamily,5000);
document.addEventListener('visibilitychange',refreshFamily);
window.addEventListener('pageshow',refreshFamily);
window.addEventListener('online',refreshFamily);
window.Telegram?.WebApp?.onEvent?.('activated',refreshFamily);
