(() => {
  const groups = [
    ['fam.jpeg','ubo.jpeg','vos.jpg'],
    ['slidef3.jpg','slidef4.jpg','alf.JPG'],
    ['lag.JPG','evan.PNG','det.PNG'],
    ['mol.JPG','wom.JPG','zol.JPG'],
    ['worsh.jpg','pop.JPG','slide1.jpg']
  ];
  // These dates refer to the milestones in the timeline above.
  const years = ['2020', '2021', '2022', '2024–2027'];
  const today = { ru:'Сегодня', pl:'Dziś', uk:'Сьогодні', en:'Today', be:'Сёння' };
  const photos = groups.flat();
  const root = document.querySelector('.albums');
  const viewer = document.querySelector('#album-view');
  const labels = {
    ru:['Фото','Закрыть','Назад','Вперёд'],
    uk:['Фото','Закрити','Назад','Далі'],
    pl:['Zdjęcie','Zamknij','Wstecz','Dalej'],
    en:['Photo','Close','Previous','Next'],
    be:['Фота','Закрыць','Назад','Далей']
  };
  let current = 0;
  function show(index) {
    current = (index + photos.length) % photos.length;
    viewer.querySelector('img').src = '../assets/images/' + photos[current];
    viewer.querySelector('output').textContent = (current + 1) + ' / ' + photos.length;
    if (!viewer.open) viewer.showModal();
  }
  groups.forEach((group,i) => {
    const row = document.createElement('div');
    row.className = 'album-row';
    const stack = document.createElement('div');
    stack.className = 'album-stack';
    group.forEach((file,j) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.innerHTML = '<img loading="lazy" alt="" src="../assets/images/history-' + file.split('.')[0] + '.jpg">';
      button.onclick = () => show(i*3+j);
      stack.append(button);
    });
    row.innerHTML = '<div class="album-caption"><strong></strong></div>';
    row.append(stack);
    if (i < groups.length-1) row.insertAdjacentHTML('beforeend',
      '<svg aria-hidden="true" viewBox="0 0 100 80"><path d="M4 5 Q87 0 91 74 M78 62 L91 74 L98 57"/></svg>');
    root.append(row);
  });
  function translate() {
    const currentLabel = today[document.documentElement.lang] || today.ru;
    root.querySelectorAll('.album-caption').forEach((caption,i) => {
      caption.firstElementChild.textContent = years[i] || currentLabel;
    });
    const [photo,...controls] = labels[document.documentElement.lang] || labels.ru;
    root.querySelectorAll('button').forEach((b,i) => b.setAttribute('aria-label',photo+' '+(i+1)));
    viewer.querySelectorAll('button').forEach((b,i) => b.setAttribute('aria-label',controls[i]));
    viewer.setAttribute('aria-label',photo);
  }
  translate();
  new MutationObserver(translate).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  viewer.querySelector('.dismiss').onclick = () => viewer.close();
  viewer.querySelector('.prev').onclick = () => show(current-1);
  viewer.querySelector('.next').onclick = () => show(current+1);
  viewer.onclick = e => { if (e.target === viewer) viewer.close(); };
  viewer.onkeydown = e => {
    if (e.key === 'ArrowLeft') show(current-1);
    if (e.key === 'ArrowRight') show(current+1);
  };
})();
