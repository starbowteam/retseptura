/* Рецептура — клиентская логика.
 * Никаких сборщиков и эмодзи: только обычный JavaScript и Font Awesome.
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

const state = {
  tab: 'recipes',
  meta: { categories: [], total: 0 },
  category: '',
  recipeMethod: '',
  query: '',
  items: [],
  total: 0,
  offset: 0,
  loading: false,
  favorites: stored('retseptura:favorites', []),
  selected: [],
  productCategory: 'Овощи',
  productQuery: '',
  mineStep: 1,
  servings: 4,
  method: '',
  matches: [],
  chat: stored('retseptura:chat', []).slice(-40),
  chatRecipe: null,
  chatBusy: false,
  detail: null,
  detailServings: 4,
  pendingServings: null,
};

const FALLBACK_CATEGORIES = ['Все', 'Русская кухня', 'Завтраки', 'Супы', 'Салаты', 'Мясо', 'Выпечка', 'Десерты', 'Рыба', 'Овощи', 'Напитки', 'Основное'];
const METHOD_LABELS = { pan: 'Сковорода', airfryer: 'Аэрогриль', pot: 'Кастрюля', multicooker: 'Мультиварка' };
const METHOD_ICONS = { pan: 'fa-fire-burner', airfryer: 'fa-wind', pot: 'fa-kitchen-set', multicooker: 'fa-gear' };
const METHOD_HINTS = { pan: 'Жарим', airfryer: 'Готовим воздухом', pot: 'Варим', multicooker: 'Томим' };
const PHASE_LABELS = { prepare: 'Подготовка', cook: 'Готовка', finish: 'Подача' };
const CATEGORY_ICONS = {
  'Супы': 'fa-bowl-food', 'Салаты': 'fa-seedling', 'Завтраки': 'fa-egg', 'Выпечка': 'fa-bread-slice',
  'Десерты': 'fa-cookie-bite', 'Мясо': 'fa-drumstick-bite', 'Рыба': 'fa-fish', 'Овощи': 'fa-carrot',
  'Напитки': 'fa-mug-hot', 'Основное': 'fa-utensils',
};
const QUICK_QUESTIONS = [
  'Как варить борщ?',
  'Чем заменить яйца?',
  'Сколько варить картошку?',
  'Что приготовить из кабачков?',
];

function iconFor(recipe) {
  return recipe?.icon || CATEGORY_ICONS[recipe?.category] || 'fa-bowl-food';
}

function imgError(element) {
  element.style.display = 'none';
  element.parentElement?.classList.remove('has-image');
}
window.imgError = imgError;

function media(recipe, large = false) {
  const url = recipe?.image;
  const icon = iconFor(recipe);
  return `<div class="${large ? 'detail-media' : 'card-media'} ${url ? 'has-image' : ''}">
    <div class="fallback"><i class="fa-solid ${icon}" aria-hidden="true"></i></div>
    ${url ? `<img src="${attr(url)}" alt="${attr(recipe.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="window.imgError(this)">` : ''}
    ${large && recipe.source ? `<span class="detail-source">${esc(recipe.source)}</span>` : ''}
  </div>`;
}

function recipeCard(recipe, badge = '') {
  return `<button class="recipe-card" type="button" data-action="open-recipe" data-id="${attr(recipe.id)}">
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
  </button>`;
}

function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove('show'), 2600);
}

async function api(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Не удалось получить данные');
  return data;
}

/* --- Нижняя навигация --- */
function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.tab').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
  closeSheet();
  if (tab === 'recipes') renderRecipes();
  if (tab === 'mine') renderMine();
  if (tab === 'chat') renderChat();
  window.scrollTo({ top: 0 });
}

/* --- Раздел «Рецепты» --- */
function renderRecipes() {
  const categories = ['Все', 'Русская кухня', 'Избранное', ...state.meta.categories];
  $('#view').innerHTML = `
    <label class="search">
      <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
      <input id="recipe-search" type="search" placeholder="Найти рецепт или продукт" value="${attr(state.query)}" autocomplete="off">
      ${state.query ? '<button class="clear" type="button" data-action="clear-search" aria-label="Очистить поиск"><i class="fa-solid fa-xmark"></i></button>' : ''}
    </label>
    <div class="chips">
      ${categories.map((category) => `<button class="chip ${state.category === category ? 'active' : ''}" type="button" data-action="set-category" data-value="${attr(category)}">${esc(category)}</button>`).join('')}
    </div>
    <div class="filter-label"><i class="fa-solid ${METHOD_ICONS[state.recipeMethod] || 'fa-kitchen-set'}" aria-hidden="true"></i>Способ готовки</div>
    <div class="chips chips-small">
      ${[['', 'Любая посуда'], ...Object.entries(METHOD_LABELS)].map(([id, name]) => `<button class="chip ${state.recipeMethod === id ? 'active' : ''}" type="button" data-action="set-recipe-method" data-value="${attr(id)}">${id ? `<i class="fa-solid ${METHOD_ICONS[id]}" aria-hidden="true"></i>` : ''}${esc(name)}</button>`).join('')}
    </div>
    <h2 class="section-title">${state.category === 'Избранное' ? 'Избранное' : state.query ? 'Найденные рецепты' : 'Популярные рецепты'}</h2>
    <p class="section-sub">${state.meta.total ? `Всего рецептов: ${state.meta.total}. Нажмите на карточку, чтобы открыть.` : 'Загружаем рецепты…'}</p>
    <div id="recipe-list" class="recipe-grid"></div>
    <div id="recipe-more"></div>`;
  loadRecipes(true);
}

async function loadRecipes(reset = false) {
  if (state.loading && !reset) return;
  if (reset) { state.offset = 0; state.items = []; $('#recipe-list').innerHTML = ''; }
  state.loading = true;
  try {
    let data;
    if (state.category === 'Избранное') {
      const all = state.favorites;
      const items = [];
      for (const id of all) {
        try { items.push(await api(`/api/recipe/${encodeURIComponent(id)}`)); } catch { /*deleted*/ }
      }
      data = { items: items.slice(0, 60), total: items.length, offset: 0, limit: 60 };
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
    }
    state.items = reset ? data.items : state.items.concat(data.items);
    state.total = data.total;
    state.offset = data.offset + data.items.length;
    renderRecipeList();
  } catch (error) {
    $('#recipe-list').innerHTML = emptyState('fa-circle-left', 'Рецепты не загрузились', error.message, 'Попробуйте ещё раз', 'retry-recipes');
  } finally {
    state.loading = false;
  }
}

function renderRecipeList() {
  const list = $('#recipe-list');
  if (!list) return;
  if (state.items.length === 0) {
    list.innerHTML = emptyState('fa-magnifying-glass', 'Ничего не нашли', 'Попробуйте другое слово или посмотрите все рецепты.', 'Показать все', 'reset-filters');
    $('#recipe-more').innerHTML = '';
    return;
  }
  list.innerHTML = state.items.map((recipe) => recipeCard(recipe)).join('');
  $('#recipe-more').innerHTML = state.offset < state.total
    ? '<button class="btn btn-secondary btn-block load-more" type="button" data-action="load-more"><i class="fa-solid fa-plus"></i>Показать ещё</button>'
    : `<p class="hint" style="text-align:center;margin-top:18px">Вы посмотрели все рецепты (${state.total})</p>`;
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

function renderTimeSummary() {
  const recipe = state.detail;
  if (!recipe) return '';
  const groups = new Map();
  (recipe.stepMinutes || []).forEach((minutes, index) => {
    const phase = recipe.stepPhases?.[index] || 'cook';
    groups.set(phase, (groups.get(phase) || 0) + (Number(minutes) || 0));
  });
  const parts = [...groups.entries()]
    .filter(([, minutes]) => minutes > 0)
    .map(([phase, minutes]) => `${PHASE_LABELS[phase] || 'Готовка'} ${minutes} мин`);
  if (!parts.length) return '';
  return `<div class="time-summary"><i class="fa-solid fa-clock-four" aria-hidden="true"></i>${esc(parts.join(' · '))}</div>`;
}

function renderNutrition() {
  const recipe = state.detail;
  if (!recipe) return '';
  const base = recipe.nutrition || {};
  const factor = Math.max(1, state.detailServings);
  const value = (key) => base[key] == null || base[key] === '-' ? '—' : Math.round(Number(base[key]) * factor * 10) / 10;
  const tile = (key, label) => {
    const number = value(key);
    return `<div class="nutri"><b>${esc(number)}</b><small>${label}</small></div>`;
  };
  const title = $('#nutrition-title');
  if (title) title.textContent = `КБЖУ на ${factor} порц.`;
  const note = $('#nutrition-note');
  if (note) {
    note.textContent = base.calories != null
      ? `На одну порцию: ${base.calories} ккал, белки ${base.protein ?? '—'} г, жиры ${base.fat ?? '—'} г, углеводы ${base.carbs ?? '—'} г.`
      : '';
  }
  return tile('calories', 'ккал') + tile('protein', 'белки') + tile('fat', 'жиры') + tile('carbs', 'углеводы');
}

async function openRecipe(id) {
  try {
    const recipe = await api(`/api/recipe/${encodeURIComponent(id)}`);
    state.detail = recipe;
    const pending = state.pendingServings && state.pendingServings.id === recipe.id ? state.pendingServings.servings : 0;
    state.detailServings = pending || recipe.servings || 4;
    state.pendingServings = null;
    const isFavorite = state.favorites.includes(recipe.id);
    const nutrition = recipe.nutrition || {};
    $('#sheet').innerHTML = `<div class="sheet-card">
      <div class="sheet-head">
        <button class="back" type="button" data-action="close-sheet" aria-label="Закрыть"><i class="fa-solid fa-arrow-left"></i></button>
        <div class="head-title">${esc(recipe.title)}</div>
        <button class="back" type="button" data-action="toggle-favorite" data-id="${attr(recipe.id)}" aria-label="В избранное" style="${isFavorite ? 'color:#fff;background:var(--cookie-dark)' : ''}"><i class="fa-solid fa-heart"></i></button>
      </div>
      <div class="sheet-body">
        ${media(recipe, true)}
        <h2 class="detail-title">${esc(recipe.title)}</h2>
        ${recipe.description ? `<p class="detail-desc">${esc(recipe.description)}</p>` : ''}
        <div class="detail-meta">
          <span><i class="fa-regular fa-clock"></i>${esc(recipe.minutes || '—')} мин</span>
          <span><i class="fa-solid fa-utensils"></i>${esc(recipe.servings || '—')} порций</span>
          <span><i class="fa-solid fa-signal"></i>${esc(recipe.difficulty || 'Просто')}</span>
        </div>
        ${renderTimeSummary()}
        <div class="block">
          <h3 class="block-title" id="nutrition-title">КБЖУ на ${state.detailServings} порц.</h3>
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
            const phase = recipe.stepPhases?.[index] || 'cook';
            const icon = recipe.stepIcons?.[index] || 'fa-utensils';
            const minutes = recipe.stepMinutes?.[index];
            return `<div class="step-row">
              <div class="step-num"><i class="fa-solid ${icon}" aria-hidden="true"></i></div>
              <div class="step-content">
                <div class="step-label">Шаг ${index + 1} · ${PHASE_LABELS[phase]}${minutes ? ` · ${minutes} мин` : ''}</div>
                <div class="step-text">${esc(step)}</div>
              </div>
            </div>`;
          }).join('')}
        </div>
        <button class="btn btn-primary btn-block ask-chef" type="button" data-action="ask-chef"><i class="fa-solid fa-comments"></i>Спросить Поварешку про этот рецепт</button>
      </div>
    </div>`;
    $('#sheet').classList.remove('hidden');
    const nutritionValues = $('#nutrition-values');
    if (nutritionValues) nutritionValues.innerHTML = renderNutrition();
    document.body.style.overflow = 'hidden';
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
  $('#sheet').classList.add('hidden');
  $('#sheet').innerHTML = '';
  document.body.style.overflow = '';
  state.detail = null;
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
    <button class="btn btn-primary btn-block" type="button" data-action="mine-step" data-step="2" style="margin-top:18px" ${state.selected.length ? '' : 'disabled'}>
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
    <p class="section-sub">Выберите количество порций и посуду.</p>
    <div class="stepper-card">
      <div><div class="label">Порции</div><div class="sub">На сколько человек готовим</div></div>
      <div class="stepper">
        <button type="button" data-action="mine-serving" data-delta="-1"><i class="fa-solid fa-minus"></i></button>
        <span class="value" id="mine-servings">${state.servings}</span>
        <button type="button" data-action="mine-serving" data-delta="1"><i class="fa-solid fa-plus"></i></button>
      </div>
    </div>
    <h3 class="section-title" style="margin-bottom:4px">Посуда</h3>
    <div class="method-grid">
      ${[['pan', 'Сковорода'], ['airfryer', 'Аэрогриль'], ['pot', 'Кастрюля'], ['multicooker', 'Мультиварка']].map(([id, name]) => `
        <button class="method ${state.method === id ? 'active' : ''}" type="button" data-action="set-method" data-value="${id}">
          <i class="fa-solid ${METHOD_ICONS[id]}"></i>
          <span>${name}</span>
          <small>${METHOD_HINTS[id]}</small>
        </button>`).join('')}
    </div>
    <p class="hint" id="method-hint" style="margin:12px 2px 0">${state.method ? 'Покажем рецепты именно для этой посуды.' : 'Выберите посуду — тогда рецепты будут подходящими.'}</p>
    <button class="btn btn-primary btn-block" type="button" data-action="find-recipes" style="margin-top:14px" ${state.method ? '' : 'disabled'}>
      <i class="fa-solid fa-magnifying-glass"></i>Что можно приготовить?
    </button>
    <button class="btn btn-secondary btn-block" type="button" data-action="mine-step" data-step="1" style="margin-top:10px">Вернуться к продуктам</button>`;
}

async function findRecipes() {
  const button = $('[data-action="find-recipes"]');
  if (button) { button.disabled = true; button.innerHTML = '<i class="fa-solid fa-rotate"></i>Ищем рецепты…'; }
  const products = state.selected.map((id) => {
    const product = window.PRODUCTS.find((item) => item.id === id);
    return { key: product ? product.keys[0] : id, keys: product ? product.keys : [id] };
  });
  try {
    const data = await api('/api/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ products, servings: state.servings, method: state.method }),
    });
    state.matches = data.items || [];
    state.mineStep = 3;
    renderMine();
  } catch (error) {
    toast(error.message);
  } finally {
    if (button) { button.disabled = false; button.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i>Что можно приготовить?'; }
  }
}

function renderMatchesStep() {
  const methodName = ({ pan: 'сковороде', airfryer: 'аэрогриле', pot: 'кастрюле', multicooker: 'мультиварке' })[state.method] || '';
  const empty = `<div class="empty">
    <div class="empty-icon"><i class="fa-solid fa-basket-shopping" aria-hidden="true"></i></div>
    <h3>Для этой посуды пока ничего нет</h3>
    <p>Уберите один продукт или выберите другую посуду. Мы покажем только те рецепты, где есть все ваши продукты.</p>
    <button class="btn btn-secondary" type="button" data-action="mine-step" data-step="1"><i class="fa-solid fa-arrow-left"></i>Выбрать продукты</button>
    <button class="btn btn-secondary btn-block" type="button" data-action="mine-step" data-step="2" style="margin-top:10px"><i class="fa-solid fa-kitchen-set"></i>Сменить посуду</button>
  </div>`;
  $('#view').innerHTML = `${stepsLine(3)}
    <button class="btn btn-secondary" type="button" data-action="mine-step" data-step="2"><i class="fa-solid fa-arrow-left"></i>Изменить настройки</button>
    <h2 class="section-title">Можно приготовить</h2>
    <p class="section-sub">${state.matches.length
      ? `Рецепты на ${state.servings} порц. на ${methodName}: все выбранные продукты есть в составе. Рецепты с другой посудой не показываем.`
      : 'Ничего не нашлось с таким набором продуктов и посудой.'}</p>
    <div class="recipe-grid">${state.matches.map((recipe) => recipeCard(recipe, '100% ваших продуктов')).join('') || empty}</div>`;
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
      <h3>Здравствуйте, Надежда!</h3>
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
  try {
    const data = await api('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: state.chat.filter((message) => !message.error).slice(-12).map(({ role, text }) => ({ role, content: text })),
        recipe: state.chatRecipe ? { title: state.chatRecipe.title, ingredients: state.chatRecipe.ingredients } : null,
      }),
    });
    state.chat.push({ role: 'assistant', text: data.text });
  } catch (error) {
    state.chat.push({ role: 'assistant', text: error.message, error: true });
  } finally {
    state.chatBusy = false;
    state.chat = state.chat.slice(-40);
    save('retseptura:chat', state.chat);
    renderMessages();
  }
}

/* --- События --- */
document.addEventListener('click', async (event) => {
  const tabButton = event.target.closest('[data-tab]');
  if (tabButton) { setTab(tabButton.dataset.tab); return; }
  const element = event.target.closest('[data-action]');
  if (!element) return;
  const { action, value, id, delta, step } = element.dataset;

  switch (action) {
    case 'set-category':
      state.category = value;
      document.querySelectorAll('[data-action="set-category"]').forEach((chip) => chip.classList.toggle('active', chip.dataset.value === value));
      $('.section-title').textContent = value === 'Избранное' ? 'Избранное' : state.query ? 'Найденные рецепты' : 'Популярные рецепты';
      loadRecipes(true);
      break;
    case 'set-recipe-method':
      state.recipeMethod = value;
      renderRecipes();
      break;
    case 'clear-search':
      state.query = '';
      renderRecipes();
      break;
    case 'reset-filters':
      state.query = '';
      state.category = '';
      renderRecipes();
      break;
    case 'retry-recipes':
      loadRecipes(true);
      break;
    case 'load-more':
      element.disabled = true;
      await loadRecipes(false);
      break;
    case 'open-recipe': {
      const match = state.matches.find((item) => item.id === id);
      state.pendingServings = match ? { id, servings: match.servings } : null;
      openRecipe(id);
      break;
    }
    case 'close-sheet':
      closeSheet();
      break;
    case 'toggle-favorite': {
      const index = state.favorites.indexOf(id);
      if (index >= 0) { state.favorites.splice(index, 1); toast('Убрано из избранного'); }
      else { state.favorites.push(id); toast('Добавлено в избранное'); }
      save('retseptura:favorites', state.favorites);
      element.style.background = index >= 0 ? '' : 'var(--cookie-dark)';
      element.style.color = index >= 0 ? '' : '#fff';
      break;
    }
    case 'detail-serving':
      state.detailServings = Math.max(1, Math.min(24, state.detailServings + Number(delta)));
      $('#detail-servings').textContent = state.detailServings;
      document.querySelectorAll('#ingredients .ing-qty').forEach((node) => {
        const item = state.detail.ingredients[Number(node.dataset.index)];
        node.textContent = formatQty(item, state.detailServings, state.detail.servings || 4);
      });
      const values = $('#nutrition-values');
      if (values) values.innerHTML = renderNutrition();
      break;
    case 'toggle-ing':
      element.classList.toggle('done');
      break;
    case 'ask-chef':
      state.chatRecipe = state.detail ? { id: state.detail.id, title: state.detail.title, ingredients: state.detail.ingredients } : null;
      closeSheet();
      setTab('chat');
      break;
    case 'mine-step':
      state.mineStep = Number(step);
      renderMine();
      break;
    case 'set-product-category':
      state.productCategory = value;
      renderProductStep();
      break;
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
        if (hint) hint.textContent = 'Покажем рецепты именно для этой посуды.';
        const find = $('[data-action="find-recipes"]');
        if (find) find.disabled = false;
      }
      break;
    case 'find-recipes':
      findRecipes();
      break;
    case 'quick':
      sendChat(value);
      break;
    case 'send-chat':
      sendChat($('#chat-input')?.value || '');
      break;
    case 'clear-chat':
      state.chat = [];
      state.chatRecipe = null;
      save('retseptura:chat', state.chat);
      renderChatContext();
      renderMessages();
      break;
    case 'clear-context':
      state.chatRecipe = null;
      renderChatContext();
      break;
    default:
      break;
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
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !$('#sheet').classList.contains('hidden')) closeSheet();
  if (event.key === 'Enter' && event.target.id === 'chat-input') {
    event.preventDefault();
    sendChat(event.target.value);
  }
});

async function init() {
  try {
    state.meta = await api('/api/meta');
  } catch { /* используем запасной список */ }
  if (!state.meta.categories?.length) state.meta.categories = FALLBACK_CATEGORIES.slice(2);
  setTab('recipes');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

init();
