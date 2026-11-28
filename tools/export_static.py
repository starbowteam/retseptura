"""Экспорт статических данных для офлайн-режима.

Не меняет data/recipes.json: только создаёт производные файлы в public/data/.
Иконки подбираются заново по названию и составу — без правки замороженной базы.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'data' / 'recipes.json'
OUT = ROOT / 'public' / 'data'

METHODS = ['pan', 'airfryer', 'pot', 'multicooker']
METHOD_LABELS = {
    'pan': 'Сковорода',
    'airfryer': 'Аэрогриль',
    'pot': 'Кастрюля',
    'multicooker': 'Мультиварка',
}

# Те же правила, что в public/icons.js: бесплатные Font Awesome, без эмодзи.
ICON_RULES = [
    (['борщ', 'суп', 'похлебк', 'гаспачо', 'бульон', 'рассольник', 'солянк', 'отвар'],
     ['fa-bowl-food', 'fa-bowl-rice', 'fa-kitchen-set']),
    (['каш', 'пшен', 'овсян', 'греч', 'рис'], ['fa-bowl-rice', 'fa-wheat-awn']),
    (['спагетт', 'макар', 'паст', 'лапш', 'вермишел'], ['fa-plate-wheat', 'fa-bowl-food', 'fa-utensil-spoon']),
    (['пицц'], ['fa-pizza-slice']),
    (['бургер', 'сэндвич', 'гамбургер'], ['fa-burger', 'fa-bread-slice']),
    (['хот дог', 'сосис', 'колбас'], ['fa-hotdog', 'fa-bacon']),
    (['бекон', 'ветчин', 'сало', 'говядин', 'свин', 'баранин', 'фарш', 'куриц', 'цыпл', 'индейк', 'утк', 'гус'],
     ['fa-bacon', 'fa-drumstick-bite', 'fa-bone']),
    (['рыб', 'лосос', 'форел', 'треск', 'щук', 'сельд', 'тунец', 'кревет', 'миди', 'кальмар', 'краб'],
     ['fa-fish', 'fa-fish-fins', 'fa-shrimp', 'fa-cuttlefish']),
    (['яйц', 'омлет', 'яичниц'], ['fa-egg']),
    (['сыр', 'творог', 'брынз', 'моцарелл', 'пармезан'], ['fa-cheese']),
    (['хлеб', 'булк', 'батон', 'пирог', 'блин', 'олад', 'кекс', 'ватрушк', 'тесто'],
     ['fa-bread-slice', 'fa-wheat-awn', 'fa-plate-wheat']),
    (['торт', 'печен', 'десерт', 'шоколад', 'морожен', 'халв', 'варень', 'джем'],
     ['fa-cookie-bite', 'fa-candy-cane', 'fa-ice-cream']),
    (['салат', 'винегрет', 'закуск', 'паштет'], ['fa-bowl-food', 'fa-cuttlefish', 'fa-shrimp', 'fa-pizza-slice']),
    (['кабач', 'баклажан', 'помидор', 'огурц', 'морков', 'картоф', 'капуст', 'шпинат', 'тыкв', 'свекл', 'гриб', 'чеснок', 'лук'],
     ['fa-carrot', 'fa-leaf', 'fa-pepper-hot', 'fa-jar', 'fa-seedling']),
    (['яблок', 'груш', 'лимон', 'апельсин', 'мандарин', 'банан', 'виноград', 'клубник', 'малин', 'вишн', 'арбуз', 'дын'],
     ['fa-apple-whole', 'fa-lemon', 'fa-apple']),
    (['чай', 'кофе', 'какао', 'вино', 'пиво', 'сок', 'молок', 'компот', 'морс', 'напит'],
     ['fa-mug-hot', 'fa-coffee', 'fa-wine-glass', 'fa-beer-mug-empty', 'fa-glass-water']),
    (['гриль', 'шашлык', 'жар', 'запеч', 'духовк', 'аэрогрил', 'мультиварк', 'сковор'],
     ['fa-fire-burner', 'fa-wind', 'fa-kitchen-set', 'fa-gear']),
    (['соус', 'спец', 'приправ', 'маринад', 'уксус', 'горчиц', 'кетчуп'],
     ['fa-flask', 'fa-jar', 'fa-mortar-pestle']),
]
CATEGORY_ICONS = {
    'Супы': 'fa-bowl-food', 'Салаты': 'fa-leaf', 'Завтраки': 'fa-egg', 'Выпечка': 'fa-bread-slice',
    'Десерты': 'fa-cookie-bite', 'Мясо': 'fa-drumstick-bite', 'Рыба': 'fa-fish', 'Овощи': 'fa-carrot',
    'Напитки': 'fa-mug-hot', 'Основное': 'fa-plate-wheat', 'Свой рецепт': 'fa-wand-magic-sparkles',
    'Русская кухня': 'fa-bowl-food',
}
CATEGORY_PALETTE = {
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
}


def norm(value):
    return re.sub(r'[^a-zа-я0-9]+', ' ', str(value or '').lower().replace('ё', 'е')).strip()


def hash_text(value):
    """Тот же результат, что даёт window.Icons.hash в браузере."""
    result = 0
    for char in str(value or ''):
        result = (result * 31 + ord(char)) & 0xFFFFFFFF
    if result >= 0x80000000:
        result -= 0x100000000
    return abs(result)


def recipe_icon(recipe):
    title = str(recipe.get('title') or '')
    text = norm(title)
    seed = recipe.get('id') or title
    for words, icons in ICON_RULES:
        if any(word in text for word in words):
            return icons[hash_text(seed) % len(icons)]
    palette = CATEGORY_PALETTE.get(recipe.get('category'))
    if not palette:
        palette = [recipe.get('icon') or CATEGORY_ICONS.get(recipe.get('category')) or 'fa-plate-wheat']
    return palette[hash_text(seed) % len(palette)]


def dump(path, payload):
    path.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(',', ':')),
        encoding='utf-8',
    )
    print(f'{path.relative_to(ROOT)}: {path.stat().st_size} bytes')


def main():
    payload = json.loads(SOURCE.read_text(encoding='utf-8'))
    recipes = payload.get('recipes') or []
    OUT.mkdir(parents=True, exist_ok=True)

    cards = []
    enriched = []
    for recipe in recipes:
        method = recipe.get('primaryMethod') or (recipe.get('methods') or [None])[0]
        calories = (recipe.get('nutrition') or {}).get('calories')
        if calories in ('-', '', None):
            calories = None
        icon = recipe_icon(recipe)
        cards.append({
            'id': recipe.get('id'),
            'title': recipe.get('title'),
            'image': recipe.get('image') or None,
            'category': recipe.get('category'),
            'cuisine': recipe.get('cuisine') or None,
            'minutes': recipe.get('minutes'),
            'servings': recipe.get('servings'),
            'calories': calories,
            'nutritionBasis': recipe.get('nutritionBasis'),
            'source': recipe.get('source'),
            'icon': icon,
            'method': method,
            'methodLabel': METHOD_LABELS.get(method, ''),
            'tags': (recipe.get('tags') or [])[:4],
            'ing': [str(item.get('name') or '') for item in (recipe.get('ingredients') or [])[:14]],
            'desc': str(recipe.get('description') or '')[:180],
            'popularity': recipe.get('popularity') or 0,
        })
        enriched.append({**recipe, 'icon': icon})

    categories = sorted({r.get('category') for r in recipes if r.get('category')}, key=lambda value: value.lower())
    categories.append('Правильное питание')
    dump(OUT / 'meta.json', {
        'categories': categories,
        'methods': METHODS,
        'methodLabels': METHOD_LABELS,
        'total': len(recipes),
        'version': 6,
        'owner': 'Домашняя коллекция',
    })
    dump(OUT / 'cards.json', {'items': cards, 'total': len(cards)})

    for method in METHODS:
        group = [r for r in enriched if (r.get('primaryMethod') or (r.get('methods') or [None])[0]) == method]
        dump(OUT / f'recipes-{method}.json', {'items': group})


if __name__ == '__main__':
    main()
