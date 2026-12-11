// Catalogue filters are view state. Family-specific labels live in the diary profile.
const catalogSelection=new Set();
let catalogPanel='', catalogStatus='', catalogSort='category';
const catalogStatuses={'':'Все продукты',done:'Уже ввели',new:'Ещё не ввели',intro:'Вводим',allergen:'Аллергены',allergy:'Есть аллергия',own:'Свои продукты'};
const catalogSorts={category:'По категориям',ageUp:'Возраст ввода ↑',ageDown:'Возраст ввода ↓',dateUp:'Дата ввода ↑',dateDown:'Дата ввода ↓'};
const sortDescriptions={category:'По категориям',ageUp:'Возраст ввода — по возрастанию',ageDown:'Возраст ввода — по убыванию',dateUp:'Дата первой пробы — от ранних',dateDown:'Дата первой пробы — от недавних'};
const catalogSources={
  first:'https://www.nhs.uk/baby/weaning-and-feeding/babys-first-solid-foods/',
  avoid:'https://www.nhs.uk/baby/weaning-and-feeding/foods-to-avoid-giving-babies-and-young-children/',
  milk:'https://www.nhs.uk/baby/weaning-and-feeding/drinks-and-cups-for-babies-and-young-children/',
  kefir:'https://solidstarts.com/foods/kefir/', pomegranate:'https://solidstarts.com/foods/pomegranate/'
};
function catalogGuide(f) {
  if(f.own) return [f.months===null?'Для этого продукта возраст пока не указан.':'Возраст указан вашей семьёй.',null];
  if(f.n==='Коровье молоко (напиток)') return ['Пастеризованное молоко как основной напиток — с 12 месяцев. В составе блюда его можно использовать примерно с 6 месяцев.',catalogSources.milk];
  if(f.n==='Кефир') return ['С начала прикорма — пастеризованный кефир без сахара в составе блюда. Как напиток — с 12 месяцев.',catalogSources.kefir];
  if(f.n==='Гранат') return ['Полностью раздавите зёрна и смешайте с мягкой пищей.',catalogSources.pomegranate];
  if(f.g==='Орехи'||f.g==='Семена') return ['Мелко измельчите и вмешайте в мягкое блюдо. Густую пасту разведите. Целые орехи опасны для детей младше пяти лет.',catalogSources.avoid];
  if(f.g==='Молочное') return ['Выбирайте пастеризованный продукт без добавленного сахара, с небольшим содержанием соли.',catalogSources.first];
  if(f.g==='Яйца') return ['Полностью приготовьте белок и желток.',catalogSources.avoid];
  if(f.g==='Рыба'||f.g==='Морепродукты') return ['Полностью приготовьте, удалите кости или панцирь и разделите на мягкие кусочки.',catalogSources.first];
  if(['Курага','Чернослив'].includes(f.n)) return ['Удалите косточку, размягчите сухофрукт в воде и измельчите.', 'https://solidstarts.com/articles/babies-and-rosh-hashanah-tips-for-eating-through-the-holiday/'];
  if(f.g==='Фрукты'||f.g==='Цитрусовые') return ['Удалите косточки. Твёрдые плоды размягчите, мелкие круглые ягоды раздавите.',catalogSources.first];
  if(f.g==='Бобовые'||f.n==='Кукуруза') return ['Приготовьте до мягкости. Целые бобы, горошины и зёрна разомните.',catalogSources.first];
  if(f.g==='Специи') return ['Добавляйте в блюдо понемногу и в измельчённом виде.',catalogSources.first];
  return ['Ориентируйтесь на готовность ребёнка к прикорму и предлагайте продукт в подходящей мягкой текстуре.',catalogSources.first];
}
function ageLabel(f) {return f.months===null?'Возраст не указан':f.months+'+ мес.'}
function catalogRows() {
  const rows=new Map();
  const allergyNames=new Set((data.profile.allergies||[]).map(norm));
  const allergenNames=new Set(allergens.flatMap(([,names])=>names));
  function add(f,own) {
    const row={...f,own,first:'',status:data.foodState[f.n]||'new',allergen:allergenNames.has(f.n),allergy:allergyNames.has(norm(f.n))};
    rows.set(norm(f.n),row);return row;
  }
  for(const f of foods) add(f,false);
  for(const f of data.profile.customFoods||[]) add(f,true);
  const recipeNames=new Set(recipes.map(r=>norm(r[0])));
  for(const e of data.entries) {
    for(const name of [e.food,...(e.ingredients||[])]) {
      const k=norm(name);
      if(!k || recipeNames.has(k)) continue;
      const row=rows.get(k)||add({n:name,g:'Прочее',months:null},true);
      if(e.appetite!=='Не стал' && (!row.first || e.date<row.first)) row.first=e.date;
    }
  }
  for(const row of rows.values()) if(row.status==='new' && row.first) row.status='done';
  return [...rows.values()];
}
function visibleCatalog(rows) {
  const selected=rows.filter(f=>(!catalogSelection.size || catalogSelection.has(f.g)) &&
    norm(f.n).includes(norm(filter)) && (!catalogStatus || catalogStatus===f.status ||
      (['allergen','allergy','own'].includes(catalogStatus) && f[catalogStatus])));
  if(catalogSort==='category') return selected;
  const age=catalogSort.startsWith('age'), dir=catalogSort.endsWith('Up')?1:-1;
  return selected.sort((a,b)=>{
    const x=age?a.months:a.first||null, y=age?b.months:b.first||null;
    if(x===null || y===null) return Number(x===null)-Number(y===null);
    return dir*(x<y?-1:x>y?1:0);
  });
}
function displayDate(s) {return new Date(s+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric'})}
function catalogCard(f) {
  const state=f.status==='done'?'✓ Уже ввели':f.status==='intro'?'◐ Вводим':'';
  const date=f.first?'Первая проба · '+displayDate(f.first):f.status==='done'?'Дата пробы не указана':'';
  let age=ageLabel(f);
  if(!f.own && (f.g==='Орехи'||f.g==='Семена')) age+=' · измельчённые';
  if(f.n==='Кефир') age+=' в блюде';
  return '<button class="catalog-row '+(state?'marked':'')+'" data-food="'+esc(f.n)+'"><span class="catalog-body"><strong>'+esc(f.n)+'</strong><small>'+age+(f.allergy?' · Отмечена аллергия':'')+'</small>'+
    (state||date?'<small class="catalog-state">'+[state,date].filter(Boolean).join(' · ')+'</small>':'')+'</span><span aria-hidden="true">›</span></button>';
}
function foodList() {
  const list=visibleCatalog(catalogRows());
  document.querySelector('#foodcount').textContent='Найдено: '+list.length;
  let html='';
  if(catalogSort==='category') {
    for(const g of Object.keys(groups)) {
      const rows=list.filter(f=>f.g===g);
      if(rows.length) html+='<section class="catalog-section"><h2>'+icons[g]+' '+g+' <small>'+rows.length+'</small></h2>'+rows.map(catalogCard).join('')+'</section>';
    }
  } else html=list.map(catalogCard).join('');
  document.querySelector('#foodlist').innerHTML=html||'<p class="notice">По выбранным условиям продуктов нет.</p>';
}
function catalogButton(action,label,value='',selected=false) {
  return '<button type="button" data-catalog="'+action+'" data-value="'+esc(value)+'" aria-pressed="'+selected+'">'+(selected?'✓ ':'')+esc(label)+'</button>';
}
function catalogControls() {
  const selected=catalogSelection.size;
  const categoryLabel=selected===0||selected===Object.keys(groups).length?'Все':selected===1?[...catalogSelection][0]:'Выбрано: '+selected;
  const tabs=[['categories','Категории',categoryLabel],['status','Статус',catalogStatus?catalogStatuses[catalogStatus]:'Все'],['sort','Сортировка',catalogSort==='category'?'Обычная':catalogSorts[catalogSort]]];
  let html='<div class="catalog-tools">'+tabs.map(([id,label,value])=>'<button type="button" data-catalog="panel" data-value="'+id+'" aria-expanded="'+(id===catalogPanel)+'"><small>'+label+'</small><strong>'+esc(value)+'</strong></button>').join('')+'</div>';
  if(!catalogPanel) return html;
  html+='<div class="catalog-options">';
  if(catalogPanel==='categories') {
    html+=catalogButton('all','Выбрать все')+catalogButton('reset','Сброс');
    for(const g of Object.keys(groups)) html+=catalogButton('category',icons[g]+' '+g,g,catalogSelection.has(g));
  }
  if(catalogPanel==='status') for(const [key,label] of Object.entries(catalogStatuses)) html+=catalogButton('status',label,key,key===catalogStatus);
  if(catalogPanel==='sort') for(const [key,label] of Object.entries(sortDescriptions)) html+=catalogButton('sort',label,key,key===catalogSort);
  return html+catalogButton('close','Закрыть')+'</div>';
}
function foodsView() {
  return back('home','Главная')+page('Первые продукты')+'<div id="catalogControls">'+catalogControls()+'</div>'+
    '<input class="search" id="search" type="search" aria-label="Найти продукт" placeholder="Найти продукт…" value="'+esc(filter)+'">'+
    '<div class="sectionhead"><small id="foodcount" aria-live="polite"></small>'+catalogButton('custom','＋ Свой продукт')+'</div><div id="foodlist"></div>';
}
function customProductView() {
  return back('foods','Продукты')+page('Свой продукт')+'<form id="customFood"><article><label>Название<input name="name" required maxlength="100"></label><label>Категория<select name="group">'+Object.keys(groups).map(g=>'<option>'+g+'</option>').join('')+'</select></label><label>Возраст по вашей информации, мес. (необязательно)<input type="number" name="months" min="0" max="120" step="1" inputmode="numeric"></label></article><button class="primary wide">Сохранить продукт</button></form>';
}
async function updateCatalogProfile(patch) {
  const old=data.profile;
  data.profile={...old,...patch};
  if(await save({kind:'profile',key:'profile',before:old,after:data.profile})) return true;
  data.profile=old;return false;
}
async function saveCustomFood(fields) {
  const n=fields.name.trim();
  if(!n || foods.some(f=>norm(n)===norm(f.n)) || recipes.some(r=>norm(n)===norm(r[0]))) {toast('Укажите своё уникальное название');return}
  const custom=data.profile.customFoods||[];
  if(custom.some(f=>norm(f.n)===norm(n))) {toast('Этот продукт уже добавлен');return}
  const f={n,g:fields.group,months:fields.months===''?null:Number(fields.months)};
  if(await updateCatalogProfile({customFoods:[...custom,f]})) {foodName=n;go('food');toast('Продукт добавлен')}
}
async function catalogAction(b) {
  const action=b.dataset.catalog,value=b.dataset.value,previous=catalogPanel;
  if(action==='custom') {go('customFood');return}
  if(action==='allergy') {
    const names=data.profile.allergies||[],present=names.some(n=>norm(n)===norm(foodName));
    const next=present?names.filter(n=>norm(n)!==norm(foodName)):[...names,foodName];
    if(await updateCatalogProfile({allergies:next})) {render();toast(present?'Отметка снята':'Аллергия отмечена')}
    return;
  }
  if(action==='panel') catalogPanel=previous===value?'':value;
  if(action==='close') catalogPanel='';
  if(action==='all') for(const g of Object.keys(groups)) catalogSelection.add(g);
  if(action==='reset') catalogSelection.clear();
  if(action==='category') {
    if(catalogSelection.has(value)) catalogSelection.delete(value);else catalogSelection.add(value);
  }
  if(action==='status') {catalogStatus=value;catalogPanel=''}
  if(action==='sort') {catalogSort=value;catalogPanel=''}
  const controls=document.querySelector('#catalogControls');
  controls.innerHTML=catalogControls();
  foodList();
  const target=catalogPanel||action==='panel' ? [action,value]:['panel',previous];
  Array.from(controls.querySelectorAll('button')).find(el=>el.dataset.catalog===target[0] && el.dataset.value===target[1])?.focus({preventScroll:true});
}
function foodView() {
  const n=foodName,f=catalogRows().find(row=>norm(row.n)===norm(n));
  if(!f) return back('foods','Продукты')+page('Продукт больше не в каталоге');
  const entries=data.entries.filter(e=>[e.food,...(e.ingredients||[])].some(name=>norm(name)===norm(n)));
  const [note,source]=catalogGuide(f);
  const statuses=[['intro','Вводим'],['done','Попробовали'],['new','Не отмечено']];
  return back('foods','Продукты')+'<article class="catalog-detail"><span class="catalog-symbol">'+icons[f.g]+'</span><small>'+esc(f.g)+'</small><h1>'+esc(n)+'</h1><p>'+ageLabel(f)+(f.own?' · свой продукт':' · ориентир ввода')+'</p><p class="sub">'+esc(note)+'</p>'+
    (source?'<a href="'+source+'" target="_blank" rel="noopener noreferrer" class="link">Источник рекомендации ↗</a>':'')+'</article>'+
    '<article><h3>Знакомство с продуктом</h3>'+(f.own?'':'<div class="chips">'+statuses.map(([k,l])=>'<button data-foodstate="'+k+'" class="'+(k===f.status?'on':'')+'">'+l+'</button>').join('')+'</div>')+
    '<p class="sub">'+(f.first?'Первая проба · '+displayDate(f.first):'Дата первой пробы появится из дневника.')+'</p>'+
    (f.allergen?'<p class="notice">Входит в одну из основных групп пищевых аллергенов.</p>':'')+
    catalogButton('allergy',f.allergy?'Аллергия отмечена · снять':'Отметить известную аллергию','',f.allergy)+'</article>'+
    '<button class="primary wide" data-new="'+esc(n)+'">＋ Записать приём пищи</button><div class="sectionhead"><h2>История</h2></div>'+cards(entries);
}
