import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createBot} from './bot.mjs';
import {openMinisters} from './ministers.mjs';

const root=process.env.TEST_SITE_ROOT || fileURLToPath(new URL('../',import.meta.url));
test('Private Telegram menu, publishing, ordering, photos, translations and deletion',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'brama-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const ministers=await openMinisters(root,dir,'test-only');
  const html=await readFile(join(root,'ministry/index.html'),'utf8');
  const grid=()=>ministers.render('/ministry/index.html',html);
  const profile=id=>ministers.render('/ministry/people/'+id+'/index.html','');
  const size=ministers.all().length;
  assert(size>0);
  for(const p of ministers.all()){
    assert(grid().includes('people/'+p.id+'/index.html'));
    assert(profile(p.id).includes('profile-name'));
    if(p.photo)await readFile(ministers.preview(p));
  }
  let last,n=0;
  const bytes=await readFile(ministers.preview(ministers.all().find(p=>p.photo)));
  const handle=createBot({ministers,call:async(method,arg)=>{if(method==='sendMessage')last=arg;},
    admins:new Set(['1']),download:async()=>bytes,showPhoto:async(_,content)=>assert.deepEqual(content,bytes)});
  async function send(text,data,user=1,type='private',photo){
    const from={id:user},message={from,chat:{type,id:user},text,photo};
    await handle({update_id:++n,...(data?{callback_query:{data,message,id:String(n),from}}:{message})});
  }
  function key(label){
    const b=last.reply_markup.inline_keyboard.flat().find(b=>b.text.includes(label));
    assert(b,label+' in '+last.text.slice(0,120));
    assert(Buffer.byteLength(b.callback_data)<=64);
    return b.callback_data;
  }
  const tap=label=>send(null,key(label));
  await send('/ministers',null,2);await send('/ministers',null,1,'group');assert(!last);
  await send('/start');assert(last.reply_markup.keyboard.flat().includes('👥 Служители'));
  await send('📢 Объявления');assert(last.reply_markup.keyboard.flat().includes('Создать объявление'));
  await send('📅 Календарь');assert(last.reply_markup.keyboard.flat().includes('Создать событие'));
  await send('/ministers');await tap('Дальше');await tap('Назад');
  await tap('Добавить служителя');await send('Тест Тестов');await send('Роль');await send('Текст\n</script><img src=x>');
  await send(null,null,1,'private',[{file_id:'photo'}]);
  await send('0');assert(last.text.includes('Введите место'));await send('2');
  assert.equal(ministers.all().length,size);
  const old=key('Сохранить');await tap('Сохранить');
  const p=ministers.all()[1];assert.equal(p.name,'Тест Тестов');assert.equal(ministers.all().length,size+1);
  const backup=ministers.backup();
  assert.throws(()=>ministers.unpack(Buffer.from(backup.toString().replace('Тест','Oops'))));
  assert(grid().includes(p.photo));assert(profile(p.id).includes(p.photo));assert(!profile(p.id).includes('</script><img src=x>'));
  assert.deepEqual(await readFile(ministers.image(p.photo)),bytes);
  await send(null,old);assert.equal(ministers.all().length,size+1);
  await send('/ministers');await tap('Тест Тестов');await tap('Фото');await tap('Посмотреть');await tap('Убрать фото');
  await tap('Позиция');await send('1');await tap('Должность');await send('Диакон');
  await tap('Русский');await tap('Polski');await tap('Обо мне');await send('Opis');await tap('Сохранить');
  assert(!ministers.image(p.photo));assert(profile(p.id).includes('Opis'));assert(grid().includes('Диакон'));
  assert.equal((await openMinisters(root,dir)).all()[0].id,p.id);
  await send('/ministers');await tap('Тест Тестов');await tap('Удалить служителя');await tap('Нет, назад');
  assert(ministers.find(p.id));await tap('Удалить служителя');await tap('Да, удалить');
  assert.equal(profile(p.id),null);assert(!grid().includes(p.id));assert.equal(ministers.all().length,size);
  await send('/ministers');await tap('1. ');await tap('Имя и фамилия');await send('Новое имя');await tap('Сохранить');
  assert(profile(ministers.all()[0].id).includes('Новое имя'));assert(grid().includes('Новое имя'));
  assert.equal(await ministers.commit({revision:0}),false);
  assert(await ministers.restore(ministers.unpack(backup),ministers.revision(),async()=>bytes));
  assert.equal(ministers.all()[1].name,'Тест Тестов');
  assert(ministers.image(ministers.all()[1].photo));
});
