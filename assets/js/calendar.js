(() => {
  const section = document.getElementById('church-schedule');
  const el = key => document.getElementById('cal-' + key);
  const copy = {
    ru:['Жизнь церкви','Календарь','событий','Список','Месяц','Предыдущий месяц','Следующий месяц','Закрыть','Прошедшие встречи','Выберите день с событием','Добавить в календарь','В этом месяце больше нет встреч.','Не удалось обновить календарь. Показываем доступное расписание.','Общение, прославление, проповедь и молитва.','Время по Варшаве'],
    pl:['Życie kościoła','Kalendarz','wydarzeń','Lista','Miesiąc','Poprzedni miesiąc','Następny miesiąc','Zamknij','Minione spotkania','Wybierz dzień z wydarzeniem','Dodaj do kalendarza','W tym miesiącu nie ma już spotkań.','Nie udało się odświeżyć kalendarza. Wyświetlamy dostępne dane.','Rozmowy, uwielbienie, kazanie i modlitwa.','Czas warszawski'],
    uk:['Життя церкви','Календар','подій','Список','Місяць','Попередній місяць','Наступний місяць','Закрити','Минулі зустрічі','Виберіть день із подією','Додати до календаря','Цього місяця більше немає зустрічей.','Не вдалося оновити календар. Показуємо доступний розклад.','Спілкування, прославлення, проповідь і молитва.','Час за Варшавою'],
    en:['Church life','Event','calendar','List','Month','Previous month','Next month','Close','Past events','Select a day with an event','Add to calendar','No more events this month.','Calendar refresh failed. Showing the available schedule.','Fellowship, worship, a sermon and prayer.','Warsaw time'],
    be:['Жыццё царквы','Каляндар','падзей','Спіс','Месяц','Папярэдні месяц','Наступны месяц','Закрыць','Мінулыя сустрэчы','Выберыце дзень з падзеяй','Дадаць у каляндар','У гэтым месяцы больш няма сустрэч.','Не ўдалося абнавіць каляндар. Паказваем даступны расклад.','Зносіны, праслаўленне, пропаведзь і малітва.','Час у Варшаве']
  };
  const zone = 'Europe/Warsaw';
  const dateNow = () => new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(new Date());
  let today = dateNow(), month = new Date(today.slice(0,7)+'-01T12:00Z');
  let records = [], grid = false, selected, lang, t;
  const format = (iso,opts) => new Date(iso+'T12:00Z').toLocaleDateString(lang,{timeZone:'UTC',...opts});
  const short = iso => format(iso,{day:'numeric',month:'long'});
  const node = (tag,cls,text) => {
    const n=document.createElement(tag);
    if(cls) n.className=cls;
    if(text!==undefined) n.textContent=text;
    return n;
  };
  function picture(e) {
    const name=e.regular?'vos':/молит|prayer|modlit/i.test(e.title)?'mol':/хвал|прослав|worship|uwielb/i.test(e.title)?'worsh':'slide1';
    return 'assets/images/history-'+name+'.jpg';
  }
  function row(e) {
    const b=node('button','row');
    const d=node('span','date',Number(e.date.slice(-2)));
    d.append(node('small','',format(e.date,{weekday:'short'})));
    const photo=node('img'); photo.src=picture(e); photo.alt=''; photo.loading='lazy';
    const info=node('span');
    info.append(node('b','',e.title),node('span','meta',[short(e.date),e.time,e.place].join(' · ')));
    b.append(d,photo,info);
    b.insertAdjacentHTML('beforeend','<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>');
    b.onclick=()=>openEvent(e);
    return b;
  }
  function render() {
    lang=document.documentElement.lang;
    t=copy[lang] || copy.ru;
    section.querySelectorAll('[data-cal]').forEach(n=>n.textContent=t[n.dataset.cal]);
    const heading=section.querySelector('h2');
    heading.replaceChildren(t[1]+' ',node('em','',t[2]));
    ['prev','next','close'].forEach((key,i)=>el(key).setAttribute('aria-label',t[5+i]));
    el('warning').textContent=t[12];
    el('grid').setAttribute('aria-pressed',grid);
    el('list').setAttribute('aria-pressed',!grid);
    const prefix=month.toISOString().slice(0,7);
    const label=format(prefix+'-01',{month:'long',year:'numeric'}).replace(/ г\.?$/,'');
    el('month').textContent=label[0].toUpperCase()+label.slice(1);
    const events=records.filter(e=>e.date.startsWith(prefix+'-'));
    const days=new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()+1,0)).getUTCDate();
    const offset=(month.getUTCDay()+6)%7;
    const iso=n=>prefix+'-'+String(n).padStart(2,'0');
    for(let n=7-offset;n<=days;n+=7) {
      events.push({id:'sunday-'+iso(n),regular:true,date:iso(n),time:'16:00',
        title:translations[lang].sundays_home_label,place:'Poznań, ul. Eugeniusza Paukszty 1',description:t[13]});
    }
    events.sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
    const root=el('agenda');
    root.replaceChildren();
    if(!grid){
      const past=events.filter(e=>e.date<today), future=events.filter(e=>e.date>=today);
      if(prefix<today.slice(0,7)){root.append(...events.map(row));return;}
      if(!future.length) root.append(node('p','',t[11]));
      root.append(...future.map(row));
      if(past.length){
        const details=node('details');
        details.append(node('summary','',t[8]),...past.map(row));
        root.append(details);
      }
      return;
    }
    const cells=node('div','grid'), selection=node('div','selection note',t[9]);
    for(let i=1;i<=7;i++) cells.append(node('span','',format('2024-01-0'+i,{weekday:'short'})));
    for(let i=0;i<offset;i++) cells.append(node('i'));
    for(let i=1;i<=days;i++){
      const date=iso(i), matches=events.filter(e=>e.date===date);
      const b=node('button','day'+(date===today?' today':''),i);
      b.disabled=!matches.length;
      b.setAttribute('aria-label',[short(date),...matches.map(e=>e.time+' '+e.title)].join(' '));
      for(const e of matches) b.append(node('small','',e.time+' '+e.title));
      b.onclick=()=>{
        if(matches.length===1) return openEvent(matches[0]);
        selection.replaceChildren(...matches.map(row));
        selection.scrollIntoView({block:'nearest'});
      };
      cells.append(b);
    }
    root.append(cells,selection);
  }
  function calendarFile(e){
    const escape=s=>s.replaceAll('\\','\\\\').replace(/\r?\n|\r/g,'\\n').replace(/[,;]/g,'\\$&');
    const start=e.date.replaceAll('-','')+'T'+e.time.replace(':','')+'00';
    const stamp=new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
    return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Brama do Nieba//Events//PL','BEGIN:VEVENT',
      'UID:'+e.id+'@bramadonieba','DTSTAMP:'+stamp,'DTSTART;TZID='+zone+':'+start,
      'SUMMARY:'+escape(e.title),'LOCATION:'+escape(e.place),'DESCRIPTION:'+escape(e.description),
      'END:VEVENT','END:VCALENDAR',''].join('\r\n');
  }
  function openEvent(e){
    selected=e;
    el('title').textContent=e.title;
    el('date').textContent=short(e.date)+' · '+e.time;
    el('cover').src=picture(e);
    el('body').textContent=e.description;
    el('place').textContent=e.place+' · '+t[14];
    el('download').hidden=e.date<today;
    el('download').href='data:text/calendar;charset=utf-8,'+encodeURIComponent(calendarFile(e));
    el('download').download='Brama-'+e.date+'.ics';
    el('modal').showModal();
  }
  el('close').onclick=()=>el('modal').close();
  el('modal').onclose=()=>{selected=null;};
  for(const key of ['list','grid']) el(key).onclick=()=>{grid=key==='grid';render();};
  for(const [key,delta] of [['prev',-1],['next',1]]) el(key).onclick=()=>{
    month.setUTCMonth(month.getUTCMonth()+delta);render();
  };
  let busy=false;
  async function refresh(){
    if(busy||document.hidden) return;
    if(today!==dateNow()){today=dateNow();render();}
    if(location.protocol==='file:') return;
    busy=true;
    try{
      const res=await fetch('./api/events',{cache:'no-store',signal:AbortSignal.timeout(8000)});
      if(!res.ok) throw Error();
      const next=await res.json();
      if(!Array.isArray(next)) throw Error();
      if(JSON.stringify(next)!==JSON.stringify(records)){
        records=next;
        if(selected&&!selected.regular&&!records.some(e=>e.id===selected.id)) el('modal').close();
        render();
      }
      el('warning').hidden=true;
    } catch {el('warning').hidden=false;}
    finally {busy=false;}
  }
  new MutationObserver(render).observe(document.documentElement,{attributeFilter:['lang']});
  render();refresh();
  setInterval(refresh,30000);
  document.addEventListener('visibilitychange',refresh);
})();
