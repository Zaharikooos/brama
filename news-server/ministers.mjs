import { createHmac, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

const encode = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const grid = /(<div class="ministers-grid">)([\s\S]*?)(\s*<\/div>\s*<section class="home-groups")/;
const cards = /<div class="minister-card">[\s\S]*?<\/a>\s*<\/div>\s*<\/div>/g;
const about = /(<div class="department-article profile-about"[^>]*>\s*<h2[^>]*>.*?<\/h2>)[\s\S]*?(<\/div>)/;
const tag = (html, cls) => html.match(new RegExp('class="'+cls+'"[^>]*>([^<]*)<'))?.[1] || '';
const alias = id => id === 'vika' ? 'viktoria-tribushnaya' : id;
const photoRoute = '/media/ministers/';
const initials = name => encode(name.split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join('').toUpperCase());

export async function openMinisters(root, dir, token) {
  const page = path => readFile(join(root,path,'index.html'),'utf8');
  const ministry = await page('ministry');
  const templates = new Map();
  const original = [];
  for (const card of ministry.match(grid)[2].match(cards)) {
    const id = card.match(/href="people\/([a-z-]+)\//)[1];
    const profile = await page('ministry/people/'+id);
    const name = tag(card,'minister-name');
    const role = tag(card,'minister-role');
    const bio = [...profile.match(about)[0].matchAll(/<p class="section-body"[^>]*>(.*?)<\/p>/g)].map(m=>m[1]).join('\n\n');
    const photo = card.match(/<img src="\.\.([^"]+)"/)?.[1] || '';
    if (!name || !role || templates.has(id)) throw Error('Проверьте карточку '+id);
    templates.set(id,{card,profile});
    original.push({id,name,role,bio,short:tag(card,'minister-bio'),photo,fields:{}});
  }
  if (original.length !== ministry.match(grid)[2].split('class="minister-card"').length-1) throw Error('Не все карточки распознаны');
  const file = join(dir,'ministers.json');
  let state = {revision:0,items:original};
  try { state = JSON.parse(await readFile(file,'utf8')); }
  catch(e) { if(e.code !== 'ENOENT') throw e; }
  if (!Array.isArray(state.items) || !Number.isInteger(state.revision)) throw Error('Неверный формат ministers.json');
  const find = id => state.items.find(p=>p.id===alias(id));
  const owned = path => /^\/media\/ministers\/[a-f0-9-]{36}\.jpg$/.test(path);
  const local = path => join(dir,path.slice(photoRoute.length));
  let busy = false;
  async function commit(draft, remove=false) {
    if (busy || draft.revision!==state.revision) return false;
    busy = true;
    try {
      const p = structuredClone(draft.item);
      const old = find(p.id);
      if ((!old && (!draft.add || remove)) || (old && draft.add)) return false;
      const items = state.items.filter(x=>x.id!==p.id);
      await mkdir(dir,{recursive:true,mode:0o700});
      if (!remove) {
        if (!p.name || !p.role || !Number.isInteger(draft.position) || draft.position<1 || draft.position>items.length+1) throw Error('Неверная карточка');
        if (draft.bytes) {
          p.fileId = draft.fileId;
          p.photo = photoRoute+randomUUID()+'.jpg';
          await writeFile(local(p.photo),draft.bytes,{flag:'wx',mode:0o600});
        }
        items.splice(draft.position-1,0,p);
      }
      const next = {revision:state.revision+1,items};
      await writeFile(file+'.tmp',JSON.stringify(next,null,2),{mode:0o600});
      await rename(file+'.tmp',file);
      state = next;
      if (owned(old?.photo) && (remove || old.photo!==p.photo))
        await rm(local(old.photo),{force:true}).catch(()=>console.warn('Не удалось очистить старое фото'));
      return true;
    } finally { busy=false; }
  }

  // Backups are accepted only from the same bot. Keep Telegram file IDs private.
  function sign(body) {
    return createHmac('sha256',token).update('brama-ministers-v1\n'+body).digest('hex');
  }
  function backup() {
    const body=JSON.stringify(state.items);
    return Buffer.from(JSON.stringify({body,signature:sign(body)}));
  }
  function unpack(bytes) {
    const {body,signature}=JSON.parse(bytes.toString('utf8'));
    if(sign(body)!==signature) throw Error('Неверная копия');
    return JSON.parse(body);
  }
  async function restore(items,revision,download) {
    if(busy || state.revision!==revision) return false;
    busy=true;
    try {
      await mkdir(dir,{recursive:true,mode:0o700});
      for (const p of items) {
        if(!owned(p.photo))continue;
        const bytes=await download(p.fileId);
        p.photo=photoRoute+randomUUID()+'.jpg';
        await writeFile(local(p.photo),bytes,{flag:'wx',mode:0o600});
      }
      const next={revision:revision+1,items};
      await writeFile(file+'.tmp',JSON.stringify(next,null,2),{mode:0o600});
      await rename(file+'.tmp',file);
      const old=state.items;
      state=next;
      for(const p of old) if(owned(p.photo))await rm(local(p.photo),{force:true}).catch(()=>{});
      return true;
    } finally {busy=false;}
  }

  function render(path, html) {
    const dict = {};
    function field(p, key, element, attrs='') {
      const id = 'cms_'+p.id+'_'+key;
      const base = templates.get(p.id);
      const values = p.fields[key] || {};
      const source = key==='bio' ? base?.profile.match(about)?.[0] : base?.card;
      const keys = key==='bio' ? [...(source||'').matchAll(/<p class="section-body" data-i18n="([^"]+)"/g)].map(m=>m[1]) :
        [source?.match(new RegExp('class="minister-'+(key==='short'?'bio':key)+'"[^>]*data-i18n="([^"]+)"'))?.[1]].filter(Boolean);
      dict[id] = {ru:p[key], ...values, fallback:values.edited ? [] : keys};
      return '<'+element+' '+attrs+' data-i18n="'+id+'">'+encode(p[key])+'</'+element+'>';
    }
    const changed = (p,k) => Object.hasOwn(p.fields,k);
    function picture(p,large=false) {
      if (!p.photo) return '<div class="'+(large?'profile-photo-placeholder':'minister-img')+' minister-placeholder" aria-hidden="true">'+initials(p.name)+'</div>';
      const img = '<img '+(large?'class="profile-banner" ':'loading="lazy" ')+'src="'+encode(p.photo)+'" alt="" decoding="async" style="object-position:50% 30%">';
      return large ? img : '<div class="minister-img">'+img+'</div>';
    }
    function card(p) {
      const url='people/'+p.id+'/index.html';
      const source=templates.get(p.id)?.card;
      const part=(key,cls)=> source && !changed(p,key) ? source.match(new RegExp('<div class="'+cls+'"[^>]*>.*?</div>'))?.[0] || '' :
        field(p,key,'div','class="'+cls+'"');
      const photo=source && !changed(p,'photo') && (p.photo || !changed(p,'name')) ?
        source.match(/<div class="minister-img[^"]*"[^>]*>.*?<\/div>/)[0] : picture(p);
      return '<div class="minister-card">'+photo+'<div class="minister-info">'+part('role','minister-role')+
        part('name','minister-name')+(p.short||changed(p,'short')?part('short','minister-bio'):'')+
        '<a class="btn-ghost minister-more" href="'+url+'" data-page="'+url+'" data-i18n="profile_more">Обо мне</a></div></div>';
    }
    if(path==='/ministry/index.html') {
      html=html.replace(grid,(_,open,body,close)=>open+state.items.map(card).join('\n')+close);
      html=html.replace(cards,c=>{
        if(!c.includes('data-i18n="home_group_')) return c;
        const id=c.match(/href="people\/([a-z-]+)\//)?.[1];
        const p=find(id);
        if(!p) return '';
        return changed(p,'photo')?c.replace(/<div class="minister-img[^"]*"[^>]*>.*?<\/div>/,()=>picture(p)):c;
      });
    } else if(path.startsWith('/ministry/people/')) {
      const p=find(path.split('/')[3]);
      if (!p) return null;
      const base=templates.get(p.id);
      html=(base || templates.get('roman-linyuk')).profile;
      if (!base || changed(p,'name')) {
        const name=field(p,'name','h1','class="section-title" id="profile-name"');
        html=html.replace(/<title[^>]*>.*?<\/title>/,()=>'<title data-i18n-title="cms_'+p.id+'_name">'+encode(p.name)+' | Brama do Nieba</title>')
          .replace(/<h1 [^>]*id="profile-name"[^>]*>.*?<\/h1>/,()=>name);
      }
      if (!base || changed(p,'photo') || (!p.photo && changed(p,'name')))
        html=html.replace(/(<article class="profile-portfolio">)[\s\S]*?(<div class="profile-content">)/,(_,a,b)=>a+picture(p,true)+b);
      if (!base || changed(p,'role')) {
        const role=field(p,'role','li');
        if (html.includes('class="profile-roles"')) html=html.replace(/(<ul class="profile-roles">\s*)<li[^>]*>.*?<\/li>/,(_,a)=>a+role);
        else html=html.replace('</header>',()=>'<ul class="profile-roles">'+role+'</ul></header>');
      }
      if (base && p.bio===original.find(x=>x.id===p.id)?.role && changed(p,'role') && !changed(p,'bio'))
        html=html.replace(about,()=> '');
      if (!base || changed(p,'bio')) html=html.replace(about,(_,a,b)=>a+field(p,'bio','p','class="section-body" style="white-space:pre-line"')+b);
    } else if (html.includes('people/')) {
      html=html.replace(/<a [^>]*href="[^"]*people\/([a-z-]+)\/index.html"[^>]*>[^<]*<\/a>/g,(link,id)=>{
        const p=find(id);
        if(!p) return '';
        if(!changed(p,'name')) return link;
        return field(p,'name','a',link.slice(3,link.indexOf('>')).replace(/ data-i18n="[^"]+"/,''));
      });
    }
    if(Object.keys(dict).length) html=html.replace('</head>',()=>'<script type="application/json" id="minister-labels">'+JSON.stringify(dict).replaceAll('<','\\u003c')+'</script></head>');
    return html;
  }
  return {all:()=>state.items,revision:()=>state.revision,find,commit,render,backup,unpack,restore,
    image:path=>owned(path) && state.items.some(x=>x.photo===path)?local(path):null,
    preview:p=>owned(p.photo)?local(p.photo):p.photo?join(root,p.photo):null};
}
