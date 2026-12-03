import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pollTelegram } from './bot.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.env.PORT ?? 3000);
const storage = resolve(process.env.NEWS_DATA_FILE ?? resolve(root, 'news-server/data/news.json'));
let articles = [];
try {
  articles = JSON.parse(await readFile(storage, 'utf8'));
  if (!Array.isArray(articles)) throw new Error('В файле новостей ожидался список.');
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

const store = {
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

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
};
const page = /^\/(?:index\.html|(?:about|watch|ministry|beliefs|give|prayer)\/(?:index\.html)?)?$/;
const asset = /^\/assets\/(?:css|js|images)\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/;

createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  try {
    let path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/api/news') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      }).end(req.method === 'HEAD' ? undefined : JSON.stringify(store.all()));
      return;
    }
    if (!page.test(path) && !asset.test(path)) {
      res.writeHead(404).end();
      return;
    }
    if (path.endsWith('/')) path += 'index.html';
    const file = resolve(root, '.' + path);
    const type = mime[extname(file).toLowerCase()];
    const info = await stat(file);
    if (!type || !info.isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': info.size,
      'Cache-Control': path.endsWith('.html') ? 'no-cache' : 'public, max-age=300',
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch (error) {
    if (res.headersSent) res.destroy();
    else res.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
}).listen(port, process.env.HOST ?? '127.0.0.1', () => {
  console.log(`Сайт запущен, порт ${port}.`);
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const admins = new Set((process.env.TELEGRAM_ADMIN_IDS ?? '').split(',').map(id => id.trim()).filter(id => /^\d+$/.test(id)));
  if (token) void pollTelegram({ token, admins, store });
});
