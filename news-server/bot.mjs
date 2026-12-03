import { setTimeout as delay } from 'node:timers/promises';

const create = 'Создать объявление';
const list = 'Удалить объявление';
const cancel = 'Отмена';
const keyboard = { keyboard: [[create], [list, cancel]], resize_keyboard: true };
const button = (text, callback_data) => ({ text, callback_data });
const inline = (...rows) => ({ inline_keyboard: rows });

export function createBot({ call, admins, store }) {
  const drafts = new Map();
  const send = (chat_id, text, reply_markup = keyboard) =>
    call('sendMessage', { chat_id, text, reply_markup });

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
      if (text === '/start') return send(chat, 'Управление новостями доступно администратору. Команда /id покажет ваш Telegram ID.', { remove_keyboard: true });
      return;
    }

    const draft = drafts.get(id);
    if (callback) {
      await call('answerCallbackQuery', { callback_query_id: callback.id });
      const [action, key] = (callback.data ?? '').split(':');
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

    if (text === '/start') return send(chat, 'Управление новостями церкви. Выберите действие.');
    if (text === cancel || text === '/cancel') {
      drafts.delete(id);
      return send(chat, 'Текущее действие отменено.');
    }
    if (text === list) return showList(chat, 0);
    if (text === create) {
      drafts.set(id, { stage: 'title', key: String(update.update_id) });
      return send(chat, 'Напишите заголовок объявления (до 120 символов).');
    }
    if (!draft) return send(chat, 'Выберите действие в меню.');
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

export async function pollTelegram({ token, admins, store }) {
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

  const handle = createBot({ call, admins, store });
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
