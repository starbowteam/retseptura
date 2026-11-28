/* Разнообразие иконок: продукты, рецепты и шаги готовки.
 * Только бесплатные Font Awesome — без эмодзи и платных иконок.
 */
(function () {
  'use strict';

  function norm(value) {
    return String(value || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/gi, ' ').trim();
  }

  function hash(value) {
    let result = 0;
    const text = String(value || '');
    for (let index = 0; index < text.length; index += 1) {
      result = (result * 31 + text.charCodeAt(index)) | 0;
    }
    return Math.abs(result);
  }

  function pick(icons, seed) {
    return icons[hash(seed) % icons.length];
  }

  /* Иконки продуктов: у каждого продукта своя или близкая по смыслу. */
  const PRODUCT_GROUPS = {
    'fa-carrot': 'potato carrot zucchini eggplant beet radish pumpkin turnip',
    'fa-leaf': 'onion cucumber cabbage spinach lettuce celery dill parsley basil ginger leek bay-leaf oregano thyme rosemary tea',
    'fa-seedling': 'green-onion garlic cauliflower asparagus peas beans garlic-green nuts walnuts almonds sesame poppy sunflower-seeds cardamom',
    'fa-spa': 'broccoli mushrooms',
    'fa-apple-whole': 'tomato pear avocado pineapple coconut olives watermelon melon',
    'fa-apple': 'banana grapes strawberry raspberry currant cranberry cherry plum apricot peach kiwi dried-apricots prunes dates',
    'fa-lemon': 'lemon orange mandarin lime citric-acid lemon-juice',
    'fa-jar': 'tomato-paste pickled-cucumber sauerkraut sour-cream butter yogurt mayonnaise jam mustard ketchup',
    'fa-jar-wheat': 'honey condensed-milk',
    'fa-egg': 'eggs',
    'fa-cheese': 'cottage-cheese cheese parmesan mozzarella feta',
    'fa-oil-can': 'vegetable-oil',
    'fa-glass-water': 'milk cream kefir ryazhenka broth juice',
    'fa-droplet': 'water',
    'fa-wine-bottle': 'wine brandy',
    'fa-wine-glass': 'wine',
    'fa-beer-mug-empty': 'beer',
    'fa-mug-hot': 'cocoa',
    'fa-coffee': 'coffee',
    'fa-wheat-awn': 'corn semolina oats flour couscous bulgur',
    'fa-bowl-rice': 'rice caviar',
    'fa-bowl-food': 'pasta noodles minced-meat',
    'fa-plate-wheat': 'spaghetti',
    'fa-bread-slice': 'bread breadcrumbs',
    'fa-cookie-bite': 'cookies',
    'fa-candy-cane': 'sugar chocolate',
    'fa-flask': 'starch yeast baking-powder vanilla salt turmeric soy-sauce vinegar gelatin',
    'fa-mortar-pestle': 'cinnamon cloves paprika',
    'fa-pepper-hot': 'pepper-sweet pepper-hot black-pepper',
    'fa-bone': 'beef pork lamb bones',
    'fa-drumstick-bite': 'chicken chicken-breast chicken-wings turkey duck goose liver',
    'fa-hotdog': 'sausage sausages',
    'fa-bacon': 'bacon ham',
    'fa-fish': 'fish cod pike herring tuna sprats',
    'fa-fish-fins': 'salmon trout',
    'fa-shrimp': 'shrimp crab',
    'fa-cuttlefish': 'mussels squid',
  };
  const PRODUCT_ICONS = {};
  Object.entries(PRODUCT_GROUPS).forEach(([icon, ids]) => {
    ids.split(' ').filter(Boolean).forEach((id) => { PRODUCT_ICONS[id] = icon; });
  });
  const PRODUCT_FALLBACK = {
    'Овощи': 'fa-carrot', 'Фрукты': 'fa-apple', 'Молочное': 'fa-jar', 'Мясо': 'fa-drumstick-bite',
    'Рыба': 'fa-fish', 'Крупы': 'fa-wheat-awn', 'Специи': 'fa-flask', 'Прочее': 'fa-bowl-food',
  };

  /* Рецепты: сначала точные совпадения, потом общая категория. */
  const RECIPE_RULES = [
    { icons: ['fa-bowl-food', 'fa-bowl-rice', 'fa-kitchen-set'], words: ['борщ', 'суп', 'похлебк', 'гаспачо', 'бульон', 'рассольник', 'солянк', 'отвар'] },
    { icons: ['fa-bowl-rice', 'fa-wheat-awn'], words: ['каш', 'пшен', 'овсян', 'греч', 'рис'] },
    { icons: ['fa-plate-wheat', 'fa-bowl-food', 'fa-utensil-spoon'], words: ['спагетт', 'макар', 'паст', 'лапш', 'вермишел'] },
    { icons: ['fa-pizza-slice'], words: ['пицц'] },
    { icons: ['fa-burger', 'fa-bread-slice'], words: ['бургер', 'сэндвич', 'гамбургер'] },
    { icons: ['fa-hotdog', 'fa-bacon'], words: ['хот дог', 'сосис', 'колбас'] },
    { icons: ['fa-bacon', 'fa-drumstick-bite', 'fa-bone'], words: ['бекон', 'ветчин', 'сало', 'говядин', 'свин', 'баранин', 'фарш', 'куриц', 'цыпл', 'индейк', 'утк', 'гус'] },
    { icons: ['fa-fish', 'fa-fish-fins', 'fa-shrimp', 'fa-cuttlefish'], words: ['рыб', 'лосос', 'форел', 'треск', 'щук', 'сельд', 'тунец', 'кревет', 'миди', 'кальмар', 'краб'] },
    { icons: ['fa-egg'], words: ['яйц', 'омлет', 'яичниц'] },
    { icons: ['fa-cheese'], words: ['сыр', 'творог', 'брынз', 'моцарелл', 'пармезан'] },
    { icons: ['fa-bread-slice', 'fa-wheat-awn', 'fa-plate-wheat'], words: ['хлеб', 'булк', 'батон', 'пирог', 'блин', 'олад', 'кекс', 'ватрушк', 'тесто'] },
    { icons: ['fa-cookie-bite', 'fa-candy-cane', 'fa-ice-cream'], words: ['торт', 'печен', 'десерт', 'шоколад', 'морожен', 'халв', 'варень', 'джем'] },
    { icons: ['fa-bowl-food', 'fa-cuttlefish', 'fa-shrimp', 'fa-pizza-slice'], words: ['салат', 'винегрет', 'закуск', 'паштет'] },
    { icons: ['fa-carrot', 'fa-leaf', 'fa-pepper-hot', 'fa-jar', 'fa-seedling'], words: ['кабач', 'баклажан', 'помидор', 'огурц', 'морков', 'картоф', 'капуст', 'шпинат', 'тыкв', 'свекл', 'гриб', 'чеснок', 'лук'] },
    { icons: ['fa-apple-whole', 'fa-lemon', 'fa-apple'], words: ['яблок', 'груш', 'лимон', 'апельсин', 'мандарин', 'банан', 'виноград', 'клубник', 'малин', 'вишн', 'арбуз', 'дын'] },
    { icons: ['fa-mug-hot', 'fa-coffee', 'fa-wine-glass', 'fa-beer-mug-empty', 'fa-glass-water'], words: ['чай', 'кофе', 'какао', 'вино', 'пиво', 'сок', 'молок', 'компот', 'морс', 'напит'] },
    { icons: ['fa-fire-burner', 'fa-wind', 'fa-kitchen-set', 'fa-gear'], words: ['гриль', 'шашлык', 'жар', 'запеч', 'духовк', 'аэрогрил', 'мультиварк', 'сковор'] },
    { icons: ['fa-flask', 'fa-jar', 'fa-mortar-pestle'], words: ['соус', 'спец', 'приправ', 'маринад', 'уксус', 'горчиц', 'кетчуп'] },
  ];
  const CATEGORY_ICONS = {
    'Супы': 'fa-bowl-food', 'Салаты': 'fa-leaf', 'Завтраки': 'fa-egg', 'Выпечка': 'fa-bread-slice',
    'Десерты': 'fa-cookie-bite', 'Мясо': 'fa-drumstick-bite', 'Рыба': 'fa-fish', 'Овощи': 'fa-carrot',
    'Напитки': 'fa-mug-hot', 'Основное': 'fa-plate-wheat', 'Свой рецепт': 'fa-wand-magic-sparkles',
    'Русская кухня': 'fa-bowl-food',
  };
  const CATEGORY_PALETTE = {
    'Супы': ['fa-bowl-food', 'fa-bowl-rice', 'fa-kitchen-set', 'fa-utensil-spoon', 'fa-jar'],
    'Салаты': ['fa-leaf', 'fa-seedling', 'fa-carrot', 'fa-pepper-hot', 'fa-bowl-food'],
    'Завтраки': ['fa-egg', 'fa-bread-slice', 'fa-cheese', 'fa-wheat-awn', 'fa-cookie-bite'],
    'Мясо': ['fa-drumstick-bite', 'fa-bacon', 'fa-bone', 'fa-hotdog', 'fa-burger'],
    'Рыба': ['fa-fish', 'fa-fish-fins', 'fa-shrimp', 'fa-cuttlefish'],
    'Овощи': ['fa-carrot', 'fa-leaf', 'fa-pepper-hot', 'fa-jar', 'fa-seedling'],
    'Выпечка': ['fa-bread-slice', 'fa-wheat-awn', 'fa-cookie-bite', 'fa-plate-wheat', 'fa-candy-cane'],
    'Десерты': ['fa-cookie-bite', 'fa-candy-cane', 'fa-ice-cream', 'fa-mug-hot', 'fa-cheese'],
    'Напитки': ['fa-mug-hot', 'fa-coffee', 'fa-wine-glass', 'fa-beer-mug-empty', 'fa-glass-water'],
    'Основное': ['fa-plate-wheat', 'fa-bowl-food', 'fa-utensils', 'fa-utensil-spoon', 'fa-bowl-rice', 'fa-pizza-slice'],
    'Русская кухня': ['fa-bowl-food', 'fa-bowl-rice', 'fa-plate-wheat', 'fa-egg', 'fa-jar'],
    'Свой рецепт': ['fa-wand-magic-sparkles', 'fa-bowl-food', 'fa-plate-wheat', 'fa-kitchen-set'],
  };

  const STEP_RULES = [
    { icons: ['fa-carrot', 'fa-leaf', 'fa-seedling'], words: ['нареж', 'очист', 'помой', 'промой', 'натри', 'измельч'] },
    { icons: ['fa-blender', 'fa-mortar-pestle', 'fa-utensil-spoon'], words: ['блендер', 'миксер', 'взбей', 'пробей', 'перемеш', 'смеш'] },
    { icons: ['fa-fire-burner'], words: ['сковор', 'обжар', 'подрумян', 'фритюр', 'жар'] },
    { icons: ['fa-wind'], words: ['духовк', 'запек', 'аэрогрил', 'гриль'] },
    { icons: ['fa-kitchen-set'], words: ['кастрюл', 'кипят', 'варк', 'суп', 'борщ', 'томи'] },
    { icons: ['fa-gear'], words: ['мультиварк'] },
    { icons: ['fa-egg'], words: ['яйц', 'желтк', 'белок', 'омлет'] },
    { icons: ['fa-cheese'], words: ['сыр', 'сметана', 'творог', 'масло сливоч'] },
    { icons: ['fa-oil-can'], words: ['масло', 'маслом'] },
    { icons: ['fa-fish', 'fa-shrimp', 'fa-fish-fins'], words: ['рыб', 'лосос', 'кревет', 'форел'] },
    { icons: ['fa-drumstick-bite', 'fa-bacon'], words: ['куриц', 'мясо', 'говядин', 'свин', 'фарш', 'бекон'] },
    { icons: ['fa-pepper-hot', 'fa-jar'], words: ['помидор', 'томат', 'огурц', 'кабач', 'баклажан'] },
    { icons: ['fa-glass-water', 'fa-mug-hot'], words: ['молок', 'сливк', 'бульон', 'сок', 'вино', 'чай', 'кофе'] },
    { icons: ['fa-bread-slice', 'fa-wheat-awn'], words: ['мук', 'тесто', 'хлеб', 'просе', 'крупа', 'рис', 'греч', 'макар'] },
    { icons: ['fa-clock-four'], words: ['минут', 'часов', 'насто', 'выдерж'] },
    { icons: ['fa-bowl-rice', 'fa-plate-wheat', 'fa-utensil-spoon'], words: ['пода', 'украс', 'посып', 'вылож', 'сервир'] },
  ];

  function iconFromRules(text, seed, rules, fallback) {
    const key = norm(text);
    for (const rule of rules) {
      if (rule.words.some((word) => key.includes(norm(word)))) return pick(rule.icons, seed);
    }
    return fallback;
  }

  function recipeIcon(recipe) {
    const title = recipe?.title || '';
    const seed = recipe?.id || title;
    const palette = CATEGORY_PALETTE[recipe?.category] || [recipe?.icon || CATEGORY_ICONS[recipe?.category] || 'fa-plate-wheat'];
    return iconFromRules(title, seed, RECIPE_RULES, pick(palette, seed));
  }

  function stepIcon(step, index, method) {
    const methodIcon = { pan: 'fa-fire-burner', airfryer: 'fa-wind', pot: 'fa-kitchen-set', multicooker: 'fa-gear' }[method] || 'fa-utensil-spoon';
    return iconFromRules(step || '', `${index}:${step}`, STEP_RULES, methodIcon);
  }

  function applyProductIcons() {
    (window.PRODUCTS || []).forEach((product) => {
      product.icon = PRODUCT_ICONS[product.id] || PRODUCT_FALLBACK[product.category] || product.icon;
    });
  }

  window.Icons = { norm, hash, pick, recipeIcon, stepIcon, applyProductIcons, CATEGORY_ICONS, PRODUCT_ICONS };
  applyProductIcons();
})();
