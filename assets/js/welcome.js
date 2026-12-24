(() => {
  const box = document.querySelector('.intro-gallery');
  if (!box) return;
  const slides = [...box.querySelectorAll('img')];
  const controls = box.querySelector('.intro-controls');
  const [previous, next] = controls.querySelectorAll('button');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = false, current = 0, timer, start;
  const labels = {
    ru: ['Предыдущее фото', 'Следующее фото'],
    uk: ['Попереднє фото', 'Наступне фото'],
    pl: ['Poprzednie zdjęcie', 'Następne zdjęcie'],
    en: ['Previous photo', 'Next photo'],
    be: ['Папярэдняе фота', 'Наступнае фота']
  };
  function updateLabels() {
    const words = labels[document.documentElement.lang] || labels.ru;
    previous.setAttribute('aria-label', words[0]);
    next.setAttribute('aria-label', words[1]);
  }
  function schedule() {
    clearTimeout(timer);
    if (!motion.matches && visible && !document.hidden) timer = setTimeout(() => move(1), 3000);
  }
  function move(direction) {
    for (let step = 1; step < slides.length; step++) {
      const i = (current + direction * step + slides.length) % slides.length;
      const slide = slides[i];
      if (!slide.complete || !slide.naturalWidth) continue;
      slides[current].classList.remove('is-current');
      slide.classList.add('is-current');
      current = i;
      break;
    }
    schedule();
  }
  previous.onclick = () => move(-1);
  next.onclick = () => move(1);
  box.addEventListener('pointerdown', e => {
    start = e.pointerType === 'touch' && !e.target.closest('button') ? e : null;
  });
  box.addEventListener('pointerup', e => {
    if (!start || e.pointerId !== start.pointerId) return;
    const dx = e.clientX - start.clientX;
    if (Math.abs(dx) > Math.max(35, Math.abs(e.clientY - start.clientY))) move(dx < 0 ? 1 : -1);
    start = null;
  });
  motion.addEventListener('change', schedule);
  document.addEventListener('visibilitychange', schedule);
  new MutationObserver(updateLabels).observe(document.documentElement, {attributes:true, attributeFilter:['lang']});
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    schedule();
  }).observe(box);
  updateLabels();
  controls.hidden = false;
})();
