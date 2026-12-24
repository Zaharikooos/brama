import {openMinisters} from './ministers.mjs';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pollTelegram } from './bot.mjs';
import { contactRequestHandler, sponsorshipHandler, homeGroupRequestHandler, prayerRequestHandler, partnershipRequestHandler } from './sponsorship.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.env.PORT ?? 3000);
const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
const inboxChatId = process.env.TELEGRAM_INBOX_CHAT_ID?.trim();
const paymentLink = process.env.DONATION_CHECKOUT_URL?.trim();
const checkout = paymentLink ? new URL(paymentLink) : null;
if (checkout && (checkout.protocol !== 'https:' || checkout.username || checkout.password)) {
  throw new Error('DONATION_CHECKOUT_URL must be an HTTPS checkout link.');
}

function telegramNotification(label) {
  if (!token || !/^-\d+$/.test(inboxChatId ?? '')) return undefined;
  return async ({ id, name, contact, message, profile, group }) => {
    const text = [
      label, `Имя: ${name}`, contact && `Контакт: ${contact}`,
      profile && `Профиль: ${profile}`, group && `Группа: ${group}`,
      message && `\n${message}`, `\nЗаявка: ${id}`,
    ].filter(Boolean).join('\n');
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: inboxChatId, text, link_preview_options: { is_disabled: true }, protect_content: true }),
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok || !(await response.json()).ok) throw new Error('Telegram delivery failed');
  };
}

const receiveSponsorship = sponsorshipHandler({
  siteRoot: root,
  notify: telegramNotification('Предложение о поддержке служителя'),
  inbox: resolve(process.env.SPONSORSHIP_DATA_DIR ?? resolve(root, 'news-server/data/sponsorship')),
});
const receiveHomeGroupRequest = homeGroupRequestHandler({
  notify: telegramNotification('Заявка в домашнюю группу'),
  inbox: resolve(process.env.HOME_GROUP_DATA_DIR ?? resolve(root, 'news-server/data/home-groups')),
});
const receiveContact = contactRequestHandler({
  notify: telegramNotification('Вопрос с сайта'),
  inbox: resolve(process.env.CONTACT_DATA_DIR ?? resolve(root, 'news-server/data/contact')),
});
const receivePrayer = prayerRequestHandler({
  notify: telegramNotification('Молитвенная просьба'),
  inbox: resolve(process.env.PRAYER_DATA_DIR ?? resolve(root, 'news-server/data/prayers')),
});
const receivePartnership = partnershipRequestHandler({
  notify: telegramNotification('Предложение о партнёрстве'),
  inbox: resolve(process.env.PARTNERSHIP_DATA_DIR ?? resolve(root, 'news-server/data/partnership')),
});
const storage = resolve(process.env.NEWS_DATA_FILE ?? resolve(root, 'news-server/data/news.json'));
const eventFile = resolve(process.env.EVENTS_DATA_FILE ?? resolve(dirname(storage), 'events.json'));
if (eventFile === storage) throw new Error('Для новостей и событий нужны разные файлы.');
const store = await openStore(storage);
const events = await openStore(eventFile);
const ministers = await openMinisters(root,resolve(process.env.MINISTERS_DATA_DIR || resolve(dirname(storage),'ministers')),token);

async function openStore(storage) {
  let articles = [];
  try {
    articles = JSON.parse(await readFile(storage, 'utf8'));
    if (!Array.isArray(articles)) throw new Error('В файле ожидался список.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  
  async function save(next) {
    await mkdir(dirname(storage), { recursive: true, mode: 0o700 });
    const temporary = storage + '.tmp';
    await writeFile(temporary, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
    await rename(temporary, storage);
    articles = next;
  }
  
  return {
    all: () => articles,
    async publish(article) {
      if (articles.some(item => item.id === article.id)) return;
      await save([{ ...article, publishedAt: new Date().toISOString() }, ...articles]);
    },
    async remove(id) {
      const next = articles.filter(article => article.id !== id);
      if (next.length === articles.length) return false;
      await save(next);
      return true;
    },
  };
}

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
};
const page = /^\/(?:index\.html|(?:about|watch|ministry|beliefs|give|prayer|privacy)\/(?:index\.html)?|ministry\/(?:people|departments|community)\/[a-z0-9-]+\/(?:index\.html)?)?$/;
const asset = /^\/assets\/(?:css|js|images)\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/;

createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    let path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/api/prayer') {
      await receivePrayer(req, res);
      return;
    }
    if (path === '/api/partnership') {
      await receivePartnership(req, res);
      return;
    }
    if (path === '/api/donation-checkout' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      }).end(JSON.stringify({ url: checkout?.href ?? null }));
      return;
    }
    if (path === '/api/home-group-request') {
      await receiveHomeGroupRequest(req, res);
      return;
    }
    if (path === '/api/contact') {
      await receiveContact(req, res);
      return;
    }
    if (path === '/api/sponsorship') {
      await receiveSponsorship(req, res);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    if (path === '/api/news' || path === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      }).end(req.method === 'HEAD' ? undefined : JSON.stringify((path === '/api/events' ? events : store).all()));
      return;
    }
    const uploaded = ministers.image(path);
    if (!uploaded && !/^\/assets\/images\/community\/[a-zA-Z0-9_-]+\.webp$/.test(path) && !page.test(path) && !asset.test(path) && !/^\/assets\/audio\/(?:help-(?:(?:ding|notification)\.wav|(?:hello|goodbye)\.mp3)|prayer-kyrie\.wav)$/.test(path)) {
      res.writeHead(404).end();
      return;
    }
    if (path.endsWith('/')) path += 'index.html';
    const file = uploaded || resolve(root, '.' + path);
    if(path.endsWith('.html')) {
      const profile=/^\/ministry\/people\/[a-z0-9-]+\/index\.html$/.test(path);
      const html=ministers.render(path,profile?'':await readFile(file,'utf8'));
      if(html===null){res.writeHead(404).end();return;}
      res.writeHead(200,{'Content-Type':mime['.html'],'Cache-Control':'no-store','Content-Length':Buffer.byteLength(html)});
      res.end(req.method==='HEAD'?undefined:html);
      return;
    }
    const type = mime[extname(file).toLowerCase()];
    const info = await stat(file);
    if (!type || !info.isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': info.size,
      'Cache-Control': uploaded ? 'no-store' : 'public, max-age=300',
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch (error) {
    if (res.headersSent) res.destroy();
    else res.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
}).listen(port, process.env.HOST ?? '127.0.0.1', () => {
  console.log(`Сайт запущен, порт ${port}.`);
  const admins = new Set((process.env.TELEGRAM_ADMIN_IDS ?? '').split(',').map(id => id.trim()).filter(id => /^\d+$/.test(id)));
  if (token) void pollTelegram({ token, admins, store, events, ministers });
});
