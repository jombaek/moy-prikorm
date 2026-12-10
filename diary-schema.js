(()=>{
const groups={Овощи:'Кабачок,Брокколи,Цветная капуста,Морковь,Тыква,Картофель,Батат,Свёкла,Огурец,Помидор,Баклажан,Перец,Капуста,Шпинат,Горошек,Кукуруза,Пастернак,Репа,Лук,Стручковая фасоль',Фрукты:'Яблоко,Груша,Банан,Авокадо,Персик,Абрикос,Слива,Нектарин,Манго,Киви,Апельсин,Мандарин,Дыня,Арбуз,Хурма,Ананас,Черника,Малина,Клубника,Смородина',Крупы:'Гречка,Рис,Овёс,Пшеница,Пшено,Киноа,Ячмень,Рожь,Булгур,Кускус,Амарант,Полба',Белковые:'Креветки,Краб,Индейка,Курица,Говядина,Кролик,Свинина,Баранина,Треска,Лосось,Форель,Хек,Минтай,Яйцо,Чечевица,Нут,Фасоль,Тофу,Горох,Соя',Молочные:'Натуральный йогурт,Творог,Кефир,Рикотта,Моцарелла',Орехи_и_семена:'Арахис,Миндаль,Кешью,Грецкий орех,Фундук,Кунжут,Фисташка,Семена подсолнечника,Тыквенные семена,Лён',Прочее:'Оливковое масло,Подсолнечное масло,Сливочное масло,Укроп,Петрушка,Базилик,Корица,Имбирь,Курага,Чернослив,Ежевика,Крыжовник,Вишня,Инжир,Гранат'};const foods=Object.entries(groups).flatMap(([g,s])=>s.split(',').map(n=>({g,n})));
const recipes=[['Тыквенное пюре','🎃','Тыква','Обед',20,'Тыкву очистить, приготовить на пару до мягкости, размять до подходящей текстуры.'],['Гречневая каша','🥣','Гречка','Завтрак',20,'Разварить гречку в воде до мягкости, при необходимости измельчить.'],['Яблоко с грушей','🍐','Яблоко,Груша','Перекус',15,'Удалить сердцевины, приготовить фрукты до мягкости и размять.'],['Брокколи с картофелем','🥦','Брокколи,Картофель','Обед',25,'Приготовить овощи до мягкости, размять и остудить.'],['Овсяная каша с бананом','🍌','Овёс,Банан','Завтрак',15,'Разварить овёс в воде, добавить размятый банан.'],['Индейка с кабачком','🍲','Индейка,Кабачок','Ужин',30,'Полностью приготовить индейку и кабачок, измельчить до подходящей текстуры.']];

const avatars=['🐻','🐰','🐼','🦊','🐱','🐨','🐥','🦁'];
const empty=()=>({profile:{name:'',birth:'',avatar:'🐻'},entries:[],foodState:{},favorites:[]});
function backupObject(value, required, optional=[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return required.every(k=>Object.hasOwn(value,k)) &&
    Object.keys(value).every(k=>required.includes(k)||optional.includes(k));
}
function backupDate(value) {
  if (typeof value !== 'string' || !/^\d{4,}-\d{2}-\d{2}$/.test(value)) return false;
  const [y,m,d]=value.split('-').map(Number);
  const leap=y%4===0 && (y%100!==0 || y%400===0);
  return y>0 && m>=1 && m<=12 && d>=1 && d<=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][m-1];
}
const backupEnums={
  meal:['Завтрак','Обед','Ужин','Перекус'],
  appetite:['Съел','Немного','Не стал','Не отмечено'],
  texture:['Пюре','Кусочки','Смешанная','Не отмечено'],
  reaction:['Не наблюдали','Без замеченных реакций','Не понравилось','Возможная реакция','Сыпь','Изменение стула','Другая реакция']
};
function backupEntry(e) {
  if (!backupObject(e,['id','food','date','meal'],['time','amount','appetite','texture','reaction','note','ingredients'])) return false;
  if (![e.id,e.food].every(v=>typeof v==='string' && v.trim()) || !backupDate(e.date)) return false;
  if (!Object.entries(backupEnums).every(([k,values])=>!(k in e)||values.includes(e[k]))) return false;
  if (!['amount','note'].every(k=>!(k in e)||typeof e[k]==='string')) return false;
  if ('time' in e && (typeof e.time!=='string' || (e.time!=='' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(e.time)))) return false;
  return !('ingredients' in e) || (Array.isArray(e.ingredients) &&
    e.ingredients.every(n=>foods.some(f=>f.n===n)) && new Set(e.ingredients).size===e.ingredients.length);
}
function validateBackup(copy) {
  if (!backupObject(copy,['profile','entries','foodState','favorites'])) return 'В файле нет структуры резервной копии «Мой прикорм».';
  const {profile,entries,foodState,favorites}=copy;
  if (!backupObject(profile,['name','birth','avatar']) || typeof profile.name!=='string' ||
      (profile.birth!=='' && !backupDate(profile.birth)) || !avatars.includes(profile.avatar)) return 'Некорректные данные профиля.';
  if (!Array.isArray(entries) || !entries.every(backupEntry)) return 'Проверьте формат записей дневника.';
  if (new Set(entries.map(e=>e.id)).size!==entries.length) return 'В копии повторяются идентификаторы записей.';
  if (!foodState || typeof foodState!=='object' || Array.isArray(foodState) ||
      !Object.entries(foodState).every(([n,s])=>foods.some(f=>f.n===n) && ['intro','done'].includes(s))) return 'Некорректные отметки продуктов.';
  if (!Array.isArray(favorites) || !favorites.every(i=>Number.isInteger(i) && i>=0 && i<recipes.length) ||
      new Set(favorites).size!==favorites.length) return 'Некорректный список избранных рецептов.';
  return '';
}
globalThis.DiarySchema={groups,foods,recipes,avatars,empty,validateBackup};
})();
