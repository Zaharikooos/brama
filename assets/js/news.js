(() => {
  const section = document.getElementById('church-news');
  if (!section || window.location.protocol === 'file:') return;
  const list = section.querySelector('.news-list');
  const empty = section.querySelector('.news-empty');
  const error = section.querySelector('.news-error');
  let previousResult;
  let articles = [];
  let loading = false;

  function render() {
    const formatDate = new Intl.DateTimeFormat(document.documentElement.lang, {
      dateStyle: 'long', timeZone: 'Europe/Warsaw',
    });
    const cards = articles.map(article => {
      const { publishedAt } = article;
      const { title, description } = article.translations?.[document.documentElement.lang] ?? article;
      const card = document.createElement('article');
      card.className = 'news-card';
      const heading = document.createElement('h3');
      heading.textContent = title;
      const body = document.createElement('p');
      body.textContent = description;
      const date = document.createElement('time');
      date.dateTime = publishedAt;
      date.textContent = formatDate.format(new Date(publishedAt));
      card.append(date, heading, body);
      return card;
    });
    list.replaceChildren(...cards);
    empty.hidden = cards.length > 0;
  }

  async function refresh() {
    if (loading) return;
    loading = true;
    try {
      const response = await fetch('./api/news', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('News unavailable');
      const result = await response.text();
      if (result !== previousResult) {
        articles = JSON.parse(result);
        render();
        previousResult = result;
      }
      error.hidden = true;
      empty.hidden = articles.length > 0;
    } catch {
      error.hidden = previousResult !== undefined;
      empty.hidden = previousResult === undefined || articles.length > 0;
    } finally {
      loading = false;
    }
  }

  new MutationObserver(() => {
    if (previousResult !== undefined) render();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void refresh();
  });
  setInterval(() => {
    if (!document.hidden) void refresh();
  }, 30000);
  void refresh();
})();
