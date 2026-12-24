import {ministerMenu, fetchPhoto} from './minister-menu.mjs';
import { setTimeout as delay } from 'node:timers/promises';

const create = 'Создать объявление';
const list = 'Удалить объявление';
const cancel = 'Отмена';
const addEvent = 'Создать событие';
const removeEvent = 'Удалить событие';
const announcements='📢 Объявления', calendar='📅 Календарь', team='👥 Служители', main='🏠 Главное меню';
const keyboard = {keyboard:[[team],[announcements, calendar],[cancel]],resize_keyboard:true};
const section=(add,remove)=>({keyboard:[[add,remove],[main,cancel]],resize_keyboard:true});
const button = (text, callback_data) => ({ text, callback_data });
const inline = (...rows) => ({ inline_keyboard: rows });

export function createBot({ call, admins, store, events, ministers, download, showPhoto, sendBackup, getBackup }) {
  const drafts = new Map();
  const send = (chat_id, text, reply_markup = keyboard) =>
    call('sendMessage', { chat_id, text, reply_markup });

  const edit = ministerMenu({ministers,drafts,send,download,showPhoto,sendBackup,getBackup});
  return async function handle(update) {
    const callback = update.callback_query;
    const message = callback?.message ?? update.message;
    const user = callback?.from ?? message?.from;
    if (message?.chat?.type !== 'private' || !user) return;
    const chat = message.chat.id;
    const id = String(user.id);
    const text = message.text?.trim();
    if (!callback && text === '/id') return send(chat, `Ваш Telegram ID: ${id}`, { remove_keyboard: true });
    if (!admins.has(id)) {
      if (callback) return call('answerCallbackQuery', { callback_query_id: callback.id, text: 'Доступ закрыт.' });
      if (text === '/start') return send(chat, 'Управление сайтом доступно администратору. Команда /id покажет ваш Telegram ID.', { remove_keyboard: true });
      return;
    }

    const welcome=()=>{
      drafts.delete(id);
      return send(chat,'Brama do Nieba · Управление сайтом\nВыберите раздел.');
    };
    if(!callback && [main,'/start','/menu'].includes(text))return welcome();
    if(!callback && [announcements,calendar].includes(text)){
      drafts.delete(id);
      return send(chat,text+' · Выберите действие.',text===calendar?section(addEvent,removeEvent):section(create,list));
    }
    const draft = drafts.get(id);
    if (callback) {
      await call('answerCallbackQuery', { callback_query_id: callback.id });
      if(callback.data==='menu:home')return welcome();
      if(callback.data?.startsWith('m:'))return edit({chat,id,callback,message});
      const [action, key] = (callback.data ?? '').split(':');
      if (action === 'eventPublish' && draft?.stage === 'eventPreview' && draft.key === key) {
        await events.publish({ id:key, ...draft.event });
        drafts.delete(id);
        return send(chat, 'Событие опубликовано в календаре.');
      }
      if (action === 'eventList') return showEvents(chat, Number(key));
      if (action === 'eventRemove') {
        const item = events.all().find(e => e.id === key);
        if (!item) return send(chat, 'Событие уже удалено.');
        return send(chat, `Удалить «${item.title}» (${displayDate(item)} ${item.time})?`,
          inline([button('Да, удалить', 'eventDelete:' + key), button('К списку', 'eventList:0')]));
      }
      if (action === 'eventDelete') {
        const removed = await events.remove(key);
        return send(chat, removed ? 'Событие удалено из календаря.' : 'Событие уже удалено.');
      }
      if (action === 'publish' && draft?.stage === 'preview' && draft.key === key) {
        await store.publish({ id: key, title: draft.title, description: draft.description });
        drafts.delete(id);
        return send(chat, 'Объявление опубликовано на сайте.');
      }
      if (action === 'cancel' && draft?.key === key) {
        drafts.delete(id);
        return send(chat, 'Черновик отменён.');
      }
      if (action === 'list') return showList(chat, Number(key));
      if (action === 'remove') {
        const article = store.all().find(item => item.id === key);
        if (!article) return send(chat, 'Объявление уже удалено.');
        return send(chat, `Удалить «${article.title}»?`, inline(
          [button('Да, удалить', `delete:${key}`), button('К списку', 'list:0')],
        ));
      }
      if (action === 'delete') {
        const removed = await store.remove(key);
        return send(chat, removed ? 'Объявление удалено с сайта.' : 'Объявление уже удалено.');
      }
      return send(chat, 'Эта кнопка устарела. Начните заново из меню.');
    }


    if (text === cancel || text === '/cancel') {
      drafts.delete(id);
      return send(chat, 'Текущее действие отменено.');
    }
    if(text===team || text==='/ministers')return edit({chat,id,text,message});
    if (text === addEvent || text === '/event') {
      drafts.set(id, { stage:'eventTitle', key:String(update.update_id), event:{} });
      return send(chat, 'Введите название события (до 120 символов).');
    }
    if (text === removeEvent || text === '/events') return showEvents(chat, 0);
    if (text === list) return showList(chat, 0);
    if (text === create) {
      drafts.set(id, { stage: 'title', key: String(update.update_id) });
      return send(chat, 'Напишите заголовок объявления (до 120 символов).');
    }
    if (draft?.stage==='minister')return edit({chat,id,text,message});
    if (!draft) return send(chat, 'Выберите действие в меню.');
    if (draft.stage === 'eventTitle') {
      if (!text || text.length > 120) return send(chat, 'Введите название длиной до 120 символов.');
      draft.event.title = text;
      draft.stage = 'eventDate';
      return send(chat, 'Введите дату в формате ДД.ММ.ГГГГ, например 24.12.2026.');
    }
    if (draft.stage === 'eventDate') {
      const match = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(text);
      const iso = match && [match[3], match[2].padStart(2,'0'), match[1].padStart(2,'0')].join('-');
      const date = new Date(iso + 'T12:00Z');
      if (!iso || !Number.isFinite(+date) || date.toISOString().slice(0,10) !== iso ||
          iso < new Intl.DateTimeFormat('sv-SE',{ timeZone:'Europe/Warsaw' }).format(new Date()))
        return send(chat, 'Укажите существующую дату с сегодняшнего дня в формате ДД.ММ.ГГГГ.');
      draft.event.date = iso;
      draft.stage = 'eventTime';
      return send(chat, 'Во сколько начало? Укажите время по Варшаве в формате ЧЧ:ММ.');
    }
    if (draft.stage === 'eventTime') {
      if (!/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(text)) return send(chat, 'Введите время, например 18:30.');
      draft.event.time = text.padStart(5,'0');
      draft.stage = 'eventPlace';
      return send(chat, 'Где пройдёт встреча? Введите место или отправьте «-» для адреса церкви.');
    }
    if (draft.stage === 'eventPlace') {
      if (!text || text.length > 240) return send(chat, 'Введите место длиной до 240 символов.');
      draft.event.place = text === '-' ? 'Poznań, ul. Eugeniusza Paukszty 1' : text;
      draft.stage = 'eventBody';
      return send(chat, 'Введите описание до 3000 символов или «-», чтобы пропустить.');
    }
    if (draft.stage === 'eventBody') {
      if (!text || text.length > 3000) return send(chat, 'Введите описание длиной до 3000 символов.');
      const e = draft.event;
      e.description = text === '-' ? '' : text;
      draft.stage = 'eventPreview';
      return send(chat, ['Предпросмотр события',e.title,displayDate(e)+' · '+e.time+' (Варшава)',e.place,e.description].join('\n\n'),
        inline([button('Опубликовать','eventPublish:'+draft.key),button(cancel,'cancel:'+draft.key)]));
    }
    if (draft.stage === 'title') {
      if (!text || text.length > 120) return send(chat, 'Введите заголовок длиной от 1 до 120 символов.');
      drafts.set(id, { ...draft, title: text, stage: 'description' });
      return send(chat, 'Напишите описание (до 3000 символов).');
    }
    if (draft.stage === 'description') {
      if (!text || text.length > 3000) return send(chat, 'Введите описание длиной от 1 до 3000 символов.');
      drafts.set(id, { ...draft, description: text, stage: 'preview' });
      return send(chat, `Предпросмотр\n\n${draft.title}\n\n${text}`, inline(
        [button('Опубликовать', `publish:${draft.key}`), button(cancel, `cancel:${draft.key}`)],
      ));
    }
    return send(chat, 'Чтобы опубликовать черновик, нажмите кнопку под предпросмотром.');
  };

  function displayDate(e) { return e.date.split('-').reverse().join('.'); }
  function showEvents(chat, page) {
    const items = [...events.all()].sort((a,b) => (a.date+a.time).localeCompare(b.date+b.time));
    if (!items.length) return send(chat, 'В календаре пока нет добавленных событий.');
    const current = Math.max(0, Math.min(Number.isInteger(page) ? page : 0, Math.floor((items.length-1)/8)));
    const rows = items.slice(current*8,current*8+8).map(e =>
      [button(displayDate(e)+' '+e.time+' · '+Array.from(e.title).slice(0,32).join(''), 'eventRemove:'+e.id)]);
    const nav = [];
    if (current) nav.push(button('Назад','eventList:'+(current-1)));
    if ((current+1)*8 < items.length) nav.push(button('Дальше','eventList:'+(current+1)));
    if (nav.length) rows.push(nav);
    return send(chat,'Выберите событие для удаления.',inline(...rows));
  }

  function showList(chat, page) {
    const articles = store.all();
    if (!articles.length) return send(chat, 'Опубликованных объявлений пока нет.');
    const pageSize = 8;
    const last = Math.ceil(articles.length / pageSize) - 1;
    const current = Math.max(0, Math.min(Number.isInteger(page) ? page : 0, last));
    const rows = articles.slice(current * pageSize, (current + 1) * pageSize)
      .map(article => [button(Array.from(article.title).slice(0, 40).join(''), `remove:${article.id}`)]);
    const navigation = [];
    if (current > 0) navigation.push(button('← Назад', `list:${current - 1}`));
    if (current < last) navigation.push(button('Дальше →', `list:${current + 1}`));
    if (navigation.length) rows.push(navigation);
    return send(chat, 'Выберите объявление для удаления.', inline(...rows));
  }
}

export async function pollTelegram({ token, admins, store, events, ministers }) {
  async function call(method, params) {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(method === 'getUpdates' ? 35000 : 10000),
    }).catch(() => { throw new Error(`Telegram ${method}: ошибка соединения`); });
    const data = await response.json();
    if (!data.ok) throw new Error(`Telegram ${method}: код ${data.error_code ?? response.status}`);
    return data.result;
  }

  const download=async file_id=>{
    const file=await call('getFile',{file_id});
    return fetchPhoto(token,file.file_path);
  };
  const showPhoto=async (chat,bytes)=>{
    const form=new FormData();
    form.set('chat_id',String(chat));
    form.set('photo',new Blob([bytes]),'photo.jpg');
    const res=await fetch('https://api.telegram.org/bot'+token+'/sendPhoto',{method:'POST',body:form,signal:AbortSignal.timeout(20000)});
    if(!res.ok || !(await res.json()).ok)throw Error('Фото недоступно');
  };
  const sendBackup=async(chat,bytes)=>{
    const form=new FormData();
    form.set('chat_id',String(chat));
    form.set('document',new Blob([bytes],{type:'application/json'}),'ministers-'+Date.now()+'.json');
    form.set('caption','Копия служителей. Для восстановления отправьте её этому же боту через «Служители → Восстановить». Храните файл в личном чате.');
    const res=await fetch('https://api.telegram.org/bot'+token+'/sendDocument',{method:'POST',body:form,signal:AbortSignal.timeout(20000)});
    if(!res.ok || !(await res.json()).ok)throw Error('Не удалось отправить копию');
  };
  const getBackup=async file_id=>{
    const file=await call('getFile',{file_id});
    if(!/^documents\/[\w.-]+$/.test(file.file_path)||!(file.file_size<=2000000))throw Error('Неверный файл');
    const res=await fetch('https://api.telegram.org/file/bot'+token+'/'+file.file_path,{signal:AbortSignal.timeout(20000),redirect:'error'});
    if(!res.ok)throw Error('Ошибка загрузки');
    return Buffer.from(await res.arrayBuffer());
  };
  const handle = createBot({ call, admins, store, events, ministers, download, showPhoto, sendBackup, getBackup });
  let offset = 0;
  while (true) {
    try {
      const updates = await call('getUpdates', {
        offset, timeout: 25, allowed_updates: ['message', 'callback_query'],
      });
      for (const update of updates) {
        await handle(update).catch(error => console.error(error.message));
        offset = update.update_id + 1;
      }
    } catch (error) {
      console.error(error.message);
      await delay(5000);
    }
  }
}
