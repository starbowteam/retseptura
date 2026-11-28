"""Экспорт статических данных для офлайн-режима.

Не меняет data/recipes.json: только создаёт производные файлы в public/data/.
"""
import json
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
    for recipe in recipes:
        method = recipe.get('primaryMethod') or (recipe.get('methods') or [None])[0]
        calories = (recipe.get('nutrition') or {}).get('calories')
        if calories in ('-', '', None):
            calories = None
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
            'icon': recipe.get('icon'),
            'method': method,
            'methodLabel': METHOD_LABELS.get(method, ''),
            'tags': (recipe.get('tags') or [])[:4],
            'ing': [str(item.get('name') or '') for item in (recipe.get('ingredients') or [])[:14]],
            'desc': str(recipe.get('description') or '')[:180],
            'popularity': recipe.get('popularity') or 0,
        })

    categories = sorted({r.get('category') for r in recipes if r.get('category')}, key=lambda value: value.lower())
    dump(OUT / 'meta.json', {
        'categories': categories,
        'methods': METHODS,
        'methodLabels': METHOD_LABELS,
        'total': len(recipes),
        'version': 5,
        'owner': 'Домашняя коллекция',
    })
    dump(OUT / 'cards.json', {'items': cards, 'total': len(cards)})

    for method in METHODS:
        group = [r for r in recipes if (r.get('primaryMethod') or (r.get('methods') or [None])[0]) == method]
        dump(OUT / f'recipes-{method}.json', {'items': group})


if __name__ == '__main__':
    main()
