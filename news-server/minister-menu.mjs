import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const nonce=()=>randomBytes(5).toString('hex');
const fields={name:'Имя и фамилия',role:'Должность',bio:'Обо мне',short:'Краткая подпись',position:'Номер в списке',photo:'Фотография'};
const languages={ru:'Русский',uk:'Українська',pl:'Polski',en:'English',be:'Беларуская'};
const limits={name:90,role:160,bio:3000,short:240};
const button=(text,callback_data)=>({text,callback_data});
const inline=(...inline_keyboard)=>({inline_keyboard});
const home=button('🏠 Главное меню','menu:home');
const list=button('👥 К списку','m:list:0');
const stale='Эта карточка устарела. Откройте её заново из списка.';
const has=(obj,key)=>Object.hasOwn(obj,key);

export function ministerMenu({ministers, drafts, send, download, showPhoto, sendBackup, getBackup}) {
  return async function edit({chat,id,text,message,callback}) {
    const people=ministers.all();
    const [_,action,arg,key]=callback?.data?.split(':')??[];
    let d=drafts.get(id);
    const reply=(msg,...rows)=>send(chat,msg,inline(...rows));
    const b=(label,action,arg='')=>button(label,['m',action,arg,d.key].join(':'));
    const invalid=()=>reply(stale,[list,home]);
    const back=()=>[b('↩ К карточке','back'),list];
    function directory(page=0) {
      drafts.delete(id);
      const n=Math.max(0,Math.min(Number(page)||0,Math.ceil(people.length/8)-1));
      const rows=people.slice(n*8,n*8+8).map((p,i)=>[button((n*8+i+1)+'. '+p.name,'m:open:'+p.id)]);
      const nav=[];
      if(n) nav.push(button('‹ Назад','m:list:'+(n-1)));
      if((n+1)*8<people.length) nav.push(button('Дальше ›','m:list:'+(n+1)));
      if(nav.length) rows.push(nav);
      return reply('👥 Служители · '+people.length+'\nВыберите карточку или добавьте нового человека.',
        [button('＋ Добавить служителя','m:add')],...rows,[button('💾 Резервная копия','m:backup'),button('Восстановить','m:restore')],[home]);
    }
    function preview(note='') {
      d.key=nonce();
      d.stage='minister';
      d.wait='';
      const p=d.item;
      const val=k=>p.fields[k]?.[d.lang] ?? p[k];
      const rows=[
        [b('Имя и фамилия','edit','name'),b('Должность','edit','role')],
        [b('Обо мне','edit','bio'),b('Подпись','edit','short')],
        [b('📷 Фото','photos'),b('№ Позиция','edit','position')],
        [b('🌐 '+languages[d.lang],'languages')]];
      if(d.dirty)rows.push([b('✅ Сохранить','save')]);
      if(!d.add)rows.push([b('Удалить служителя','remove')]);
      rows.push([button('Отмена','m:list:'+d.page),home]);
      return reply([note, d.dirty?'✏️ Черновик · '+languages[d.lang]:'👤 Карточка · '+languages[d.lang],
        '№ '+d.position+'  '+(val('name')||'Без имени'),val('role')||'Укажите должность',
        val('short'),(p.photo||d.bytes?'📷 Фото добавлено':'Нет фото · на сайте будут инициалы'),
        'Обо мне\n'+(val('bio')||'—')].filter(Boolean).join('\n\n'),...rows);
    }
    function prompt(field) {
      d.key=nonce();
      d.wait=field;
      const lang=languages[d.lang];
      const tip=field==='position'?'Введите место от 1 до '+(people.length+Number(d.add))+'. Остальные карточки сдвинутся автоматически.':
        field==='photo'?'Отправьте фотографию как фото Telegram, до 6 МБ.':
        fields[field]+' · '+lang+'\nВведите текст до '+limits[field]+' знаков.'+
        (field==='short'?' Подпись отображается под именем в списке.':'')+
        (field==='name'?' Напишите имя и фамилию одной строкой.':'')+
        (d.lang==='ru'?' Для языков без отдельного перевода будет показан этот текст.':' Изменится только выбранный перевод.');
      const rows=[back()];
      if(['bio','short'].includes(field) && !d.wizard) rows.unshift([b('Очистить','clear',field)]);
      if(d.wizard && ['bio','photo','position'].includes(field)) rows.unshift([b('Пропустить','skip')]);
      return reply(tip,...rows);
    }
    function advance() {
      if(d.wizard) {
        const steps=['name','role','bio','photo','position'];
        const field=steps[steps.indexOf(d.wait)+1];
        if(field)return prompt(field);
        d.wizard=false;
      }
      return preview();
    }
    if(action==='list'|| (!callback && (text==='👥 Служители'||text==='/ministers')))return directory(arg);
    if(action==='backup'){
      try {return await sendBackup(chat,ministers.backup());}
      catch {return reply('Не удалось отправить копию. Попробуйте ещё раз.',[list]);}
    }
    if(action==='restore'){
      drafts.set(id,{stage:'minister',wait:'backup',revision:ministers.revision(),key:nonce()});
      return reply('Пришлите JSON-файл резервной копии, полученный от этого бота.',[list,home]);
    }
    if(action==='add'||action==='open') {
      const add=action==='add';
      const index=people.findIndex(p=>p.id===arg);
      if(!add && index<0)return invalid();
      const item=add?{id:'p-'+nonce(),name:'',role:'',bio:'',short:'',photo:'',fields:{}}:structuredClone(people[index]);
      d={item,add,dirty:add,wizard:add,stage:'minister',lang:'ru',revision:ministers.revision(),
        page:add?0:Math.floor(index/8),position:add?people.length+1:index+1};
      drafts.set(id,d);
      return add?prompt('name'):preview();
    }
    if(d?.stage!=='minister'||(callback && key!==d.key))return invalid();
    if(d.revision!==ministers.revision()){drafts.delete(id);return invalid();}
    if(d.wait==='backup'){
      const doc=message.document;
      if(callback || !doc?.file_id || doc.file_size>2000000)return reply('Нужен файл копии до 2 МБ.',[list,home]);
      try {d.items=ministers.unpack(await getBackup(doc.file_id));}
      catch{return reply('Копия не подошла. Проверьте файл и попробуйте ещё раз.',[list,home]);}
      d.wait='restore-confirm';
      return reply('Заменить текущий список из '+people.length+' карточек списком из копии ('+d.items.length+')?', [b('Да, восстановить','apply'),list]);
    }
    if(d.wait==='restore-confirm'){
      if(action!=='apply')return invalid();
      drafts.delete(id);
      try {
        if(!await ministers.restore(d.items,d.revision,download))return invalid();
        return reply('Список восстановлен.',[list,home]);
      } catch {return reply('Не удалось восстановить все данные. Список не изменён.',[list,home]);}
    }
    const p=d.item;
    function change(k,value) {
      if(!p.fields[k])p.fields[k]={};
      if(d.lang==='ru'){p[k]=value;p.fields[k].edited=true;}
      else p.fields[k][d.lang]=value;
      d.dirty=true;
    }
    if(callback) {
      if(action==='back'){d.wizard=false;return preview();}
      if(action==='languages')return reply('Выберите язык редактирования. Фото и номер общие для всех языков.',
        ...Object.entries(languages).map(([k,v])=>[b(v,'lang',k)]),back());
      if(action==='lang'&&has(languages,arg)){d.lang=arg;return preview();}
      if(action==='edit'&&has(fields,arg))return prompt(arg);
      if(action==='photos'){
        const rows=[[b(p.photo||d.bytes?'Заменить фото':'Добавить фото','edit','photo')]];
        if(p.photo||d.bytes)rows.push([b('Посмотреть','view'),b('Убрать фото','unphoto')]);
        return reply('📷 Фотография для списка и профиля',...rows,back());
      }
      if(action==='view'){
        try {return await showPhoto(chat,d.bytes||await readFile(ministers.preview(p)));}
        catch {return reply('Не удалось показать фото. Можно загрузить новое.',back());}
      }
      if(action==='unphoto'){d.bytes=null;p.photo='';delete p.fileId;p.fields.photo={};d.dirty=true;return preview();}
      if(action==='skip'&&d.wizard&&['bio','position','photo'].includes(d.wait))return advance();
      if(action==='clear' && ['bio','short'].includes(arg) && d.wait===arg){change(arg,'');return preview();}
      if(action==='remove'&&!d.add){
        d.key=nonce();d.wait='confirm';
        return reply('Удалить «'+ministers.find(p.id).name+'» из списка и закрыть страницу профиля? Если есть ссылки на этот профиль, они исчезнут.',
          [b('Да, удалить','delete'),b('Нет, назад','back')]);
      }
      if((action==='save'&&d.dirty&&!d.wait)||(action==='delete'&&d.wait==='confirm'&&!d.add)){
        const remove=action==='delete';
        if(!remove&&(!p.name||!p.role))return preview('Сначала укажите имя и должность на русском.');
        let saved;
        try { saved=await ministers.commit(d,remove); }
        catch {return preview('Не удалось записать изменения. Черновик сохранён в боте.');}
        drafts.delete(id);
        if(!saved)return invalid();
        return reply(remove?'Карточка удалена.':'✅ Изменения сохранены. Обновите страницу сайта.',
          [button('💾 Сохранить резервную копию','m:backup')],[button('👥 К списку','m:list:'+Math.floor((d.position-1)/8)),home]);
      }
      return invalid();
    }
    if(d.wait==='photo') {
      const photo=message.photo?.at(-1);
      if(!photo||photo.file_size>6291456)return prompt('photo');
      try { d.bytes=await download(photo.file_id);d.fileId=photo.file_id; }
      catch {return reply('Не удалось получить фото. Пришлите его ещё раз как обычную фотографию до 6 МБ.',back());}
      p.fields.photo={};d.dirty=true;
    } else if(d.wait==='position'){
      if(!/^[1-9]\d*$/.test(text)||Number(text)>people.length+Number(d.add))return prompt('position');
      d.position=Number(text);d.dirty=true;
    } else if(has(limits,d.wait)){
      if(!text||text.length>limits[d.wait]||(d.wait!=='bio'&&/[\r\n]/.test(text)))return prompt(d.wait);
      change(d.wait,text);
    } else return preview();
    return advance();
  };
}

export async function fetchPhoto(token,path) {
  if(!/^photos\/[\w-]+\.jpe?g$/i.test(path)) throw Error('Неверный формат');
  const response=await fetch('https://api.telegram.org/file/bot'+token+'/'+path,{signal:AbortSignal.timeout(20000),redirect:'error'});
  if(!response.ok)throw Error('Ошибка загрузки');
  let size=0;
  const chunks=[];
  for await(const chunk of response.body) {
    size+=chunk.length;
    if(size>6291456)throw Error('Фото слишком большое');
    chunks.push(chunk);
  }
  const bytes=Buffer.concat(chunks);
  if(bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes.at(-2)!==255||bytes.at(-1)!==217)throw Error('Нужен JPEG');
  return bytes;
}
