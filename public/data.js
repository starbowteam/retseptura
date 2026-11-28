/* Статический слой данных: вся база лежит в public/data и работает без сервера.
 * Никаких эмодзи и сборщиков — только обычный JavaScript.
 */
(function () {
  'use strict';

  const METHODS = ['pan', 'airfryer', 'pot', 'multicooker'];
  const METHOD_LABELS = {
    pan: 'Сковорода', airfryer: 'Аэрогриль', pot: 'Кастрюля', multicooker: 'Мультиварка',
  };

  const DISH_WORDS = {
    soup: ['суп', 'борщ', 'щи ', 'гаспачо', 'бульон', 'отвар', 'похлебк'],
    porridge: ['каш', 'пшен', 'овсян', 'греч', 'рис'],
    casserole: ['запеканк', 'запеч', 'гратен'],
    salad: ['салат', 'винегрет'],
    baking: ['пирог', 'хлеб', 'булк', 'печен', 'торт', 'кекс', 'блин', 'ватрушк'],
  };

  const SEASON_WORDS = {
    0: ['свёкл', 'капуст', 'картофел', 'морков', 'тыкв', 'груш'],
    1: ['свёкл', 'капуст', 'картофел', 'морков', 'тыкв'],
    2: ['щавел', 'зелен', 'морков', 'капуст'],
    3: ['щавел', 'зелен', 'редис', 'яйц'],
    4: ['огурц', 'помидор', 'кабачк', 'зелен', 'редис'],
    5: ['огурц', 'помидор', 'кабачк', 'ягод', 'баклажан'],
    6: ['огурц', 'помидор', 'кабачк', 'ягод', 'баклажан', 'кукуруз'],
    7: ['помидор', 'огурц', 'кабачк', 'баклажан', 'ягод', 'груш'],
    8: ['яблок', 'груш', 'тыкв', 'капуст', 'морков'],
    9: ['тыкв', 'яблок', 'груш', 'гриб', 'капуст'],
    10: ['тыкв', 'капуст', 'картофел', 'гриб', 'клюкв'],
    11: ['свёкл', 'капуст', 'картофел', 'мандарин', 'апельсин'],
  };

  const state = {
    loaded: false,
    meta: { categories: [] },
    cards: [],
    full: {},
    byId: new Map(),
    error: null,
    promise: null,
  };

  function norm(value) {
    return String(value || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/gi, ' ').trim();
  }

  function productWords(value) {
    return norm(value).split(' ').filter(Boolean);
  }

  async function getJSON(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Не удалось загрузить данные: ' + url);
    return response.json();
  }

  async function load() {
    if (state.loaded) return state;
    if (state.promise) return state.promise;
    state.promise = (async () => {
      const [meta, cards, ...groups] = await Promise.all([
        getJSON('/data/meta.json'),
        getJSON('/data/cards.json'),
        ...METHODS.map((method) => getJSON(`/data/recipes-${method}.json`)),
      ]);
      state.meta = meta || state.meta;
      state.cards = shuffle((cards && cards.items) || []);
      METHODS.forEach((method, index) => {
        const items = ((groups[index] || {}).items) || [];
        state.full[method] = items;
        items.forEach((recipe) => state.byId.set(recipe.id, recipe));
      });
      state.loaded = true;
      return state;
    })().catch((error) => {
      state.error = error;
      state.promise = null;
      throw error;
    });
    return state.promise;
  }

  async function getRecipe(id) {
    if (!state.loaded) {
      try { await load(); } catch { /* fallback к API */ }
    }
    if (state.byId.has(id)) return state.byId.get(id);
    const response = await fetch(`/api/recipe/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error('Рецепт не найден');
    return response.json();
  }

  function featured(card) {
    return (Number(card.popularity) || 0) + (card.source === 'UniTools' ? 90000 : 0);
  }

  const HEALTHY_CATEGORY = 'Правильное питание';

  function healthyMatch(card) {
    const calories = Number(card.calories);
    if (!calories || calories > 320) return false;
    if (card.category === 'Десерты' || card.category === 'Выпечка') return false;
    const text = norm(`${card.title || ''} ${(card.tags || []).join(' ')} ${(card.ing || []).join(' ')} ${card.desc || ''}`);
    if (/жарен|фритюр|кляр|паниров|пицц|колбас|сосиск|кетчуп|майонез|фастфуд|чипс|шаурм|бургер|чебурек|свинин|копчен|сало|бекон|грудинк|жирн|торт|пончик|хворост|самса|пирог|штрудель|кекс|печенье|пряник|булоч|круассан/.test(text)) return false;
    return /салат|суп|овощ|запеч|вар|паров|напар|диет|постн|полезн|творог|йогурт|каша|рыб|куриц|индейк|гречк|овсян|ягод|фрукт|кисель|компот|бульон|закуск/.test(text);
  }

  function shuffle(items) {
    const list = Array.isArray(items) ? items.slice() : [];
    for (let index = list.length - 1; index > 0; index -= 1) {
      const other = Math.floor(Math.random() * (index + 1));
      [list[index], list[other]] = [list[other], list[index]];
    }
    return list;
  }

  function dishMatch(dish, card) {
    const words = DISH_WORDS[dish] || [];
    if (!words.length) return true;
    const text = norm(`${card.title || ''} ${card.desc || ''}`);
    return words.some((word) => text.includes(norm(word)));
  }

  function seasonMatch(card) {
    const words = SEASON_WORDS[new Date().getMonth()] || [];
    if (!words.length) return true;
    const text = norm((card.ing || []).join(' '));
    return words.some((word) => text.includes(norm(word)));
  }

  function filter(options = {}) {
    const {
      query = '', category = '', cuisine = '', method = '',
      maxMinutes = 0, maxCalories = 0, dish = '', season = false,
      history = null, favorites = null, sort = 'popular',
      offset = 0, limit = 24,
    } = options;
    const q = norm(query);
    let found = state.cards.filter((card) => {
      if (method && card.method !== method) return false;
      if (maxMinutes && card.minutes != null && Number(card.minutes) > Number(maxMinutes)) return false;
      if (maxCalories && card.calories != null && Number(card.calories) > Number(maxCalories)) return false;
      if (dish && !dishMatch(dish, card)) return false;
      if (season && !seasonMatch(card)) return false;
      if (favorites && !favorites.includes(card.id)) return false;
      if (history && !history.includes(card.id)) return false;
      if (category === HEALTHY_CATEGORY) {
        if (!healthyMatch(card)) return false;
      } else if (category && card.category !== category) return false;
      if (cuisine && card.cuisine !== cuisine) return false;
      if (q) {
        const text = norm([
          card.title, card.desc, (card.tags || []).join(' '), (card.ing || []).join(' '),
        ].join(' '));
        if (!text.includes(q)) return false;
      }
      return true;
    });

    found = found.sort((a, b) => {
      if (q) {
        const aTitle = norm(a.title).includes(q) ? 1 : 0;
        const bTitle = norm(b.title).includes(q) ? 1 : 0;
        if (aTitle !== bTitle) return bTitle - aTitle;
      }
      if (sort === 'fast') {
        const aTime = Number(a.minutes) || 9999;
        const bTime = Number(b.minutes) || 9999;
        if (aTime !== bTime) return aTime - bTime;
      }
      if (sort === 'az') return String(a.title).localeCompare(String(b.title), 'ru');
      /* Популярные рецепты идут в случайном порядке, который задаётся один раз при загрузке. */
      return 0;
    });

    const start = Math.max(0, Math.min(Number(offset) || 0, found.length));
    const size = Math.max(1, Math.min(Number(limit) || 24, 48));
    return { items: found.slice(start, start + size), total: found.length, offset: start, limit: size };
  }

  function fullCard(recipe) {
    const method = recipe.primaryMethod || (recipe.methods || [])[0] || '';
    const calories = (recipe.nutrition || {}).calories;
    return {
      id: recipe.id,
      title: recipe.title,
      image: recipe.image || null,
      category: recipe.category,
      cuisine: recipe.cuisine || null,
      minutes: recipe.minutes,
      servings: recipe.servings,
      calories: calories === '-' ? null : calories,
      nutritionBasis: recipe.nutritionBasis || null,
      source: recipe.source,
      icon: recipe.icon || null,
      method,
      methodLabel: METHOD_LABELS[method] || '',
      tags: (recipe.tags || []).slice(0, 4),
      ing: (recipe.ingredients || []).slice(0, 14).map((item) => item.name || ''),
      desc: String(recipe.description || '').slice(0, 180),
      popularity: recipe.popularity || 0,
    };
  }

  function productInIngredient(keys, ingredientName) {
    const words = productWords(ingredientName);
    if (!words.length) return false;
    return keys.some((key) => {
      const parts = key.split(' ').filter(Boolean);
      if (!parts.length) return false;
      return parts.every((part) => words.some((word) => word.startsWith(part) || (part.length >= 4 && part.startsWith(word))));
    });
  }

  function scaledIngredients(recipe, targetServings) {
    const base = Math.max(1, Number(recipe.servings) || 4);
    const factor = targetServings / base;
    return (recipe.ingredients || []).map((item) => {
      if (item.qty == null) return { name: item.name, original: item.original || '', unit: item.unit || '' };
      const ratio = item.scaling === 'fixed' ? 1 : item.scaling === 'damped' ? 1 + (factor - 1) * 0.6 : factor;
      const value = item.qty * ratio;
      const rounded = Math.abs(value) >= 20 ? Math.round(value) : Math.round(value * 10) / 10;
      return {
        name: item.name, qty: rounded, unit: item.unit || '',
        original: `${String(rounded).replace('.', ',')} ${item.unit || ''}`.trim(),
        scaling: item.scaling || 'linear',
      };
    });
  }

  function match(products = [], method = '', servings = 4) {
    if (!Array.isArray(products) || !products.length) return [];
    const groups = [];
    for (const product of products) {
      const values = Array.isArray(product.keys) && product.keys.length ? product.keys : [product.key || product];
      const keys = values.map((value) => productWords(value).join(' ')).filter((key) => key.length >= 3);
      if (keys.length) groups.push({
        id: String(product.key || product.id || product.name || keys[0]),
        keys,
        name: String(product.name || ''),
      });
    }
    if (!groups.length) return [];

    const target = Math.max(1, Math.min(24, Math.round(Number(servings) || 4)));
    const results = [];
    for (const recipe of state.byId.values()) {
      const recipeMethod = recipe.primaryMethod || (recipe.methods || [])[0];
      if (method && recipeMethod !== method) continue;
      const names = (recipe.ingredients || []).map((item) => norm(item.name));
      const used = new Set();
      const covered = [];
      let ok = true;
      for (const group of groups) {
        const hit = names.findIndex((name, index) => !used.has(index) && productInIngredient(group.keys, name));
        if (hit < 0) { ok = false; break; }
        used.add(hit);
        covered.push(group.name || group.id);
      }
      if (!ok) continue;
      results.push({
        ...fullCard(recipe),
        servings: target,
        ingredients: scaledIngredients(recipe, target),
        covered,
        extras: (recipe.ingredients || []).length - used.size,
        score: 100,
      });
    }
    return results
      .sort((a, b) => a.extras - b.extras || featured(b) - featured(a) || a.title.localeCompare(b.title, 'ru'))
      .slice(0, 80);
  }

  window.RecipeData = {
    state, norm, load, getRecipe, filter, match, fullCard, healthyMatch,
    METHODS, METHOD_LABELS, HEALTHY_CATEGORY,
  };
})();
