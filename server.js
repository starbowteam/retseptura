/* Рецептура — маленький сервер без внешних зависимостей.
 * Раздаёт приложение и делает запросы к Поварешке через Zveno AI.
 * Ключ ИИ читается только из .env / переменных окружения и никогда не уходит в браузер.
 */

'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

try { process.loadEnvFile('.env'); } catch { /* .env необязателен, можно передать переменные окружения */ }

const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.ZVENO_BASE_URL || process.env.AI_BASE_URL || 'https://api.zveno.ai/v1').replace(/\/$/, '');
const API_KEY = process.env.ZVENO_API_KEY || process.env.AI_API_KEY || '';
const MODEL = process.env.ZVENO_MODEL || process.env.AI_MODEL || 'deepseek/deepseek-v4.1-flash';
const AI_TIMEOUT = Number(process.env.AI_TIMEOUT || 40000);

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA_FILE = path.join(ROOT, 'data', 'recipes.json');

const SYSTEM_PROMPT = [
  'Ты — Поварешка, добрый и уважительный помощник по кухне.',
  'Отвечай только по-русски, простым и понятным языком, короткими предложениями, обычно 2–5 предложений.',
  'Обращайся на «вы». Будь теплой, но деловой: пользователь любит готовить и ценит ясные советы.',
  'Давай конкретные меры, время и последовательность действий, если это нужно.',
  'Не используй смайлики, эмодзи, звёздочки, решётки и никакую другую разметку. Только обычный текст.',
  'Если вопрос не связан с готовкой, вежливо скажи, что ты поможешь с рецептом или кухонным вопросом.',
  'Не выдумывай непроверенные медицинские советы. При сомнениях посоветуйте свежесть продуктов и осторожность.',
].join(' ');

const RECIPE_PROMPT = [
  'Ты — Поварешка. Придумай конкретный домашний рецепт, а не набор общих фраз.',
  'Используй только перечисленные пользователем продукты. Не добавляй другие продукты, даже соль, перец, масло или воду, если их не выбрали.',
  'Учитывай выбранный вид готовки: действия должны подходить именно ему. Если продуктов мало, придумай простой, но правдоподобный способ их соединить.',
  'Каждый шаг должен быть отдельным действием с конкретным предметом, приёмом и временем или признаком готовности.',
  'Не пиши шаблоны вроде «подготовьте продукты», «перемешайте всё», «подавайте горячим», «готовьте до готовности».',
  'Не повторяй один и тот же шаг разными словами. Опиши последовательность так, чтобы человек действительно смог готовить.',
  'Название придумай короткое, образное и смешное: с игрой слов, персонажем или неожиданным сравнением. Не перечисляй продукты через запятую и не пиши сухо «Рецепт из картофеля и моркови».',
  'Примеры стиля: «Картошка пошла в поход к моркови», «Лук признался в любви кастрюле», «Суп, который обогнал соседа по лестнице».',
  'Отвечай только по-русски, без разметки, эмодзи и пояснений вне формата.',
  'Соблюди формат строго:',
  'Название: ...',
  'Время: число минут',
  'Калории: число на порцию',
  'Белки: число граммов на порцию',
  'Жиры: число граммов на порцию',
  'Углеводы: число граммов на порцию',
  'Шаги: 1. конкретное действие; 2. конкретное действие; 3. конкретное действие',
].join('\n');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

let DATA = { meta: {}, recipes: [] };
try {
  DATA = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
} catch (error) {
  console.error('Не удалось прочитать data/recipes.json. Запустите: python tools/fetch_datasets.py');
  console.error(error.message);
}

const RECIPES = DATA.recipes || [];
const BY_ID = new Map(RECIPES.map((recipe) => [recipe.id, recipe]));
const HEALTHY_CATEGORY = 'Правильное питание';

function healthyMatch(recipe) {
  const calories = Number(recipe.nutrition?.calories);
  if (!calories || calories > 320) return false;
  if (recipe.category === 'Десерты' || recipe.category === 'Выпечка') return false;
  const ingredients = (recipe.ingredients || []).map((item) => item.name || item).join(' ');
  const text = norm(`${recipe.title || ''} ${(recipe.tags || []).join(' ')} ${ingredients} ${recipe.description || ''}`);
  if (/жарен|фритюр|кляр|паниров|пицц|колбас|сосиск|кетчуп|майонез|фастфуд|чипс|шаурм|бургер|чебурек|свинин|копчен|сало|бекон|грудинк|жирн|торт|пончик|хворост|самса|пирог|штрудель|кекс|печенье|пряник|булоч|круассан/.test(text)) return false;
  return /салат|суп|овощ|запеч|вар|паров|напар|диет|постн|полезн|творог|йогурт|каша|рыб|куриц|индейк|гречк|овсян|ягод|фрукт|кисель|компот|бульон|закуск/.test(text);
}

const CATEGORIES = [...new Set([...RECIPES.map((recipe) => recipe.category).filter(Boolean), HEALTHY_CATEGORY])]
  .sort((a, b) => a.localeCompare(b, 'ru'));

function norm(value) {
  return String(value || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/gi, ' ').trim();
}

function card(recipe) {
  return {
    id: recipe.id,
    title: recipe.title,
    image: recipe.image || null,
    category: recipe.category,
    cuisine: recipe.cuisine || null,
    minutes: recipe.minutes,
    servings: recipe.servings,
    calories: recipe.nutrition?.calories || null,
    nutritionBasis: recipe.nutritionBasis || null,
    source: recipe.source,
    icon: recipe.icon || null,
    method: recipe.primaryMethod || recipe.methods?.[0] || null,
    methodLabel: METHOD_LABELS[recipe.primaryMethod || recipe.methods?.[0]] || '',
    tags: (recipe.tags || []).slice(0, 4),
  };
}

function featured(recipe) {
  return recipe.popularity + (recipe.source === 'UniTools' ? 90000 : 0);
}

function listRecipes({ query = '', category = '', cuisine = '', method = '', offset = 0, limit = 24 } = {}) {
  const q = norm(query);
  let found = RECIPES.filter((recipe) => {
    if (category === HEALTHY_CATEGORY) {
      if (!healthyMatch(recipe)) return false;
    } else if (category && recipe.category !== category) return false;
    if (cuisine && recipe.cuisine !== cuisine) return false;
    if (method && !methodMatches(recipe, method)) return false;
    if (!q) return true;
    if (norm(recipe.title).includes(q)) return true;
    if (norm(recipe.description).includes(q)) return true;
    if ((recipe.tags || []).some((tag) => norm(tag).includes(q))) return true;
    return (recipe.ingredients || []).some((item) => norm(item.name).includes(q));
  });
  found = found.sort((a, b) => {
    if (q) {
      const aTitle = norm(a.title).includes(q) ? 1 : 0;
      const bTitle = norm(b.title).includes(q) ? 1 : 0;
      if (aTitle !== bTitle) return bTitle - aTitle;
    }
    return featured(b) - featured(a) || a.title.localeCompare(b.title, 'ru');
  });
  const start = Math.max(0, Math.min(Number(offset) || 0, found.length));
  const size = Math.max(1, Math.min(Number(limit) || 24, 48));
  return { items: found.slice(start, start + size).map(card), total: found.length, offset: start, limit: size };
}

const METHOD_LABELS = { pan: 'Сковорода', airfryer: 'Аэрогриль', pot: 'Кастрюля', multicooker: 'Мультиварка' };

/* Подбор «Свой рецепт»: показываем только рецепты, где есть ВСЕ выбранные продукты.
 * Процент честный: 100% означает полное покрытие выбора, а не сходство по одному продукту.
 * Вид готовки — жёсткий фильтр по основному способу из рецепта.
 */
function productWords(value) {
  return norm(value).split(' ').filter(Boolean);
}

function productInIngredient(keys, ingredientName) {
  const words = productWords(ingredientName);
  if (words.length === 0) return false;
  return keys.some((key) => {
    const parts = key.split(' ').filter(Boolean);
    if (parts.length === 0) return false;
    return parts.every((part) => words.some((word) => word.startsWith(part) || (part.length >= 4 && part.startsWith(word))));
  });
}

function methodMatches(recipe, method) {
  if (!method || !METHOD_LABELS[method]) return true;
  if (recipe.primaryMethod) return recipe.primaryMethod === method;
  return (recipe.methods || []).includes(method);
}

function scaledIngredients(recipe, targetServings) {
  const base = Math.max(1, Number(recipe.servings) || 4);
  const factor = base > 0 ? targetServings / base : 1;
  return (recipe.ingredients || []).map((item) => {
    if (item.qty == null) return { name: item.name, original: item.original || '', unit: item.unit || '' };
    const fixed = item.scaling === 'fixed';
    const damped = item.scaling === 'damped';
    const ratio = fixed ? 1 : damped ? 1 + (factor - 1) * 0.6 : factor;
    const value = item.qty * ratio;
    const rounded = Math.abs(value) >= 20 ? Math.round(value) : Math.round(value * 10) / 10;
    return {
      name: item.name,
      qty: rounded,
      unit: item.unit || '',
      original: `${String(rounded).replace('.', ',')} ${item.unit || ''}`.trim(),
      scaling: item.scaling || 'linear',
    };
  });
}

function matchRecipes({ products = [], method = '', servings = 4 } = {}) {
  if (!Array.isArray(products) || products.length === 0) return [];
  const groups = [];
  for (const product of products) {
    const values = Array.isArray(product?.keys) && product.keys.length ? product.keys : [product?.key || product];
    const keys = values.map((value) => norm(value).split(' ').filter(Boolean).join(' ')).filter((key) => key.length >= 3);
    if (keys.length) groups.push({ id: String(product?.key || product?.id || product?.name || keys[0]), keys, name: String(product?.name || '') });
  }
  if (groups.length === 0) return [];
  const targetServings = Math.max(1, Math.min(24, Math.round(Number(servings) || 4)));

  const results = [];
  for (const recipe of RECIPES) {
    if (!methodMatches(recipe, method)) continue;
    const ingredients = recipe.ingredients || [];
    const names = ingredients.map((item) => norm(item.name));
    const covered = [];
    const usedIngredients = new Set();
    let ok = true;
    for (const group of groups) {
      const hit = names.findIndex((name, index) => !usedIngredients.has(index) && productInIngredient(group.keys, name));
      if (hit < 0) { ok = false; break; }
      usedIngredients.add(hit);
      covered.push(group.name || group.id);
    }
    if (!ok) continue;
    const extras = ingredients.length - usedIngredients.size;
    results.push({
      ...card(recipe),
      servings: targetServings,
      ingredients: scaledIngredients(recipe, targetServings),
      method: recipe.primaryMethod || recipe.methods?.[0] || null,
      methodLabel: METHOD_LABELS[recipe.primaryMethod || recipe.methods?.[0]] || '',
      covered,
      extras,
      score: 100,
    });
  }
  return results
    .sort((a, b) => a.extras - b.extras || featured(b) - featured(a) || a.title.localeCompare(b.title, 'ru'))
    .slice(0, 80);
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, maxBytes = 20000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Слишком большой запрос'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(new Error('Некорректный JSON')); }
    });
    req.on('error', reject);
  });
}

const replyCache = new Map();
const REPLY_TTL = 10 * 60 * 1000;
function cacheGet(key) {
  const entry = replyCache.get(key);
  if (!entry || Date.now() > entry.expires) { replyCache.delete(key); return null; }
  return entry.text;
}
function cacheSet(key, text) {
  if (replyCache.size > 100) replyCache.delete(replyCache.keys().next().value);
  replyCache.set(key, { text, expires: Date.now() + REPLY_TTL });
}

const rateLimit = new Map();
function allowChat(ip) {
  const now = Date.now();
  const entry = rateLimit.get(ip) || { count: 0, reset: now + 60000 };
  if (now > entry.reset) { entry.count = 0; entry.reset = now + 60000; }
  entry.count += 1;
  rateLimit.set(ip, entry);
  return entry.count <= 25;
}

async function handleChat(req, res) {
  if (!API_KEY) return sendJson(res, 503, { error: 'Ключ ИИ не настроен. Укажите ZVENO_API_KEY в .env.' });
  if (!allowChat(req.socket.remoteAddress || 'unknown')) {
    return sendJson(res, 429, { error: 'Слишком много вопросов за минуту. Подождите немного.' });
  }
  let body;
  try { body = await readBody(req); } catch (error) { return sendJson(res, 400, { error: error.message }); }
  const mode = body.mode === 'recipe' ? 'recipe' : 'chat';
  const messages = (body.messages || [])
    .filter((message) => message && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string')
    .slice(-20)
    .map((message) => ({ role: message.role, content: message.content.slice(0, 2500) }));
  if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
    return sendJson(res, 400, { error: 'Напишите вопрос Поварешке.' });
  }
  let system = mode === 'recipe' ? RECIPE_PROMPT : SYSTEM_PROMPT;
  if (mode === 'chat' && body.recipe && typeof body.recipe.title === 'string') {
    const ingredients = Array.isArray(body.recipe.ingredients)
      ? body.recipe.ingredients.slice(0, 30).map((item) => item.name).join(', ')
      : '';
    system += ` Сейчас открыт рецепт «${body.recipe.title.slice(0, 150)}». Ингредиенты: ${ingredients.slice(0, 1000)}. Учитывайте это, если вопрос относится к рецепту.`;
  }
  const fullMessages = [{ role: 'system', content: system }, ...messages];
  const key = [mode, fullMessages.map((message) => `${message.role}:${message.content}`).join('\n')].join('|');
  const cached = cacheGet(key);
  if (cached) return sendJson(res, 200, { text: cached, cached: true });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), AI_TIMEOUT);
  try {
    const response = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        'content-type': 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: MODEL,
        max_tokens: mode === 'recipe' ? 6000 : 1200,
        temperature: mode === 'recipe' ? 0.4 : 0.2,
        messages: fullMessages,
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      const detail = data?.error?.message || data?.message || response.statusText;
      return sendJson(res, 502, { error: `Поварешка пока не отвечает: ${String(detail).slice(0, 250)}` });
    }
    const text = (data.choices || []).map((choice) => choice.message?.content || '').join('\n').trim();
    const answer = text || 'Попробуйте задать вопрос ещё раз.';
    cacheSet(key, answer);
    return sendJson(res, 200, { text: answer });
  } catch (error) {
    if (error && error.name === 'AbortError') {
      return sendJson(res, 504, { error: 'Поварешка не ответила вовремя. Попробуйте ещё раз.' });
    }
    return sendJson(res, 502, { error: 'Не удалось связаться с Поварешкой. Проверьте интернет и настройки.' });
  } finally {
    clearTimeout(timeout);
  }
}

function serveStatic(req, res, pathname) {
  const relative = decodeURIComponent(pathname === '/' ? '/index.html' : pathname).replace(/^\/+/, '');
  const filePath = path.resolve(PUBLIC, relative);
  if (!filePath.startsWith(PUBLIC + path.sep) && filePath !== path.join(PUBLIC, 'index.html')) {
    res.writeHead(403); return res.end('Forbidden');
  }
  fs.stat(filePath, (error, stat) => {
    if (error || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Не найдено');
    }
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Cache-Control': relative.startsWith('vendor/') ? 'public, max-age=604800' : 'no-cache' };
    const accept = String(req.headers['accept-encoding'] || '');
    if (accept.includes('gzip') && /\.(html|css|js|json|svg|webmanifest)$/.test(filePath)) {
      res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip' });
      fs.createReadStream(filePath).pipe(zlib.createGzip()).pipe(res);
      return;
    }
    res.writeHead(200, { ...headers, 'Content-Length': stat.size });
    fs.createReadStream(filePath).pipe(res);
  });
}

const handler = async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  try {
    if (pathname === '/api/meta') {
      return sendJson(res, 200, { meta: DATA.meta, categories: CATEGORIES, total: RECIPES.length });
    }
    if (pathname === '/api/recipes') {
      const params = url.searchParams;
      return sendJson(res, 200, listRecipes({
        query: params.get('query') || '',
        category: params.get('category') || '',
        cuisine: params.get('cuisine') || '',
        method: params.get('method') || '',
        offset: params.get('offset') || 0,
        limit: params.get('limit') || 24,
      }));
    }
    if (pathname.startsWith('/api/recipe/')) {
      const id = decodeURIComponent(pathname.slice('/api/recipe/'.length));
      const recipe = BY_ID.get(id);
      return recipe ? sendJson(res, 200, recipe) : sendJson(res, 404, { error: 'Рецепт не найден' });
    }
    if (pathname === '/api/match' && req.method === 'POST') {
      let body;
      try { body = await readBody(req); } catch (error) { return sendJson(res, 400, { error: error.message }); }
      const items = matchRecipes(body);
      return sendJson(res, 200, { items, total: items.length });
    }
    if (pathname === '/api/chat' && req.method === 'POST') {
      return await handleChat(req, res);
    }
    if (pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'Неизвестный адрес' });
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return serveStatic(req, res, pathname);
  } catch (error) {
    console.error(error);
    return sendJson(res, 500, { error: 'Внутренняя ошибка сервера' });
  }
};

if (require.main === module) {
  const server = http.createServer(handler);
  server.listen(PORT, () => {
    console.log(`Рецептура готова: http://localhost:${PORT}`);
    console.log(`Рецептов: ${RECIPES.length}. Модель ИИ: ${MODEL}. Ключ: ${API_KEY ? 'настроен' : 'НЕ настроен'}`);
  });
}

module.exports = handler;
