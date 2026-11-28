/* Рецептура — клиентская логика.
 * Никаких сборщиков и эмодзи: только обычный JavaScript и Font Awesome.
 * Вся база может работать из.static-файлов без сервера.
 */

'use strict';

const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const attr = (value) => esc(value).replace(/`/g, '&#96;');

function stored(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* приватный режим */ }
}

function rememberGenerated(recipe) {
  if (!recipe || !recipe.id) return;
  state.generatedById.set(recipe.id, recipe);
  const list = [...state.generatedById.values()].slice(-30);
  state.generatedById = new Map(list.map((item) => [item.id, item]));
  save('retseptura:generated', list);
}

const METHOD_LABELS = { pan: 'Сковорода', airfryer: 'Аэрогриль', pot: 'Кастрюля', multicooker: 'Мультиварка' };
const METHOD_ICONS = { pan: 'fa-fire-burner', airfryer: 'fa-wind', pot: 'fa-kitchen-set', multicooker: 'fa-gear' };
const METHOD_HINTS = { pan: 'Жарим', airfryer: 'Готовим воздухом', pot: 'Варим', multicooker: 'Томим' };
const CATEGORY_ICONS = window.Icons?.CATEGORY_ICONS || {
  'Супы': 'fa-bowl-food', 'Салаты': 'fa-leaf', 'Завтраки': 'fa-egg', 'Выпечка': 'fa-bread-slice',
  'Десерты': 'fa-cookie-bite', 'Мясо': 'fa-drumstick-bite', 'Рыба': 'fa-fish', 'Овощи': 'fa-carrot',
  'Напитки': 'fa-mug-hot', 'Основное': 'fa-plate-wheat', 'Свой рецепт': 'fa-wand-magic-sparkles',
};
const CATEGORY_CHIP_ICONS = {
  'Все': 'fa-table-cells', 'Русская кухня': 'fa-bowl-food', 'Я смотрел(а)': 'fa-clock-rotate-left',
  'Правильное питание': 'fa-seedling',
  ...CATEGORY_ICONS,
};
const DISH_ICONS = {
  soup: 'fa-bowl-food', porridge: 'fa-bowl-rice', casserole: 'fa-plate-wheat',
  salad: 'fa-leaf', baking: 'fa-bread-slice',
};
const FALLBACK_CATEGORIES = ['Русская кухня', 'Завтраки', 'Супы', 'Салаты', 'Мясо', 'Выпечка', 'Десерты', 'Рыба', 'Овощи', 'Напитки', 'Основное', 'Правильное питание'];
const DISH_CHIPS = [['', 'Любое блюдо'], ['soup', 'Суп'], ['porridge', 'Каша'], ['casserole', 'Запеканка'], ['salad', 'Салат'], ['baking', 'Выпечка']];
const TIME_CHIPS = [[0, 'Любое время'], [15, 'До 15 мин'], [30, 'До 30 мин'], [60, 'До 60 мин']];
const CALORIE_CHIPS = [[0, 'Любая КБЖУ'], [200, 'До 200 ккал'], [400, 'До 400 ккал'], [600, 'До 600 ккал']];
const QUICK_QUESTIONS = [
  'Как варить борщ?',
  'Чем заменить яйца?',
  'Сколько варить картошку?',
  'Что приготовить из кабачков?',
];
const MEASURES = [
  ['Мука пшеничная', '120 г', '1 стакан 250 мл'],
  ['Сахар песок', '200 г', '1 стакан 250 мл'],
  ['Крупа', '180 г', '1 стакан 250 мл'],
  ['Масло растительное', '170 г', '1 стакан 250 мл'],
  ['Молоко, вода', '240 г', '1 стакан 250 мл'],
  ['Соль', '25 г', '1 чайная ложка'],
  ['Сахар', '10 г', '1 чайная ложка'],
  ['Масло сливочное', '5 г', '1 чайная ложка'],
];

const savedGenerated = stored('retseptura:generated', []);

const state = {
  tab: 'recipes',
  meta: { categories: [], total: 0 },
  category: '',
  recipeMethod: '',
  query: '',
  maxMinutes: 0,
  maxCalories: 0,
  dish: '',
  season: false,
  sort: 'popular',
  items: [],
  total: 0,
  offset: 0,
  loading: false,
  dataReady: false,
  dayRecipeId: null,
  favorites: stored('retseptura:favorites', []),
  generatedById: new Map((Array.isArray(savedGenerated) ? savedGenerated : []).map((recipe) => [recipe.id, recipe])),
  cardServings: stored('retseptura:card-servings', {}),
  selected: [],
  productCategory: 'Овощи',
  productQuery: '',
  mineStep: 1,
  servings: 4,
  method: '',
  matches: [],
  generating: false,
  history: stored('retseptura:history', []).slice(0, 30),
  chat: stored('retseptura:chat', []).slice(-40),
  chatRecipe: null,
  chatBusy: false,
  detail: null,
  detailServings: 4,
  pendingServings: null,
  cook: {
    active: false, recipe: null, index: 0, done: [], remaining: 0,
    running: false, timer: null, wake: null, finished: false,
  },
};

function iconFor(recipe) {
  if (window.Icons?.recipeIcon) return window.Icons.recipeIcon(recipe);
  return recipe?.icon || CATEGORY_ICONS[recipe?.category] || 'fa-plate-wheat';
}

function stepIconFor(step, index, method) {
  if (window.Icons?.stepIcon) return window.Icons.stepIcon(step, index, method);
  return METHOD_ICONS[method] || 'fa-utensil-spoon';
}

function imgError(element) {
  element.style.display = 'none';
  element.parentElement?.classList.remove('has-image');
}
window.imgError = imgError;

function media(recipe, large = false) {
  const url = recipe?.image;
  const icon = iconFor(recipe);
  if (recipe?.generated) {
    return `<div class="${large ? 'detail-media generated' : 'card-media generated'}">
      <div class="fallback"><i class="fa-solid ${icon}" aria-hidden="true"></i></div>
      ${large ? '<span class="detail-source">Поварешка</span>' : ''}
    </div>`;
  }
  return `<div class="${large ? 'detail-media' : 'card-media'} ${url ? 'has-image' : ''}">
    <div class="fallback"><i class="fa-solid ${icon}" aria-hidden="true"></i></div>
    ${url ? `<img src="${attr(url)}" alt="${attr(recipe.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="window.imgError(this)">` : ''}
    ${large && recipe.source ? `<span class="detail-source">${esc(recipe.source)}</span>` : ''}
  </div>`;
}

function recipeCard(recipe, badge = '') {
  const favorite = state.favorites.includes(recipe.id);
  const servings = state.cardServings[recipe.id] || recipe.servings || 4;
  return `<div class="recipe-card" data-id="${attr(recipe.id)}">
    <button class="card-main" type="button" data-action="open-recipe" data-id="${attr(recipe.id)}">
      ${media(recipe)}
      ${badge ? `<span class="card-badge">${esc(badge)}</span>` : ''}
      <div class="card-body">
        <h3 class="card-title">${esc(recipe.title)}</h3>
        <div class="card-meta">
          <span><i class="fa-regular fa-clock" aria-hidden="true"></i>${esc(recipe.minutes || '—')} мин</span>
          <span><i class="fa-solid fa-utensils" aria-hidden="true"></i>${esc(recipe.servings || '—')} порц.</span>
          ${recipe.calories ? `<span><i class="fa-solid fa-fire" aria-hidden="true"></i>${esc(recipe.calories)} ккал на порц.</span>` : ''}
        </div>
        ${recipe.methodLabel || recipe.method ? `<div class="card-method"><i class="fa-solid ${METHOD_ICONS[recipe.method] || 'fa-utensils'}"></i>${esc(recipe.methodLabel || METHOD_LABELS[recipe.method] || '')}</div>` : ''}
      </div>
    </button>
    <div class="card-tools">
      <button class="card-tool ${favorite ? 'active' : ''}" type="button" data-action="toggle-favorite-card" data-id="${attr(recipe.id)}" data-fav-id="${attr(recipe.id)}" aria-label="В избранное"><i class="fa-solid fa-heart"></i></button>
    </div>
    <div class="card-foot">
      <div class="card-servings" data-serving-id="${attr(recipe.id)}">
        <button type="button" data-action="card-serving" data-id="${attr(recipe.id)}" data-delta="-1" aria-label="Меньше порций"><i class="fa-solid fa-minus"></i></button>
        <span class="value">${servings}</span>
        <button type="button" data-action="card-serving" data-id="${attr(recipe.id)}" data-delta="1" aria-label="Больше порций"><i class="fa-solid fa-plus"></i></button>
        <span class="lbl">порц.</span>
      </div>
    </div>
  </div>`;
}

function toast(message) {
  const element = $('#toast');
  if (!element) return;
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove('show'), 2600);
}

function showThinking(label) {
  const element = $('#thinking');
  if (!element) return;
  element.innerHTML = `<div class="think-card">
    <div class="think-orbit"><i class="fa-solid fa-wand-magic-sparkles"></i></div>
    <b>${esc(label)}</b>
    <small>Подбираю слова, чтобы ответить по делу</small>
    <div class="think-bar"><span id="think-bar"></span></div>
    <div class="think-percent" id="think-percent">0%</div>
  </div>`;
  element.classList.remove('hidden');
  let value = 0;
  clearInterval(showThinking.timer);
  showThinking.timer = setInterval(() => {
    value = Math.min(92, value + Math.max(2, Math.round((92 - value) / 8)));
    const bar = $('#think-bar');
    const percent = $('#think-percent');
    if (bar) bar.style.width = `${value}%`;
    if (percent) percent.textContent = `${value}%`;
  }, 350);
}

function hideThinking() {
  clearInterval(showThinking.timer);
  const element = $('#thinking');
  if (!element) return;
  const percent = $('#think-percent');
  const bar = $('#think-bar');
  if (percent) percent.textContent = '100%';
  if (bar) bar.style.width = '100%';
  setTimeout(() => element.classList.add('hidden'), 260);
}

async function api(url, options = {}) {
  const { timeout = 15000, ...init } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Не удалось получить данные');
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function skeleton() {
  return `<div class="skeleton-grid">
    ${Array.from({ length: 5 }, () => `<div class="skeleton-card">
      <div class="skeleton-media"></div><div class="skeleton-line"></div><div class="skeleton-line short"></div><div class="skeleton-line tiny"></div>
    </div>`).join('')}
  </div>`;
}

/* --- Навигация --- */
function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.tab').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
  closeSheet();
  closeCook();
  closeModal();
  if (tab === 'recipes' || tab === 'favorites') renderRecipes();
  if (tab === 'mine') renderMine();
  if (tab === 'chat') renderChat();
  renderDeskRail();
  window.scrollTo({ top: 0 });
}

/* --- Раздел «Рецепты» --- */
function dayCard() {
  const cards = window.RecipeData?.state.cards || [];
  if (!cards.length) return '';
  const recipe = cards.find((item) => item.id === state.dayRecipeId) || cards[0];
  return `<button class="day-card" type="button" data-action="recipe-day" data-id="${attr(recipe.id)}">
    <i class="fa-solid fa-calendar-day" aria-hidden="true"></i>
    <span><b>Рецепт дня</b><small>${esc(recipe.title)}</small></span>
    <span><i class="fa-solid fa-arrow-right" aria-hidden="true"></i></span>
  </button>`;
}

function renderDeskRail() {
  const rail = $('#desk-rail');
  if (!rail) return;
  const cards = window.RecipeData?.state?.cards || [];
  const day = cards.find((item) => item.id === state.dayRecipeId) || cards[0];
  const quick = cards.filter((item) => item.minutes && item.minutes <= 25).slice(0, 3);
  const total = state.meta.total || cards.length;
  const totalNode = $('[data-rail-total]');
  if (totalNode) totalNode.textContent = String(total || '');

  rail.innerHTML = `
    <section class="rail-card rail-day">
      <div class="rail-head"><i class="fa-solid fa-calendar-day" aria-hidden="true"></i><b>Рецепт дня</b></div>
      ${day ? `<button class="rail-day-main" type="button" data-action="recipe-day" data-id="${attr(day.id)}">
        <span class="rail-day-media ${day.image ? 'has-image' : ''}">
          ${day.image
            ? `<img src="${attr(day.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="window.imgError(this)">`
            : `<i class="fa-solid ${iconFor(day)}" aria-hidden="true"></i>`}
        </span>
        <b>${esc(day.title)}</b>
        <small>${esc(day.minutes || '—')} мин · ${esc(day.servings || '—')} порций</small>
      </button>` : '<p class="hint">Загружаем рецепты…</p>'}
    </section>
    <section class="rail-card">
      <div class="rail-head"><i class="fa-solid fa-bolt" aria-hidden="true"></i><b>Быстро на стол</b></div>
      ${quick.length ? quick.map((item) => `<button class="rail-quick-row" type="button" data-action="open-recipe" data-id="${attr(item.id)}">
        <span class="rail-quick-icon"><i class="fa-solid ${iconFor(item)}" aria-hidden="true"></i></span>
        <span class="rail-quick-text"><b>${esc(item.title)}</b><small>${esc(item.minutes)} мин · ${esc(item.calories || '—')} ккал</small></span>
        <i class="fa-solid fa-arrow-right" aria-hidden="true"></i>
      </button>`).join('') : '<p class="hint">Пока ничего не нашли.</p>'}
    </section>
    <section class="rail-card">
      <div class="rail-head"><i class="fa-solid fa-shuffle" aria-hidden="true"></i><b>Под рукой</b></div>
      <div class="rail-tools-grid">
        <button type="button" data-action="open-measures"><i class="fa-solid fa-calculator" aria-hidden="true"></i><span>Меры</span></button>
        <button type="button" data-action="set-time" data-value="20"><i class="fa-solid fa-stopwatch" aria-hidden="true"></i><span>До 20 мин</span></button>
        <button type="button" data-action="set-sort"><i class="fa-solid fa-shuffle" aria-hidden="true"></i><span>Случайно</span></button>
        <button type="button" data-tab="mine"><i class="fa-solid fa-basket-shopping" aria-hidden="true"></i><span>Свой рецепт</span></button>
        <button type="button" data-tab="favorites"><i class="fa-solid fa-heart" aria-hidden="true"></i><span>Избранное</span></button>
        <button type="button" data-tab="chat"><i class="fa-solid fa-comments" aria-hidden="true"></i><span>Поварешка</span></button>
      </div>
    </section>
    <section class="rail-card rail-stats">
      <div class="rail-stat"><b>${esc(total || '—')}</b><span>рецептов в книге</span></div>
      <div class="rail-stat"><b>${state.history.length}</b><span>просмотрено</span></div>
      <div class="rail-stat"><b>${state.favorites.length}</b><span>в избранном</span></div>
    </section>
    <section class="rail-card rail-chef">
      <span class="rail-chef-icon"><i class="fa-solid fa-robot" aria-hidden="true"></i></span>
      <b>Поварешка рядом</b>
      <p>Придумает блюдо из ваших продуктов или подскажет, что приготовить.</p>
      <button class="btn btn-primary btn-block" type="button" data-tab="chat"><i class="fa-solid fa-comments" aria-hidden="true"></i>Спросить</button>
    </section>`;
}

function activeFilterCount() {
  let count = 0;
  if (state.recipeMethod) count += 1;
  if (state.maxMinutes) count += 1;
  if (state.maxCalories) count += 1;
  if (state.dish) count += 1;
  if (state.season) count += 1;
  if (state.sort === 'fast') count += 1;
  return count;
}

function filterButton() {
  if (state.tab !== 'recipes') return '';
  const count = activeFilterCount();
  return `<button class="search-filter" type="button" data-action="open-filters" aria-label="Фильтры рецептов">
    <i class="fa-solid fa-sliders" aria-hidden="true"></i>
    ${count ? `<span class="badge">${count}</span>` : ''}
  </button>`;
}

function syncFilterChips() {
  document.querySelectorAll('#modal .chip[data-action]').forEach((chip) => {
    const { action, value } = chip.dataset;
    let active = false;
    if (action === 'set-recipe-method') active = state.recipeMethod === value;
    if (action === 'set-time') active = state.maxMinutes === Number(value);
    if (action === 'set-calories') active = state.maxCalories === Number(value);
    if (action === 'set-dish') active = state.dish === value;
    if (action === 'toggle-season') active = state.season;
    if (action === 'set-sort') active = state.sort === 'fast';
    chip.classList.toggle('active', active);
  });
  const done = $('[data-action="apply-filters"]');
  if (done) {
    const count = activeFilterCount();
    done.innerHTML = `Готово${count ? ` · ${count}` : ''}`;
  }
  const badge = $('[data-action="open-filters"] .badge');
  const button = $('[data-action="open-filters"]');
  if (badge && button) badge.remove();
  if (button && activeFilterCount()) button.insertAdjacentHTML('beforeend', `<span class="badge">${activeFilterCount()}</span>`);
}

function openFilters() {
  const count = activeFilterCount();
  openModal(`<div class="modal-head"><h3>Фильтры</h3><button type="button" data-action="close-modal" aria-label="Закрыть"><i class="fa-solid fa-xmark"></i></button></div>
    <p class="generated-note">Всё это убрано с главного экрана. Настройте список рецептов здесь — изменения видны сразу.</p>
    <div class="filter-group">
      <h4><i class="fa-solid fa-kitchen-set" aria-hidden="true"></i>Вид готовки</h4>
      <div class="chips chips-small">
        ${[['', 'Любой вид'], ...Object.entries(METHOD_LABELS)].map(([id, name]) => `<button class="chip ${state.recipeMethod === id ? 'active' : ''}" type="button" data-action="set-recipe-method" data-value="${attr(id)}">${id ? `<i class="fa-solid ${METHOD_ICONS[id]}" aria-hidden="true"></i>` : ''}${esc(name)}</button>`).join('')}
      </div>
    </div>
    <div class="filter-group">
      <h4><i class="fa-solid fa-clock-four" aria-hidden="true"></i>Время приготовления</h4>
      <div class="chips chips-small">
        ${TIME_CHIPS.map(([value, name]) => `<button class="chip ${state.maxMinutes === value ? 'active' : ''}" type="button" data-action="set-time" data-value="${value}"><i class="fa-solid ${value ? 'fa-stopwatch' : 'fa-clock-four'}" aria-hidden="true"></i>${esc(name)}</button>`).join('')}
      </div>
    </div>
    <div class="filter-group">
      <h4><i class="fa-solid fa-fire" aria-hidden="true"></i>Калорийность</h4>
      <div class="chips chips-small">
        ${CALORIE_CHIPS.map(([value, name]) => `<button class="chip ${state.maxCalories === value ? 'active' : ''}" type="button" data-action="set-calories" data-value="${value}"><i class="fa-solid ${value ? 'fa-fire' : 'fa-weight-scale'}" aria-hidden="true"></i>${esc(name)}</button>`).join('')}
      </div>
    </div>
    <div class="filter-group">
      <h4><i class="fa-solid fa-bowl-food" aria-hidden="true"></i>Что готовим</h4>
      <div class="chips chips-small">
        ${DISH_CHIPS.map(([value, name]) => `<button class="chip ${state.dish === value ? 'active' : ''}" type="button" data-action="set-dish" data-value="${attr(value)}">${value ? `<i class="fa-solid ${DISH_ICONS[value]}" aria-hidden="true"></i>` : ''}${esc(name)}</button>`).join('')}
      </div>
    </div>
    <div class="filter-group">
      <h4><i class="fa-solid fa-gauge-high" aria-hidden="true"></i>Порядок и сезон</h4>
      <div class="chips chips-small">
        <button class="chip ${state.season ? 'active' : ''}" type="button" data-action="toggle-season"><i class="fa-solid fa-seedling" aria-hidden="true"></i>Сезонное</button>
        <button class="chip ${state.sort === 'fast' ? 'active' : ''}" type="button" data-action="set-sort"><i class="fa-solid ${state.sort === 'fast' ? 'fa-gauge-high' : 'fa-shuffle'}" aria-hidden="true"></i>${state.sort === 'fast' ? 'Сначала быстрые' : 'Случайно'}</button>
      </div>
    </div>
    <div class="filter-actions">
      <button class="btn btn-secondary" type="button" data-action="reset-filters">Сбросить</button>
      <button class="btn btn-primary" type="button" data-action="apply-filters">Готово${count ? ` · ${count}` : ''}</button>
    </div>`);
}

function renderRecipes() {
  const favorites = state.tab === 'favorites';
  const categories = ['Все', 'Русская кухня', 'Я смотрел(а)', ...state.meta.categories];
  $('#view').innerHTML = `
    ${favorites ? '' : dayCard()}
    <div class="search search-main">
      <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
      <input id="recipe-search" type="search" placeholder="Найти рецепт или продукт" value="${attr(state.query)}" autocomplete="off">
      ${state.query ? '<button class="clear" type="button" data-action="clear-search" aria-label="Очистить поиск"><i class="fa-solid fa-xmark"></i></button>' : ''}
      ${filterButton()}
    </div>
    ${favorites ? '' : `<div class="chips">${categories.map((category) => `<button class="chip ${state.category === category ? 'active' : ''}" type="button" data-action="set-category" data-value="${attr(category)}"><i class="fa-solid ${CATEGORY_CHIP_ICONS[category] || 'fa-utensils'}" aria-hidden="true"></i>${esc(category)}</button>`).join('')}</div>`}
    <h2 class="section-title">${favorites ? 'Избранное' : state.category === 'Я смотрел(а)' ? 'Я смотрел(а)' : state.query ? 'Найденные рецепты' : 'Популярные рецепты'}</h2>
    <p class="section-sub">${favorites
      ? (state.favorites.length ? `Рецептов в избранном: ${state.favorites.length}.` : 'Пока ничего не добавлено. Нажмите на сердечко у рецепта.')
      : state.meta.total ? `Всего рецептов: ${state.meta.total}. Круглая кнопка справа открывает фильтры.` : 'Загружаем рецепты…'}</p>
    <div id="recipe-list" class="recipe-grid">${skeleton()}</div>
    <div id="recipe-more"></div>`;
  loadRecipes(true);
  renderDeskRail();
}

async function loadRecipes(reset = false) {
  if (state.loading && !reset) return;
  if (reset) { state.offset = 0; state.items = []; }
  state.loading = true;
  try {
    let data;
    if (state.tab === 'favorites') {
      const generatedItems = state.favorites.map((id) => state.generatedById.get(id)).filter(Boolean);
      const baseIds = state.favorites.filter((id) => !state.generatedById.has(id));
      let baseItems = [];
      if (state.dataReady) {
        baseItems = window.RecipeData.filter({ favorites: baseIds, limit: 48 }).items;
      } else {
        for (const id of baseIds) {
          try { baseItems.push(await api(`/api/recipe/${encodeURIComponent(id)}`)); } catch { /* удалён */ }
        }
      }
      const items = [...generatedItems, ...baseItems].slice(0, 60);
      data = { items, total: items.length, offset: items.length, limit: 60 };
    } else if (state.dataReady) {
      data = window.RecipeData.filter({
        query: state.query,
        category: state.category === 'Русская кухня' || state.category === 'Все' ? '' : state.category,
        cuisine: state.category === 'Русская кухня' ? 'Русская' : '',
        method: state.recipeMethod,
        maxMinutes: state.maxMinutes,
        maxCalories: state.maxCalories,
        dish: state.dish,
        season: state.season,
        history: state.category === 'Я смотрел(а)' ? state.history : null,
        favorites: null,
        sort: state.sort,
        offset: state.offset,
        limit: 24,
      });
    } else {
      const params = new URLSearchParams({
        query: state.query,
        category: state.category === 'Русская кухня' || state.category === 'Все' ? '' : state.category,
        cuisine: state.category === 'Русская кухня' ? 'Русская' : '',
        method: state.recipeMethod,
        offset: state.offset,
        limit: 24,
      });
      data = await api(`/api/recipes?${params}`);
      let items = data.items || [];
      if (state.maxMinutes) items = items.filter((item) => !item.minutes || item.minutes <= state.maxMinutes);
      if (state.maxCalories) items = items.filter((item) => !item.calories || item.calories <= state.maxCalories);
      if (state.sort === 'fast') items = items.sort((a, b) => (a.minutes || 9999) - (b.minutes || 9999));
      data = { ...data, items };
    }
    state.items = reset ? data.items : state.items.concat(data.items);
    state.total = data.total;
    state.offset = data.offset + data.items.length;
    renderRecipeList();
  } catch (error) {
    const list = $('#recipe-list');
    if (list) list.innerHTML = emptyState('fa-circle-left', 'Рецепты не загрузились', error.message, 'Попробуйте ещё раз', 'retry-recipes');
  } finally {
    state.loading = false;
  }
}

function renderRecipeList() {
  const list = $('#recipe-list');
  if (!list) return;
  if (state.items.length === 0) {
    list.innerHTML = emptyState('fa-magnifying-glass', 'Ничего не нашли', 'Попробуйте другое слово или уберите фильтры.', 'Показать все', 'reset-filters');
    $('#recipe-more').innerHTML = '';
    renderDeskRail();
    return;
  }
  list.innerHTML = state.items.map((recipe) => recipeCard(recipe)).join('');
  $('#recipe-more').innerHTML = state.offset < state.total
    ? '<button class="btn btn-secondary btn-block load-more" type="button" data-action="load-more"><i class="fa-solid fa-plus"></i>Показать ещё</button>'
    : `<p class="hint" style="text-align:center;margin-top:18px">Вы посмотрели все рецепты (${state.total})</p>`;
  renderDeskRail();
}

function emptyState(icon, title, text, buttonText, action) {
  return `<div class="empty">
    <div class="empty-icon"><i class="fa-solid ${icon}" aria-hidden="true"></i></div>
    <h3>${esc(title)}</h3><p>${esc(text)}</p>
    <button class="btn btn-secondary" type="button" data-action="${attr(action)}">${esc(buttonText)}</button>
  </div>`;
}

/* --- Карточка рецепта --- */
function formatQty(item, servings, base) {
  if (!item || item.qty == null) return item?.original || 'по вкусу';
  let factor = base > 0 ? servings / base : 1;
  if (item.scaling === 'fixed') factor = 1;
  if (item.scaling === 'damped') factor = 1 + (factor - 1) * 0.6;
  let value = item.qty * factor;
  if (/шт|зубч|пучок|ломтик/i.test(item.unit || '')) value = Math.round(value * 2) / 2;
  else if (value >= 20) value = Math.round(value);
  else value = Math.round(value * 10) / 10;
  return `${String(value).replace('.', ',')} ${item.unit || ''}`.trim();
}

function renderNutrition() {
  const recipe = state.detail;
  if (!recipe) return '';
  const base = recipe.nutrition || {};
  const factor = Math.max(1, state.detailServings);
  const value = (key) => base[key] == null || base[key] === '-' ? '—' : Math.round(Number(base[key]) * factor * 10) / 10;
  const tile = (key, label) => `<div class="nutri"><b>${esc(value(key))}</b><small>${label}</small></div>`;
  const caption = $('#nutri-caption');
  if (caption) caption.textContent = `${recipe.minutes || '—'} мин · ${factor} порций · на одну порцию`;
  const note = $('#nutrition-note');
  if (note) {
    note.textContent = base.calories != null && base.calories !== '-'
      ? `На одну порцию: ${base.calories} ккал, белки ${base.protein ?? '—'} г, жиры ${base.fat ?? '—'} г, углеводы ${base.carbs ?? '—'} г.`
      : 'КБЖУ для этого рецепта не рассчитан.';
  }
  return tile('calories', 'ккал') + tile('protein', 'белки') + tile('fat', 'жиры') + tile('carbs', 'углеводы');
}

function recordHistory(id) {
  state.history = [id, ...state.history.filter((item) => item !== id)].slice(0, 30);
  save('retseptura:history', state.history);
}

function showRecipe(recipe) {
  state.detail = recipe;
  const pending = state.pendingServings && state.pendingServings.id === recipe.id ? state.pendingServings.servings : 0;
  state.detailServings = pending || recipe.servings || 4;
  state.pendingServings = null;
  const isFavorite = state.favorites.includes(recipe.id);
  $('#sheet').innerHTML = `<div class="sheet-card">
    <div class="sheet-head">
      <button class="back" type="button" data-action="close-sheet" aria-label="Закрыть"><i class="fa-solid fa-arrow-left"></i></button>
      <div class="head-title">${esc(recipe.title)}</div>
      <button class="back" type="button" data-action="toggle-favorite" data-id="${attr(recipe.id)}" data-fav-id="${attr(recipe.id)}" aria-label="В избранное" style="${isFavorite ? 'color:#fff;background:var(--cookie-dark)' : ''}"><i class="fa-solid fa-heart"></i></button>
    </div>
    <div class="sheet-body">
      ${media(recipe, true)}
      <h2 class="detail-title">${esc(recipe.title)}</h2>
      ${recipe.description ? `<p class="detail-desc">${esc(recipe.description)}</p>` : ''}
      ${recipe.generated ? `<p class="generated-note">Рецепт придуман Поварешкой только из выбранных вами продуктов. Без фотографии, чтобы отвечать быстрее${recipe.usedAI ? '' : ' и без сети'}. КБЖУ указано примерно на порцию.</p>` : ''}
      <button class="btn btn-primary btn-block" type="button" data-action="start-cook" style="margin:0 0 22px"><i class="fa-solid fa-list-check"></i>Готовить вместе</button>
      <div class="block">
        <h3 class="block-title">Сведения о блюде</h3>
        <p class="nutri-caption" id="nutri-caption">${esc(recipe.minutes || '—')} мин · ${state.detailServings} порций · на одну порцию</p>
        <div class="nutrition" id="nutrition-values">${renderNutrition()}</div>
        <p class="nutri-note" id="nutrition-note"></p>
      </div>
      <div class="block">
        <h3 class="block-title">Сколько порций?</h3>
        <div class="stepper-card">
          <div><div class="label">Порции</div><div class="sub">Количество продуктов изменится</div></div>
          <div class="stepper">
            <button type="button" data-action="detail-serving" data-delta="-1" aria-label="Уменьшить"><i class="fa-solid fa-minus"></i></button>
            <span class="value" id="detail-servings">${state.detailServings}</span>
            <button type="button" data-action="detail-serving" data-delta="1" aria-label="Увеличить"><i class="fa-solid fa-plus"></i></button>
          </div>
        </div>
      </div>
      <div class="block">
        <h3 class="block-title">Что понадобится</h3>
        <div id="ingredients">${renderIngredients()}</div>
      </div>
      <div class="block">
        <h3 class="block-title">Как готовить</h3>
        ${(recipe.steps || []).map((step, index) => {
          const icon = recipe.stepIcons?.[index] || stepIconFor(step, index, recipe.primaryMethod || recipe.method);
          const minutes = recipe.stepMinutes?.[index];
          return `<div class="step-row">
            <div class="step-num"><i class="fa-solid ${icon}" aria-hidden="true"></i></div>
            <div class="step-content">
              <div class="step-label">Шаг ${index + 1}${minutes ? ` · ${minutes} мин` : ''}</div>
              <div class="step-text">${esc(step)}</div>
            </div>
          </div>`;
        }).join('')}
      </div>
    </div>
  </div>`;
  $('#sheet').classList.remove('hidden');
  const values = $('#nutrition-values');
  if (values) values.innerHTML = renderNutrition();
  document.body.style.overflow = 'hidden';
}

async function openRecipe(id) {
  const generated = state.generatedById.get(id);
  if (generated) { showRecipe(generated); renderDeskRail(); return; }
  try {
    const recipe = await window.RecipeData.getRecipe(id);
    recordHistory(id);
    showRecipe(recipe);
    renderDeskRail();
  } catch (error) {
    toast(error.message);
  }
}

function renderIngredients() {
  const recipe = state.detail;
  if (!recipe) return '';
  return (recipe.ingredients || []).map((item, index) => `<div class="ingredient" data-action="toggle-ing">
    <div class="tick"><i class="fa-solid fa-check"></i></div>
    <div class="ing-name">${esc(item.name)}</div>
    <div class="ing-qty" data-index="${index}">${esc(formatQty(item, state.detailServings, recipe.servings || 4))}</div>
  </div>`).join('');
}

function closeSheet() {
  const sheet = $('#sheet');
  if (!sheet) return;
  sheet.classList.add('hidden');
  sheet.innerHTML = '';
  if (!state.cook.active) document.body.style.overflow = '';
  state.detail = null;
}

/* --- Режим готовки --- */
function cookMinutes(index) {
  const recipe = state.cook.recipe;
  return Number(recipe?.stepMinutes?.[index]) || 0;
}

function formatClock(seconds) {
  const value = Math.max(0, Math.round(seconds));
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

function stopCookTimer() {
  if (state.cook.timer) clearInterval(state.cook.timer);
  state.cook.timer = null;
  state.cook.running = false;
}

async function requestWake() {
  try {
    if ('wakeLock' in navigator && !state.cook.wake) {
      state.cook.wake = await navigator.wakeLock.request('screen');
    }
  } catch { /* устройство не поддерживает */ }
}

function releaseWake() {
  try { state.cook.wake?.release(); } catch { /* уже освобождён */ }
  state.cook.wake = null;
}

function openCook(recipe) {
  if (!recipe || !(recipe.steps || []).length) { toast('У этого рецепта нет шагов'); return; }
  closeSheet();
  const cook = state.cook;
  cook.recipe = recipe;
  cook.done = stored(`retseptura:cook:${recipe.id}`, []);
  cook.index = Math.max(0, recipe.steps.findIndex((_, index) => !cook.done.includes(index)));
  if (cook.index >= recipe.steps.length) cook.index = recipe.steps.length - 1;
  cook.remaining = cookMinutes(cook.index) * 60;
  cook.finished = false;
  stopCookTimer();
  cook.active = true;
  $('#cook').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  requestWake();
  renderCook();
}

function closeCook() {
  stopCookTimer();
  releaseWake();
  state.cook.active = false;
  const overlay = $('#cook');
  if (overlay) overlay.classList.add('hidden');
  if (!$('#sheet') || $('#sheet').classList.contains('hidden')) document.body.style.overflow = '';
}

function renderCook() {
  const cook = state.cook;
  if (!cook.active || !cook.recipe) return;
  if (cook.finished) { renderCookFinish(); return; }
  const steps = cook.recipe.steps || [];
  const step = steps[cook.index] || '';
  const icon = cook.recipe.stepIcons?.[cook.index] || stepIconFor(step, cook.index, cook.recipe.primaryMethod || cook.recipe.method);
  const percent = Math.round((cook.index / Math.max(1, steps.length)) * 100);
  const minutes = cookMinutes(cook.index);
  $('#cook').innerHTML = `<div class="cook-head">
    <button type="button" data-action="cook-close" aria-label="Закрыть режим готовки"><i class="fa-solid fa-arrow-left"></i></button>
    <b>${esc(cook.recipe.title)}</b>
    <button type="button" data-action="cook-reset" aria-label="Сбросить таймер"><i class="fa-solid fa-rotate"></i></button>
  </div>
  <div class="cook-progress"><span style="width:${percent}%"></span></div>
  <div class="cook-count">Шаг ${cook.index + 1} из ${steps.length} · ${percent}% готово${cook.done.length ? ` · выполнено ${cook.done.length}` : ''}</div>
  <div class="cook-stage">
    <div class="cook-step-icon"><i class="fa-solid ${icon}" aria-hidden="true"></i></div>
    <div class="cook-step-text">${esc(step)}</div>
    <div class="cook-timer ${cook.running ? 'running' : ''}" id="cook-timer">
      <span id="cook-timer-value">${cook.remaining > 0 ? formatClock(cook.remaining) : '—'}</span>
      <small>${minutes ? `По рецепту: ${minutes} мин` : 'Таймер не задан'}</small>
    </div>
  </div>
  <button class="btn btn-primary btn-block cook-timer-btn" type="button" data-action="cook-timer">
    <i class="fa-solid ${cook.running ? 'fa-pause' : 'fa-hourglass-half'}"></i>${cook.running ? 'Пауза' : 'Таймер'}
  </button>
  <div class="cook-swipe-hint" aria-hidden="true">
    <span class="swipe-back"><i class="fa-solid fa-angles-left"></i><b>назад</b><small>свайп влево</small></span>
    <span class="swipe-forward"><small>свайп вправо</small><b>вперёд</b><i class="fa-solid fa-angles-right"></i></span>
  </div>`;
}

const COOK_PRAISE = [
  'Готово! Вы довели дело до конца — это замечательно.',
  'Отличная работа! Блюдо готово и ждёт на столе.',
  'Получилось! Спасибо за ваше терпение и труд.',
  'Вы справились! Теперь можно угощаться.',
];

function finishCook() {
  const cook = state.cook;
  if (!cook.recipe || cook.finished) return;
  cook.done = (cook.recipe.steps || []).map((_, index) => index);
  save(`retseptura:cook:${cook.recipe.id}`, cook.done);
  stopCookTimer();
  releaseWake();
  try { navigator.vibrate?.([120, 60, 180]); } catch { /* нет вибрации */ }
  cook.finished = true;
  renderCook();
}

function cookAgain() {
  const cook = state.cook;
  if (!cook.recipe) return;
  save(`retseptura:cook:${cook.recipe.id}`, []);
  cook.done = [];
  cook.index = 0;
  cook.remaining = cookMinutes(0) * 60;
  cook.finished = false;
  stopCookTimer();
  requestWake();
  renderCook();
}

function renderCookFinish() {
  const cook = state.cook;
  const recipe = cook.recipe;
  const steps = recipe.steps || [];
  const nutrition = recipe.nutrition || {};
  const cookedMinutes = (recipe.stepMinutes || []).reduce((total, value) => total + (Number(value) || 0), 0) || Number(recipe.minutes) || 0;
  const praise = COOK_PRAISE[(window.Icons?.hash || ((value) => String(value || '').length))(recipe.id) % COOK_PRAISE.length];
  const nutritionText = nutrition.calories
    ? `КБЖУ на порцию: ${esc(nutrition.calories)} ккал · белки ${esc(nutrition.protein || '—')} г · жиры ${esc(nutrition.fat || '—')} г · углеводы ${esc(nutrition.carbs || '—')} г.`
    : '';
  $('#cook').innerHTML = `<div class="cook-finish">
    <div class="finish-icon"><i class="fa-solid ${iconFor(recipe)}" aria-hidden="true"></i></div>
    <div class="finish-kicker">Готовить вместе</div>
    <h2>Вот и всё — получилось!</h2>
    <p class="finish-praise">${esc(praise)}</p>
    <div class="finish-card">
      <div class="finish-title">${esc(recipe.title)}</div>
      <div class="finish-stats">
        <span><i class="fa-solid fa-clock-four" aria-hidden="true"></i>${esc(cookedMinutes)} мин</span>
        <span><i class="fa-solid fa-utensils" aria-hidden="true"></i>${esc(recipe.servings || '—')} порц.</span>
        <span><i class="fa-solid fa-list-check" aria-hidden="true"></i>${steps.length} шаг${steps.length === 1 ? '' : steps.length < 5 ? 'а' : 'ов'}</span>
      </div>
      ${nutritionText ? `<p class="finish-nutrition">${nutritionText}</p>` : ''}
    </div>
    <div class="finish-actions">
      <button class="btn btn-primary btn-block" type="button" data-action="cook-again"><i class="fa-solid fa-rotate"></i>Готовить ещё раз</button>
      <button class="btn btn-secondary btn-block" type="button" data-action="cook-to-recipe"><i class="fa-solid fa-book-open"></i>Вернуться к рецепту</button>
      <button class="finish-close" type="button" data-action="cook-close">Закрыть</button>
    </div>
  </div>`;
}

function updateCookTimer() {
  const value = $('#cook-timer-value');
  if (value) value.textContent = state.cook.remaining > 0 ? formatClock(state.cook.remaining) : 'Готово';
  const timer = $('#cook-timer');
  if (timer) timer.classList.toggle('running', state.cook.running);
}

function startCookTimer() {
  if (state.cook.timer) return;
  if (state.cook.remaining <= 0) state.cook.remaining = cookMinutes(state.cook.index) * 60 || 60;
  state.cook.running = true;
  renderCook();
  state.cook.timer = setInterval(() => {
    state.cook.remaining -= 1;
    if (state.cook.remaining <= 0) {
      state.cook.remaining = 0;
      stopCookTimer();
      try { navigator.vibrate?.([180, 90, 180]); } catch { /* нет вибрации */ }
    }
    updateCookTimer();
  }, 1000);
}

function cookGo(delta) {
  const cook = state.cook;
  if (!cook.active || !cook.recipe) return;
  const steps = cook.recipe.steps || [];
  if (cook.finished) return;
  if (delta > 0 && cook.index >= steps.length - 1) { finishCook(); return; }
  const next = Math.max(0, Math.min(steps.length - 1, cook.index + delta));
  if (delta > 0 && !cook.done.includes(cook.index)) cook.done.push(cook.index);
  save(`retseptura:cook:${cook.recipe.id}`, cook.done);
  cook.index = next;
  cook.remaining = cookMinutes(next) * 60;
  stopCookTimer();
  renderCook();
}

/* --- Раздел «Свой рецепт» --- */
function renderMine() {
  if (state.mineStep === 1) return renderProductStep();
  if (state.mineStep === 2) return renderCookingStep();
  return renderMatchesStep();
}

function stepsLine(current) {
  return `<div class="steps-line">
    ${[1, 2, 3].map((number) => `<div class="step-dot ${number === current ? 'active' : number < current ? 'done' : ''}">${number < current ? '<i class="fa-solid fa-check"></i>' : number}</div>${number < 3 ? '<div class="step-line"></div>' : ''}`).join('')}
  </div>`;
}

function renderProductStep() {
  $('#view').innerHTML = `${stepsLine(1)}
    <h2 class="section-title">Что у вас есть?</h2>
    <p class="section-sub">Выберите продукты — их список большой, можно искать.</p>
    <label class="search">
      <i class="fa-solid fa-magnifying-glass"></i>
      <input id="product-search" type="search" placeholder="Найти продукт" value="${attr(state.productQuery)}" autocomplete="off">
    </label>
    <div class="chips">
      ${window.PRODUCT_CATEGORIES.map((category) => `<button class="chip ${state.productCategory === category ? 'active' : ''}" type="button" data-action="set-product-category" data-value="${attr(category)}">${esc(category)}</button>`).join('')}
    </div>
    <div class="selected-box" style="margin-top:12px" id="selected-box">${selectedPills()}</div>
    <div id="product-list" class="product-grid"></div>
    <button class="btn btn-secondary btn-block" type="button" data-action="open-measures" style="margin-top:14px"><i class="fa-solid fa-calculator"></i>Меры и пересчёт продуктов</button>
    <button class="btn btn-primary btn-block" type="button" data-action="mine-step" data-step="2" style="margin-top:10px" ${state.selected.length ? '' : 'disabled'}>
      Дальше <i class="fa-solid fa-arrow-right"></i>
    </button>`;
  renderProductList();
}

function selectedPills() {
  return state.selected.map((id) => {
    const product = window.PRODUCTS.find((item) => item.id === id);
    if (!product) return '';
    return `<span class="pill-selected">${esc(product.name)}<button type="button" data-action="toggle-product" data-id="${attr(id)}" aria-label="Убрать"><i class="fa-solid fa-xmark"></i></button></span>`;
  }).join('') || '<span class="placeholder">Пока ничего не выбрано</span>';
}

function renderProductList() {
  const target = $('#product-list');
  if (!target) return;
  const query = state.productQuery.toLowerCase().replace(/ё/g, 'е').trim();
  const products = window.PRODUCTS.filter((product) => {
    if (product.category !== state.productCategory) return false;
    if (!query) return true;
    return (product.name + ' ' + product.keys.join(' ')).toLowerCase().replace(/ё/g, 'е').includes(query);
  });
  if (products.length === 0) {
    target.innerHTML = '<p class="hint" style="text-align:center;padding:18px">В этой категории ничего не найдено. Попробуйте другое слово.</p>';
    return;
  }
  target.innerHTML = products.map((product) => {
    const isSelected = state.selected.includes(product.id);
    return `<button class="product-row ${isSelected ? 'selected' : ''}" type="button" data-action="toggle-product" data-id="${attr(product.id)}">
      <span class="product-icon" style="background:${product.color}"><i class="fa-solid ${product.icon}"></i></span>
      <span class="product-name">${esc(product.name)}</span>
      <span class="product-check"><i class="fa-solid ${isSelected ? 'fa-circle-check' : 'fa-circle'}"></i></span>
    </button>`;
  }).join('');
}

function renderCookingStep() {
  $('#view').innerHTML = `${stepsLine(2)}
    <h2 class="section-title">Как будем готовить?</h2>
    <p class="section-sub">Выберите количество порций и вид готовки. Поварешка придумает рецепт только из ваших продуктов.</p>
    <div class="stepper-card">
      <div><div class="label">Порции</div><div class="sub">На сколько человек готовим</div></div>
      <div class="stepper">
        <button type="button" data-action="mine-serving" data-delta="-1"><i class="fa-solid fa-minus"></i></button>
        <span class="value" id="mine-servings">${state.servings}</span>
        <button type="button" data-action="mine-serving" data-delta="1"><i class="fa-solid fa-plus"></i></button>
      </div>
    </div>
    <h3 class="section-title" style="margin-bottom:4px">Вид готовки</h3>
    <div class="method-grid">
      ${[['pan', 'Сковорода'], ['airfryer', 'Аэрогриль'], ['pot', 'Кастрюля'], ['multicooker', 'Мультиварка']].map(([id, name]) => `
        <button class="method ${state.method === id ? 'active' : ''}" type="button" data-action="set-method" data-value="${id}">
          <i class="fa-solid ${METHOD_ICONS[id]}"></i>
          <span>${name}</span>
          <small>${METHOD_HINTS[id]}</small>
        </button>`).join('')}
    </div>
    <p class="hint" id="method-hint" style="margin:12px 2px 0">${state.method ? 'Вид готовки выбран — можно придумывать рецепт.' : 'Выберите вид готовки, чтобы рецепт подходил.'}</p>
    <div class="mine-actions">
      <button class="btn btn-primary" type="button" data-action="generate-recipe" ${state.method && state.selected.length ? '' : 'disabled'}>
        <i class="fa-solid fa-wand-magic-sparkles"></i>Придумать
      </button>
      <button class="btn btn-secondary" type="button" data-action="find-recipes" ${state.method && state.selected.length ? '' : 'disabled'}>
        <i class="fa-solid fa-magnifying-glass"></i>Найти
      </button>
    </div>
    <button class="btn btn-secondary btn-block" type="button" data-action="mine-step" data-step="1" style="margin-top:10px">Вернуться к продуктам</button>`;
}

function selectedProductNames() {
  return state.selected.map((id) => window.PRODUCTS.find((item) => item.id === id)?.name).filter(Boolean);
}

function parseGenerated(text) {
  const lines = String(text || '').split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const get = (prefix) => {
    const line = lines.find((item) => item.toLowerCase().startsWith(prefix));
    return line ? line.slice(line.indexOf(':') + 1).trim() : '';
  };
  const getNumber = (...prefixes) => {
    for (const prefix of prefixes) {
      const value = get(prefix);
      const match = value.match(/\d+(?:[.,]\d+)?/);
      if (match) return Number(match[0].replace(',', '.'));
    }
    return null;
  };
  const title = get('название') || 'Рецепт из ваших продуктов';
  const minutes = Number(get('время').replace(/\D+/g, '')) || 25;
  const ingredients = get('ингредиенты').split(/[,;]/).map((item) => item.trim()).filter(Boolean);
  const stepsLine = lines.find((item) => item.toLowerCase().startsWith('шаги'));
  let steps = [];
  if (stepsLine) {
    steps = stepsLine.replace(/^шаги\s*:\s*/i, '')
      .split(/\s*(?:\||;\s*\d+[.)]|\d+[.)]\s*)\s*/)
      .map((item) => item.replace(/^\d+[.)]\s*/, '').trim())
      .filter(Boolean);
  }
  if (!steps.length) {
    steps = lines.filter((line) => /^\d+[.)]/.test(line)).map((line) => line.replace(/^\d+[.)]\s*/, '').trim());
  }
  return {
    title, minutes, ingredients, steps,
    nutrition: {
      calories: getNumber('калори', 'ккал'),
      protein: getNumber('белк'),
      fat: getNumber('жир'),
      carbs: getNumber('углевод'),
    },
  };
}

function localSteps(method) {
  const common = ['Подготовьте выбранные продукты: помойте, очистите и нарежьте.', 'Соберите продукты вместе и перемешайте.'];
  const byMethod = {
    pan: ['Разогрейте сковороду на среднем огне.', 'Выложите продукты и готовьте, помешивая.', 'Подавайте горячим.'],
    pot: ['Налейте воду в кастрюлю и доведите до кипения.', 'Выложите продукты и варите на слабом огне.', 'Подавайте горячим.'],
    airfryer: ['Разогрейте аэрогриль до 180 градусов.', 'Выложите продукты в корзину и готовьте.', 'Подавайте горячим.'],
    multicooker: ['Выложите продукты в чашу мультиварки.', 'Включите режим тушения и готовьте.', 'Подавайте горячим.'],
  };
  return [...common, ...(byMethod[method] || byMethod.pot)];
}

const CATEGORY_NUTRITION = {
  'Овощи': [32, 1.5, 0.4, 6],
  'Фрукты': [55, 0.8, 0.2, 13],
  'Молочное': [95, 6, 5, 5],
  'Мясо': [190, 18, 12, 0],
  'Рыба': [140, 18, 6, 0],
  'Крупы': [120, 4, 1, 25],
  'Специи': [25, 1, 0.5, 4],
  'Прочее': [110, 4, 4, 12],
};

function estimateNutrition(names, servings) {
  const normText = window.RecipeData?.norm || ((value) => String(value || '').toLowerCase().replace(/ё/g, 'е'));
  const values = names.map((name) => {
    const needle = normText(name);
    const product = (window.PRODUCTS || []).find((item) => normText(item.name) === needle)
      || (window.PRODUCTS || []).find((item) => (item.keys || []).some((key) => needle.includes(normText(key))));
    return CATEGORY_NUTRITION[product?.category] || CATEGORY_NUTRITION['Прочее'];
  });
  if (!values.length) return { calories: 180, protein: 6, fat: 6, carbs: 20 };
  const sum = values.reduce((total, item) => total.map((value, index) => value + item[index]), [0, 0, 0, 0]);
  const factor = 1.5 / Math.max(1, servings);
  const round1 = (value) => Math.round(value * 10) / 10;
  return {
    calories: Math.max(80, Math.round(sum[0] * factor)),
    protein: round1(sum[1] * factor),
    fat: round1(sum[2] * factor),
    carbs: round1(sum[3] * factor),
  };
}

function buildGeneratedRecipe(ai, usedAI) {
  const names = selectedProductNames();
  const steps = ai.steps.length ? ai.steps : localSteps(state.method);
  const minutes = ai.minutes || 25;
  const count = steps.length;
  const fallbackNutrition = estimateNutrition(names, state.servings);
  const nutrition = {
    calories: Number(ai.nutrition?.calories) || fallbackNutrition.calories,
    protein: Number(ai.nutrition?.protein) || fallbackNutrition.protein,
    fat: Number(ai.nutrition?.fat) || fallbackNutrition.fat,
    carbs: Number(ai.nutrition?.carbs) || fallbackNutrition.carbs,
  };
  const stepIcons = steps.map((step, index) => stepIconFor(step, index, state.method));
  const hero = names[0] || 'Ужин';
  const partner = names[1] || METHOD_LABELS[state.method] || 'компания';
  const fallbackTitle = `${hero} и ${partner} устроили кулинарный сюрприз`;
  const rawTitle = String(ai.title || '').trim();
  const dryTitle = !rawTitle || /^рецепт из[\s:]/i.test(rawTitle)
    || (names.length > 1 && names.every((name) => rawTitle.toLowerCase().includes(name.toLowerCase())));
  const title = dryTitle ? fallbackTitle : rawTitle;
  return {
    id: `ai-${Date.now()}`,
    title,
    description: 'Придумано Поварешкой только из выбранных вами продуктов.',
    image: null,
    icon: iconFor({ title, ingredients: names, category: 'Свой рецепт' }),
    category: 'Свой рецепт',
    cuisine: null,
    minutes,
    servings: state.servings,
    ingredients: names.map((name) => ({ name, qty: null, original: 'по вкусу', unit: '', scaling: 'linear' })),
    steps,
    stepMinutes: steps.map(() => Math.max(3, Math.round(minutes / count))),
    stepIcons,
    nutrition,
    nutritionBasis: 'portion',
    source: 'Поварешка',
    primaryMethod: state.method,
    generated: true,
    usedAI,
  };
}

async function generateRecipe() {
  if (state.generating || !state.selected.length || !state.method) return;
  state.generating = true;
  const button = $('[data-action="generate-recipe"]');
  if (button) {
    button.disabled = true;
    button.innerHTML = '<i class="fa-solid fa-rotate"></i>Поварешка придумывает…';
  }
  showThinking('Поварешка придумывает рецепт');
  const names = selectedProductNames();
  const prompt = [
    `Продукты только эти: ${names.join(', ')}. Не добавляй ничего другого, даже соль, перец, масло и воду.`,
    `Вид готовки: ${METHOD_LABELS[state.method]}. Порций: ${state.servings}.`,
    'Придумай правдоподобный домашний рецепт, а не шаблон. Шаги должны быть разными конкретными действиями: что делать, в чём, сколько минут и до какого состояния.',
    'Не пиши «подготовьте продукты», «перемешайте», «подавайте горячим», «готовьте до готовности» и другие пустые фразы.',
    'Сделай 5–7 коротких шагов по делу, без повторов.',
    'Название придумай короткое, образное и смешное: с игрой слов или персонажем. Не перечисляй продукты через запятую и не пиши сухо «Рецепт из картофеля и моркови». Например: «Картошка пошла в гости к моркови».',
    'Название: ...',
    'Время: число минут',
    'Калории: число на порцию',
    'Белки: число граммов на порцию',
    'Жиры: число граммов на порцию',
    'Углеводы: число граммов на порцию',
    'Шаги: 1. конкретное действие; 2. конкретное действие; 3. конкретное действие',
  ].join('\n');
  let generated = null;
  try {
    const data = await api('/api/chat', {
      method: 'POST',
      timeout: 45000,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'recipe', messages: [{ role: 'user', content: prompt }], recipe: null }),
    });
    generated = buildGeneratedRecipe(parseGenerated(data.text), true);
  } catch (error) {
    generated = buildGeneratedRecipe({ title: '', minutes: 25, steps: [] }, false);
    toast('Без сети — рецепт собран локально');
  } finally {
    state.generating = false;
    hideThinking();
    if (button) {
      button.disabled = false;
      button.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i>Придумать';
    }
    if (generated) {
      rememberGenerated(generated);
      showRecipe(generated);
    }
  }
}

async function findRecipes() {
  const button = $('[data-action="find-recipes"]');
  if (button) { button.disabled = true; button.innerHTML = '<i class="fa-solid fa-rotate"></i>Ищем рецепты…'; }
  const products = state.selected.map((id) => {
    const product = window.PRODUCTS.find((item) => item.id === id);
    return { key: product ? product.keys[0] : id, keys: product ? product.keys : [id], name: product?.name || '' };
  });
  try {
    if (state.dataReady) {
      state.matches = window.RecipeData.match(products, state.method, state.servings);
    } else {
      const data = await api('/api/match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ products, servings: state.servings, method: state.method }),
      });
      state.matches = data.items || [];
    }
    state.mineStep = 3;
    renderMine();
  } catch (error) {
    toast(error.message);
  } finally {
    if (button) { button.disabled = false; button.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i>Найти'; }
  }
}

function renderMatchesStep() {
  const methodName = ({ pan: 'сковороде', airfryer: 'аэрогриле', pot: 'кастрюле', multicooker: 'мультиварке' })[state.method] || '';
  const empty = `<div class="empty">
    <div class="empty-icon"><i class="fa-solid fa-basket-shopping" aria-hidden="true"></i></div>
    <h3>Для этого вида готовки пока ничего нет</h3>
    <p>Уберите один продукт или выберите другой вид готовки. Мы покажем только те рецепты, где есть все ваши продукты.</p>
    <button class="btn btn-secondary" type="button" data-action="mine-step" data-step="1"><i class="fa-solid fa-arrow-left"></i>Выбрать продукты</button>
    <button class="btn btn-secondary btn-block" type="button" data-action="mine-step" data-step="2" style="margin-top:10px"><i class="fa-solid fa-kitchen-set"></i>Сменить вид готовки</button>
  </div>`;
  $('#view').innerHTML = `${stepsLine(3)}
    <button class="btn btn-secondary" type="button" data-action="mine-step" data-step="2"><i class="fa-solid fa-arrow-left"></i>Изменить настройки</button>
    <h2 class="section-title">Можно приготовить</h2>
    <p class="section-sub">${state.matches.length
      ? `Рецепты на ${state.servings} порц. на ${methodName}: все выбранные продукты есть в составе. Рецепты с другим видом готовки не показываем.`
      : 'Ничего не нашлось с таким набором продуктов и видом готовки.'}</p>
    <div class="recipe-grid">${state.matches.map((recipe) => recipeCard(recipe, '100% ваших продуктов')).join('') || empty}</div>`;
}

/* --- Меры и пересчёт --- */
function openModal(html) {
  const modal = $('#modal');
  modal.innerHTML = `<div class="modal-card">${html}</div>`;
  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  const modal = $('#modal');
  if (!modal) return;
  modal.classList.add('hidden');
  modal.innerHTML = '';
  if (!state.cook.active && $('#sheet')?.classList.contains('hidden')) document.body.style.overflow = '';
}

function openMeasures() {
  openModal(`<div class="modal-head"><h3>Меры и пересчёт</h3><button type="button" data-action="close-modal"><i class="fa-solid fa-xmark"></i></button></div>
    <div class="convert-box">
      <input id="convert-grams" type="number" min="1" value="240" inputmode="numeric" aria-label="Граммы">
      <select id="convert-product" aria-label="Продукт">
        ${MEASURES.slice(0, 5).map(([name, grams]) => `<option value="${grams}">${esc(name)}</option>`).join('')}
      </select>
    </div>
    <p class="convert-result" id="convert-result"></p>
    <h4 class="section-title" style="margin:14px 4px 8px">Шпаргалка</h4>
    ${MEASURES.map(([name, grams, measure]) => `<div class="measure-row"><span>${esc(name)}</span><b>${esc(grams)} · ${esc(measure)}</b></div>`).join('')}`);
  updateConverter();
}

function updateConverter() {
  const input = $('#convert-grams');
  const select = $('#convert-product');
  const result = $('#convert-result');
  if (!input || !select || !result) return;
  const grams = Number(input.value) || 0;
  const perCup = Number(select.value) || 1;
  const cups = grams / perCup;
  result.textContent = `${grams} г — это примерно ${String(Math.round(cups * 100) / 100).replace('.', ',')} стакана.`;
}

/* --- Чат с Поварешкой --- */
function renderChat() {
  $('#view').innerHTML = `<div class="chat-wrap">
    <h2 class="section-title" style="margin-top:4px">Поварешка</h2>
    <p class="section-sub">Спросите про рецепт, продукты или готовку.</p>
    <div id="chat-context"></div>
    <div id="messages" class="messages"></div>
    <div class="composer">
      <div class="quick">${QUICK_QUESTIONS.map((question) => `<button type="button" data-action="quick" data-value="${attr(question)}">${esc(question)}</button>`).join('')}</div>
      <div class="composer-row">
        <label class="search">
          <i class="fa-solid fa-comments"></i>
          <input id="chat-input" type="text" placeholder="Напишите вопрос" autocomplete="off" maxlength="1000">
        </label>
        <button class="send" type="button" data-action="send-chat" aria-label="Отправить"><i class="fa-solid fa-paper-plane"></i></button>
      </div>
      <button class="btn btn-secondary btn-block" type="button" data-action="clear-chat" style="margin-top:10px;min-height:44px;font-size:15px"><i class="fa-solid fa-trash"></i>Очистить разговор</button>
    </div>
  </div>`;
  renderChatContext();
  renderMessages();
}

function renderChatContext() {
  const target = $('#chat-context');
  if (!target) return;
  if (!state.chatRecipe) { target.innerHTML = ''; return; }
  target.innerHTML = `<div class="chat-context"><i class="fa-solid fa-book-open"></i>
    <span>Про рецепт: ${esc(state.chatRecipe.title)}</span>
    <button type="button" data-action="clear-context" aria-label="Убрать"><i class="fa-solid fa-xmark"></i></button>
  </div>`;
}

function renderMessages() {
  const target = $('#messages');
  if (!target) return;
  if (state.chat.length === 0) {
    target.innerHTML = `<div class="empty" style="margin-top:20px">
      <div class="empty-icon"><i class="fa-solid fa-robot"></i></div>
      <h3>Здравствуйте!</h3>
      <p>Я Поварешка. Скажите, что вас интересует на кухне, — я рядом.</p>
    </div>`;
    return;
  }
  target.innerHTML = state.chat.map((message) => {
    const mine = message.role === 'user';
    return `<div class="msg ${mine ? 'mine' : ''}">
      ${mine ? '' : '<div class="avatar"><i class="fa-solid fa-robot"></i></div>'}
      <div class="bubble ${message.error ? 'error' : ''}">${esc(message.text)}</div>
    </div>`;
  }).join('') + (state.chatBusy ? `<div class="msg"><div class="avatar"><i class="fa-solid fa-robot"></i></div><div class="bubble typing"><i class="fa-solid fa-circle"></i> <i class="fa-solid fa-circle"></i> <i class="fa-solid fa-circle"></i></div></div>` : '');
  target.scrollTop = target.scrollHeight;
  if (state.chat.length > 1) setTimeout(() => window.scrollTo({ top: document.body.scrollHeight }), 40);
}

async function sendChat(text) {
  const question = (text || '').trim();
  if (!question || state.chatBusy) return;
  state.chat.push({ role: 'user', text: question });
  state.chat = state.chat.slice(-40);
  state.chatBusy = true;
  renderMessages();
  save('retseptura:chat', state.chat);
  const input = $('#chat-input');
  if (input) input.value = '';
  showThinking('Поварешка думает над ответом');
  try {
    const data = await api('/api/chat', {
      method: 'POST',
      timeout: 45000,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'chat',
        messages: state.chat.filter((message) => !message.error).slice(-8).map(({ role, text }) => ({ role, content: text })),
        recipe: state.chatRecipe ? { title: state.chatRecipe.title, ingredients: state.chatRecipe.ingredients } : null,
      }),
    });
    state.chat.push({ role: 'assistant', text: data.text });
  } catch (error) {
    state.chat.push({ role: 'assistant', text: error.message, error: true });
  } finally {
    state.chatBusy = false;
    hideThinking();
    state.chat = state.chat.slice(-40);
    save('retseptura:chat', state.chat);
    renderMessages();
  }
}

/* --- События --- */
function syncFavorite(id) {
  const active = state.favorites.includes(id);
  document.querySelectorAll(`[data-fav-id="${id}"]`).forEach((button) => {
    button.classList.toggle('active', active);
    if (button.dataset.action === 'toggle-favorite') {
      button.style.background = active ? 'var(--cookie-dark)' : '';
      button.style.color = active ? '#fff' : '';
    }
  });
}

function toggleFavorite(id) {
  const recipe = state.detail?.id === id ? state.detail : state.generatedById.get(id);
  if (recipe?.generated && !state.favorites.includes(id)) rememberGenerated(recipe);
  const index = state.favorites.indexOf(id);
  if (index >= 0) { state.favorites.splice(index, 1); toast('Убрано из избранного'); }
  else { state.favorites.push(id); toast('Добавлено в избранное'); }
  save('retseptura:favorites', state.favorites);
  syncFavorite(id);
  renderDeskRail();
  if (state.tab === 'favorites') loadRecipes(true);
}

document.addEventListener('click', async (event) => {
  const tabButton = event.target.closest('[data-tab]');
  if (tabButton) { setTab(tabButton.dataset.tab); return; }
  const element = event.target.closest('[data-action]');
  if (!element) return;
  const { action, value, id, delta, step, label, minutes } = element.dataset;

  switch (action) {
    case 'set-category':
      state.category = value;
      document.querySelectorAll('[data-action="set-category"]').forEach((chip) => chip.classList.toggle('active', chip.dataset.value === value));
      $('.section-title').textContent = value === 'Я смотрел(а)' ? 'Я смотрел(а)' : state.query ? 'Найденные рецепты' : 'Популярные рецепты';
      loadRecipes(true);
      break;
    case 'open-filters': openFilters(); break;
    case 'apply-filters': closeModal(); break;
    case 'set-recipe-method': state.recipeMethod = value; renderRecipes(); syncFilterChips(); break;
    case 'set-time': state.maxMinutes = Number(value); renderRecipes(); syncFilterChips(); break;
    case 'set-calories': state.maxCalories = Number(value); renderRecipes(); syncFilterChips(); break;
    case 'set-dish': state.dish = value; renderRecipes(); syncFilterChips(); break;
    case 'toggle-season': state.season = !state.season; renderRecipes(); syncFilterChips(); break;
    case 'set-sort': state.sort = state.sort === 'fast' ? 'popular' : 'fast'; renderRecipes(); syncFilterChips(); break;
    case 'clear-search': state.query = ''; renderRecipes(); break;
    case 'reset-filters':
      state.query = ''; state.category = ''; state.recipeMethod = '';
      state.maxMinutes = 0; state.maxCalories = 0; state.dish = ''; state.season = false; state.sort = 'popular';
      renderRecipes(); syncFilterChips();
      break;
    case 'retry-recipes': loadRecipes(true); break;
    case 'load-more': element.disabled = true; await loadRecipes(false); break;
    case 'recipe-day': openRecipe(id); break;
    case 'open-recipe': {
      const match = state.matches.find((item) => item.id === id);
      const cardServings = state.cardServings[id];
      state.pendingServings = match ? { id, servings: match.servings } : cardServings ? { id, servings: cardServings } : null;
      openRecipe(id);
      break;
    }
    case 'toggle-favorite':
    case 'toggle-favorite-card': toggleFavorite(id); break;
    case 'card-serving': {
      const box = element.closest('.card-servings');
      const current = Number(box?.querySelector('.value')?.textContent) || state.cardServings[id] || 4;
      const valueNext = Math.max(1, Math.min(24, current + Number(delta)));
      state.cardServings[id] = valueNext;
      save('retseptura:card-servings', state.cardServings);
      const label = box && $('.value', box);
      if (label) label.textContent = valueNext;
      state.pendingServings = { id, servings: valueNext };
      break;
    }
    case 'close-sheet': closeSheet(); break;
    case 'detail-serving':
      state.detailServings = Math.max(1, Math.min(24, state.detailServings + Number(delta)));
      $('#detail-servings').textContent = state.detailServings;
      document.querySelectorAll('#ingredients .ing-qty').forEach((node) => {
        const item = state.detail.ingredients[Number(node.dataset.index)];
        node.textContent = formatQty(item, state.detailServings, state.detail.servings || 4);
      });
      {
        const values = $('#nutrition-values');
        if (values) values.innerHTML = renderNutrition();
      }
      break;
    case 'toggle-ing': element.classList.toggle('done'); break;
    case 'start-cook': if (state.detail) openCook(state.detail); break;
    case 'cook-close': closeCook(); break;
    case 'cook-prev': cookGo(-1); break;
    case 'cook-next': cookGo(1); break;
    case 'cook-finish': finishCook(); break;
    case 'cook-again': cookAgain(); break;
    case 'cook-to-recipe': {
      const recipe = state.cook.recipe;
      closeCook();
      if (recipe) showRecipe(recipe);
      break;
    }
    case 'cook-timer': if (state.cook.running) { stopCookTimer(); renderCook(); } else startCookTimer(); break;
    case 'cook-reset': stopCookTimer(); state.cook.remaining = cookMinutes(state.cook.index) * 60; renderCook(); break;
    case 'mine-step': state.mineStep = Number(step); renderMine(); break;
    case 'set-product-category': state.productCategory = value; renderProductStep(); break;
    case 'toggle-product': {
      const index = state.selected.indexOf(id);
      const isSelected = index >= 0;
      if (isSelected) state.selected.splice(index, 1);
      else state.selected.push(id);
      const box = $('#selected-box');
      if (box) box.innerHTML = selectedPills();
      element.classList.toggle('selected', !isSelected);
      const check = $('.product-check i', element);
      if (check) check.className = `fa-solid ${isSelected ? 'fa-circle' : 'fa-circle-check'}`;
      const next = $('[data-action="mine-step"][data-step="2"]');
      if (next) next.disabled = state.selected.length === 0;
      break;
    }
    case 'mine-serving':
      state.servings = Math.max(1, Math.min(24, state.servings + Number(delta)));
      $('#mine-servings').textContent = state.servings;
      break;
    case 'set-method':
      state.method = value;
      document.querySelectorAll('.method').forEach((button) => button.classList.toggle('active', button.dataset.value === value));
      {
        const hint = $('#method-hint');
        if (hint) hint.textContent = 'Вид готовки выбран — можно придумывать рецепт.';
        document.querySelectorAll('[data-action="generate-recipe"], [data-action="find-recipes"]').forEach((button) => { button.disabled = false; });
      }
      break;
    case 'find-recipes': findRecipes(); break;
    case 'generate-recipe': generateRecipe(); break;
    case 'open-measures': openMeasures(); break;
    case 'close-modal': closeModal(); break;
    case 'quick': sendChat(value); break;
    case 'send-chat': sendChat($('#chat-input')?.value || ''); break;
    case 'clear-chat':
      state.chat = []; state.chatRecipe = null;
      save('retseptura:chat', state.chat);
      renderChatContext(); renderMessages();
      break;
    case 'clear-context': state.chatRecipe = null; renderChatContext(); break;
    default: break;
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'recipe-search') {
    state.query = event.target.value;
    const title = $('.section-title');
    if (title) title.textContent = state.query ? 'Найденные рецепты' : 'Популярные рецепты';
    clearTimeout(window.searchTimer);
    window.searchTimer = setTimeout(() => loadRecipes(true), 280);
  }
  if (event.target.id === 'product-search') {
    state.productQuery = event.target.value;
    clearTimeout(window.productTimer);
    window.productTimer = setTimeout(renderProductList, 160);
  }
  if (event.target.id === 'convert-grams' || event.target.id === 'convert-product') updateConverter();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!$('#modal').classList.contains('hidden')) closeModal();
    else if (state.cook.active) closeCook();
    else if (!$('#sheet').classList.contains('hidden')) closeSheet();
  }
  if (event.key === 'Enter' && event.target.id === 'chat-input') {
    event.preventDefault();
    sendChat(event.target.value);
  }
  if (state.cook.active && event.key === 'ArrowRight') cookGo(1);
  if (state.cook.active && event.key === 'ArrowLeft') cookGo(-1);
});

function attachCookSwipes() {
  const overlay = $('#cook');
  if (!overlay) return;
  let startX = 0;
  let startY = 0;
  overlay.addEventListener('touchstart', (event) => {
    startX = event.changedTouches[0]?.clientX || 0;
    startY = event.changedTouches[0]?.clientY || 0;
  }, { passive: true });
  overlay.addEventListener('touchend', (event) => {
    const endX = event.changedTouches[0]?.clientX || 0;
    const endY = event.changedTouches[0]?.clientY || 0;
    const dx = endX - startX;
    const dy = endY - startY;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) cookGo(dx < 0 ? 1 : -1);
  }, { passive: true });
}

async function loadData() {
  try {
    await window.RecipeData.load();
    state.dataReady = true;
    state.meta = window.RecipeData.state.meta;
    const cards = window.RecipeData.state.cards || [];
    state.dayRecipeId = cards.length ? cards[Math.floor(Math.random() * cards.length)].id : null;
  } catch {
    try { state.meta = await api('/api/meta'); } catch { /* запасной список */ }
  }
  if (!state.meta.categories?.length) state.meta.categories = FALLBACK_CATEGORIES;
}

async function init() {
  document.body.insertAdjacentHTML('beforeend', `<div class="boot" id="boot">
    <i class="fa-solid fa-bowl-food" aria-hidden="true"></i>
    <span>Рецептура</span>
    <small>Открываем книгу рецептов…</small>
  </div>`);
  attachCookSwipes();
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((type) => {
    document.addEventListener(type, (event) => {
      if (event.cancelable) event.preventDefault();
    }, { passive: false });
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  await loadData();
  const boot = $('#boot');
  if (boot) { boot.classList.add('hidden'); setTimeout(() => boot.remove(), 320); }
  setTab('recipes');

  const params = new URLSearchParams(location.search);
  if (params.get('action') === 'recipe-day' && state.dayRecipeId) openRecipe(state.dayRecipeId);
  if (params.get('action') === 'cook-last' && state.history.length) {
    openRecipe(state.history[0]).then(() => { if (state.detail) openCook(state.detail); });
  }
}

init();
