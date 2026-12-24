import { formatAge, formatRatio, formatViews, koreanViews, pageNumbers, ratioOf, selectVideos, updatedAt } from '../lib/board.js';

const PER_PAGE = 7;
const $ = (id) => document.getElementById(id);
const form = $('filters');
const fields = $('fields');
const narrow = matchMedia('(max-width: 800px)'); // same width as in global.css

let board = null;
let page = Math.max(1, Math.floor(Number(new URLSearchParams(location.search).get('page'))) || 1);

const readFilters = () => {
  const filters = Object.fromEntries(new FormData(form));
  return { ...filters, days: Number(filters.days) };
};

/** Puts the filters of a shared or bookmarked URL into the form. Unknown values keep the default. */
function restoreFilters() {
  for (const [name, value] of new URLSearchParams(location.search)) {
    for (const input of form.querySelectorAll('input, option')) {
      if ((input.name || input.parentElement.name) !== name || input.value !== value) continue;
      if (input instanceof HTMLOptionElement) input.selected = true;
      else input.checked = true;
    }
  }
}

/** The fields are a side menu on a wide screen and a closed menu on a narrow one. */
function fitFields() {
  const summary = fields.querySelector('summary');
  fields.open = !narrow.matches;
  summary.tabIndex = narrow.matches ? 0 : -1;
  summary.ariaHidden = narrow.matches ? null : 'true';
}

/** Closes the menu after a choice. Arrow keys also choose, but they must not close it at every step. */
function closeFields(event) {
  const chosen = event.type === 'keydown' ? event.key === 'Enter' : event.detail > 0;
  if (!chosen || !narrow.matches || event.target.name !== 'category') return;
  if (event.type === 'keydown') event.preventDefault(); // or the same Enter opens the menu again
  fields.open = false;
  fields.querySelector('summary').focus();
}

function createCard(video, now) {
  const card = $('card').content.cloneNode(true);
  card.querySelector('a').href = `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`;
  card.querySelector('img').src = video.thumbnail;
  card.querySelector('strong').textContent = formatRatio(ratioOf(video));
  card.querySelector('.change').textContent = `평소 ${formatViews(video.baseline)} → ${formatViews(koreanViews(video))}`;
  if (video.korean < 0.9) card.querySelector('.change').textContent += ` (전체 ${formatViews(video.views)} 중 한국 추정)`;
  card.querySelector('h2').textContent = video.title;
  card.querySelector('.meta').textContent = `${video.format === 'short' ? '쇼츠, ' : ''}${video.channel}, ${formatAge(video.publishedAt, now)}`;
  return card;
}

function createPageButton(label, target, { name = `${label}쪽`, disabled = false } = {}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.ariaLabel = name;
  button.disabled = disabled;
  if (target === page && !disabled) button.ariaCurrent = 'page';
  button.addEventListener('click', () => goTo(target));
  return button;
}

function renderPages(total) {
  $('pages').hidden = total <= 1;
  $('pages').replaceChildren(
    createPageButton('이전', page - 1, { name: '이전 쪽', disabled: page === 1 }),
    ...pageNumbers(page, total).map((number) => createPageButton(String(number), number)),
    createPageButton('다음', page + 1, { name: '다음 쪽', disabled: page === total }),
  );
}

function goTo(target) {
  page = target;
  saveUrl();
  render();
  // The buttons were redrawn, so move focus to the first video of the new page.
  $('list').querySelector('a')?.focus({ preventScroll: true });
  $('status').scrollIntoView();
}

function saveUrl() {
  const params = new URLSearchParams(new FormData(form));
  if (page > 1) params.set('page', page);
  history.replaceState(null, '', `?${params}`);
}

function render() {
  const now = Date.now();
  const filters = readFilters();
  const videos = selectVideos(board, filters, now);
  const count = (change) => selectVideos(board, { ...filters, ...change }, now).length;
  for (const badge of form.querySelectorAll('[data-count]')) {
    badge.textContent = count({ category: badge.dataset.count });
  }
  for (const option of form.elements.days.options) {
    option.textContent = `${option.dataset.label} (${count({ days: Number(option.value) })})`;
  }

  const total = Math.max(1, Math.ceil(videos.length / PER_PAGE));
  page = Math.min(page, total);

  const updated = updatedAt(board, filters.category);
  const time = updated?.toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  $('status').textContent = !updated
    ? '아직 수집한 영상이 없습니다. 분야마다 하루에 세 번쯤 새로 고칩니다.'
    : videos.length
      ? `영상 ${videos.length}개, ${time} 기준`
      : '이 조건에 맞는 영상이 없습니다. 기간을 늘리거나 다른 분야를 골라 보세요.';
  $('list').replaceChildren(
    ...videos.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((video) => createCard(video, now)),
  );
  renderPages(total);
}

async function load() {
  $('retry').hidden = true;
  $('status').textContent = '불러오는 중입니다.';
  try {
    const response = await fetch('/api/board');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    board = await response.json();
  } catch (error) {
    $('status').textContent = `영상 목록을 불러오지 못했습니다. (${error.message})`;
    $('retry').hidden = false;
    return;
  }
  render();
}

function showField() {
  $('field').textContent = form.querySelector('[name=category]:checked + span').firstChild.data.trim();
}

form.addEventListener('change', () => {
  showField();
  page = 1;
  saveUrl();
  if (board) render();
});
form.addEventListener('submit', (event) => event.preventDefault());
fields.querySelector('summary').addEventListener('click', (event) => narrow.matches || event.preventDefault());
fields.addEventListener('click', closeFields);
fields.addEventListener('keydown', closeFields);
narrow.addEventListener('change', fitFields);
$('retry').addEventListener('click', load);

fitFields();
restoreFilters();
showField();
load();
