import { randomUUID } from 'node:crypto';
import { link, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const maxBytes = 16_384;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function sponsorshipHandler({ siteRoot, inbox, notify }) {
  return requestHandler(inbox, notify, async clean => {
    const profile = clean('profile');
    const message = clean('message');
    if (!/^[a-z-]{2,40}$/.test(profile) || !message || message.length > 3000) return;
    const person = await stat(join(siteRoot, 'ministry', 'people', profile, 'index.html'))
      .catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (person?.isFile()) return { profile, message };
  });
}

const homeGroups = new Set(['zakhar', 'roma', 'aleksey', 'masha']);
export function homeGroupRequestHandler({ inbox, notify }) {
  return requestHandler(inbox, notify, clean => {
    const group = clean('group');
    if (homeGroups.has(group)) return { group };
  });
}

export function contactRequestHandler({ inbox, notify }) {
  return requestHandler(inbox, notify, clean => {
    const message = clean('message');
    if (message && message.length <= 1500) return { message };
  });
}

export function prayerRequestHandler({ inbox, notify }) {
  return requestHandler(inbox, notify, clean => {
    const message = clean('message');
    if (clean('consent') === 'yes' && message && message.length <= 1500) return { message, consent: true };
  }, { contactRequired: false });
}

export function partnershipRequestHandler(options) {
  return contactRequestHandler(options);
}

function requestHandler(inbox, notify, requestDetails, { contactRequired = true } = {}) {
  const deliveries = new Map();
  return async function submit(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' }).end();
      return;
    }
    if (req.headers['sec-fetch-site'] === 'cross-site' ||
        req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
      res.writeHead(415).end();
      return;
    }

    let size = 0;
    const chunks = [];
    // Leave the socket open long enough to reply if the body exceeds the limit.
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > maxBytes) {
        req.resume();
        res.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }

    let request;
    try {
      request = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      res.writeHead(400).end();
      return;
    }
    const clean = key => typeof request?.[key] === 'string' ? request[key].trim() : '';
    const id = clean('id');
    const name = clean('name');
    const contact = clean('contact');
    if (!uuid.test(id) || !name || name.length > 100 || (contactRequired && !contact) || contact.length > 160) {
      res.writeHead(400).end();
      return;
    }
    const details = await requestDetails(clean);
    if (!details) {
      res.writeHead(400).end();
      return;
    }

    if (!notify) {
      res.writeHead(503).end();
      return;
    }

    await mkdir(inbox, { recursive: true, mode: 0o700 });
    const destination = join(inbox, id + '.json');
    const temporary = join(inbox, '.' + randomUUID() + '.tmp');
    const submission = { id, name, ...(contactRequired ? { contact } : {}), ...details, receivedAt: new Date().toISOString() };
    try {
      await writeFile(temporary, JSON.stringify(submission, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
      await link(temporary, destination);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    } finally {
      await rm(temporary, { force: true });
    }
    const saved = JSON.parse(await readFile(destination, 'utf8'));
    for (const field of Object.keys(submission).filter(key => key !== 'receivedAt')) {
      if (saved[field] !== submission[field]) {
        res.writeHead(409).end();
        return;
      }
    }

    const marker = join(inbox, id + '.delivered');
    if (!deliveries.has(id)) {
      const delivery = (async () => {
        const sent = await stat(marker).catch(error => {
          if (error.code !== 'ENOENT') throw error;
        });
        if (sent) return;
        await notify(saved);
        await writeFile(marker, '', { mode: 0o600 });
      })().finally(() => deliveries.delete(id));
      deliveries.set(id, delivery);
    }

    try {
      await deliveries.get(id);
      res.writeHead(201).end();
    } catch {
      res.writeHead(503).end();
    }
  };
}
