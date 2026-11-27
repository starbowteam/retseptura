"""Сборка Data/recipes.json из двух открытых наборов рецептов.

Источники:
1. UniTools World Recipes (CC BY-SA 4.0) — 501 рецепт с КБЖУ, фото и шагами.
   https://theunitools.com/en/data
2. Поваренок (набор на Hugging Face, apache-2.0) — популярные русские рецепты.
   https://huggingface.co/datasets/d0rj/povarenok_recipes_detail

Результат: data/recipes.json в формате, понятном приложению «Рецептура».
"""

from __future__ import annotations

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "recipes.json"

HF_URL = "https://datasets-server.huggingface.co/rows"
HF_DATASET = "d0rj/povarenok_recipes_detail"
HF_ROWS = 15000         # сколько строк прочитать (берём самое популярное по просмотрам)
HF_KEEP = 4500          # сколько рецептов Поваренка оставить в итоге
HF_PAGE = 100
UNITOOLS_URL = "https://theunitools.com/data/unitools-recipes-v1.json"


CACHE = ROOT / "data" / "_cache" / "povarenok"


def fetch_page(client: httpx.Client, offset: int) -> list[dict]:
    cache_file = CACHE / f"{offset:06d}.json"
    if cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))
    for attempt in range(8):
        try:
            response = client.get(
                HF_URL,
                params={
                    "dataset": HF_DATASET,
                    "config": "default",
                    "split": "train",
                    "offset": offset,
                    "length": HF_PAGE,
                },
                timeout=90,
            )
            if response.status_code == 429:
                wait = min(60, 3 * (2 ** attempt))
                time.sleep(wait)
                continue
            response.raise_for_status()
            rows = [item["row"] for item in response.json()["rows"]]
            cache_file.parent.mkdir(parents=True, exist_ok=True)
            cache_file.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
            return rows
        except Exception:
            if attempt == 7:
                raise
            time.sleep(3 * (attempt + 1))
    return []


INTEGER_WORDS = {"половина": 0.5, "пол": 0.5, "две": 2, "два": 2, "три": 3, "четыре": 4}

UNITS = [
    ("ст. л.", ["ст. л", "ст.лож", "ст л", "ст.л", "столовая ложка", "столовые ложки"]),
    ("ч. л.", ["ч. л", "ч.лож", "ч л", "ч.л", "чайная ложка", "чайные ложки"]),
    ("мл", ["мл", "миллилитр"]),
    ("л", ["литр", " л.", " л "]),
    ("кг", ["кг", "килограмм"]),
    ("г", ["гр.", "г.", " грамм", "г "]),
    ("шт", ["шт", "штук", "штука"]),
    ("зубчик", ["зубч", "дольк"]),
    ("пучок", ["пуч"]),
    (" стакан", ["стакан"]),
    (" щепотка", ["щепот"]),
]

CATEGORY_RULES = [
    ("Супы", ["суп", "борщ", "щей", "гаспачо", "рассольник", "солянка", "окрошка", "уха", "чихиртма"]),
    ("Завтраки", ["завтрак", "блин", "каша", "омлет", "яичниц", "бутерброд", "сырник", "оладь"]),
    ("Салаты", ["салат", "закуск", "маринад", "квашен"]),
    ("Выпечка", ["выпечк", "пирог", "торт", "печень", "кекс", "хлеб", "батон", "круассан", "маффин", "пицца"]),
    ("Десерты", ["десерт", "сладк", "варень", "джем", "мусс", "крем", "компот", "морожен", "пудинг", "медовик"]),
    ("Мясо", ["мясо", "куриц", "говядин", "свин", "индейк", "фарш", "котлет", "шашлык", "гуляш", "утк", "заяц"]),
    ("Рыба", ["рыб", "лосос", "форел", "кревет", "миди", "кальмар", "судак", "щук"]),
    ("Овощи", ["овощ", "картофел", "кабач", "баклажан", "морков", "капуст", "помидор", "огурц", "гриб"]),
    ("Напитки", ["напит", "чай", "кофе", "лимонад", "смузи", "глинтвейн", "квас", "морс"]),
]


def category_for(text: str) -> str:
    lowered = text.lower()
    for category, words in CATEGORY_RULES:
        if any(word in lowered for word in words):
            return category
    return "Основное"


def parse_quantity(raw: str | None) -> tuple[float | None, str, str]:
    """Возвращает (количество, единица, исходный текст)."""
    if not raw or not isinstance(raw, str):
        return None, "", ""
    text = raw.strip()
    if not text:
        return None, "", ""
    for word, value in INTEGER_WORDS.items():
        if text.lower().startswith(word):
            text = str(value) + text[len(word):]
            break
    match = re.search(r"(\d+(?:[.,]\d+)?)\s*([^\d]*)$", text)
    if not match:
        return None, "", text
    number = float(match.group(1).replace(",", "."))
    tail = match.group(2).strip(" .:")
    unit = ""
    for canonical, aliases in UNITS:
        if any(alias in tail.lower() for alias in aliases):
            unit = canonical
            break
    if not unit and tail:
        unit = tail[:12]
    return number, unit, raw.strip()


def _nae_block(block: dict | None, divisor: float = 1) -> dict | None:
    if not isinstance(block, dict) or not block.get("kcal"):
        return None
    try:
        return {
            "calories": round(float(block.get("kcal") or 0) / divisor),
            "protein": round(float(block.get("protein") or 0) / divisor, 1),
            "fat": round(float(block.get("fats") or 0) / divisor, 1),
            "carbs": round(float(block.get("carb") or 0) / divisor, 1),
        }
    except (TypeError, ValueError):
        return None


def nutrition_from_nae(nae: dict | None, portions: int | None = None) -> tuple[dict | None, str | None]:
    """Приводим КБЖУ Поваренка к одному знаменателю: порция или 100 г.

    У Поваренка бывают три блока: «Порции», «Готового блюда» и «100 г блюда».
    Берём «Порции», если оно есть. Если указано число порций, делим общее
    значение на него. Если порций нет, честно показываем значение на 100 г.
    """
    if not isinstance(nae, dict):
        return None, None
    per_portion = _nae_block(nae.get("Порции"))
    if per_portion:
        return per_portion, "portion"
    if portions and portions > 0:
        total = _nae_block(nae.get("Готового блюда"), portions)
        if total:
            return total, "portion"
    per_100g = _nae_block(nae.get("100 г блюда"))
    if per_100g:
        return per_100g, "100g"
    return None, None


def normalize_povarenok(row: dict, index: int) -> dict | None:
    title = (row.get("title") or "").strip()
    steps = [s.strip() for s in (row.get("cooking_steps") or []) if isinstance(s, str) and s.strip()]
    ingredients_raw = [i for i in (row.get("ingredients") or []) if isinstance(i, dict)]
    if not title or len(steps) < 2 or len(ingredients_raw) < 2:
        return None
    tags = [t.strip() for t in (row.get("tags") or []) if isinstance(t, str) and t.strip()]
    purposes = [t.strip() for t in (row.get("purposes") or []) if isinstance(t, str) and t.strip()]
    kroshki = [t.strip() for t in (row.get("kroshki") or []) if isinstance(t, str) and t.strip()]
    all_tags = tags + purposes + kroshki
    joined = " ".join(all_tags + [title, row.get("description") or ""])
    time_match = re.search(r"(\d+)", str(row.get("cooking_time") or ""))
    portions_match = re.search(r"(\d+)", str(row.get("portions_count") or ""))
    portions = int(portions_match.group(1)) if portions_match else None
    ingredients = []
    for item in ingredients_raw:
        qty, unit, original = parse_quantity(item.get("count"))
        name = (item.get("name") or "").strip()
        if not name:
            continue
        ingredients.append({"name": name, "qty": qty, "unit": unit, "original": original})
    if len(ingredients) < 2:
        return None
    is_russian = any(
        word in joined.lower()
        for word in ("русск", "борщ", "щи ", "пельмен", "блин", "варен", "каша", "сало", "квас", "пирог")
    )
    nutrition, nutrition_basis = nutrition_from_nae(row.get("nae_value"), portions)
    return {
        "id": f"pv-{row.get('page_url', index).rstrip('/').split('/')[-1]}-{index}",
        "title": title,
        "description": (row.get("description") or "").strip(),
        "image": row.get("main_image_url") or None,
        "category": category_for(joined),
        "cuisine": "Русская" if is_russian else None,
        "servings": portions or 4,
        "minutes": int(time_match.group(1)) if time_match else 30,
        "difficulty": "Просто",
        "ingredients": ingredients,
        "steps": steps,
        "nutrition": nutrition,
        "nutritionBasis": nutrition_basis,
        "tags": all_tags[:8],
        "source": "Поваренок",
        "sourceUrl": row.get("page_url"),
        "popularity": int(row.get("views") or 0),
    }


UNIT_RU = {
    "g": "г", "kg": "кг", "ml": "мл", "l": "л", "piece": "шт", "tsp": "ч. л.",
    "tbsp": "ст. л.", "pinch": "щепотка", "clove": "зубчик", "bunch": "пучок",
    "cup": "стакан", "toTaste": "по вкусу", "slice": "ломтик",
}


def localized(value) -> str:
    if isinstance(value, dict):
        return str(value.get("ru") or value.get("en") or "")
    return str(value or "")


def normalize_unitools(row: dict, index: int) -> dict | None:
    name = localized(row.get("name"))
    if not name:
        return None
    steps = [localized(s.get("text")).strip() for s in (row.get("steps") or []) if s.get("text")]
    ingredients = []
    for item in (row.get("ingredients") or []):
        quantity = item.get("quantity")
        qty = None
        if isinstance(quantity, (int, float)):
            qty = float(quantity)
        elif isinstance(quantity, str):
            match = re.search(r"(\d+(?:[.,]\d+)?)", quantity)
            if match:
                qty = float(match.group(1).replace(",", "."))
        unit = UNIT_RU.get(str(item.get("unit") or "").strip(), str(item.get("unit") or "").strip())
        original = " ".join(x for x in [str(quantity) if quantity is not None else "", unit] if x).strip()
        ingredients.append({
            "name": localized(item.get("name")).strip(),
            "qty": qty,
            "unit": unit,
            "original": original,
            "scaling": item.get("scaling", "linear"),
        })
    nutrition = row.get("nutritionPerServing") or {}
    photo = row.get("photo") or {}
    category_map = {
        "soup": "Супы", "salad": "Салаты", "main": "Основное", "breakfast": "Завтраки",
        "dessert": "Десерты", "bakery": "Выпечка", "drink": "Напитки", "snack": "Салаты",
    }
    raw_category = str(row.get("category") or "").lower()
    category = next((value for key, value in category_map.items() if key in raw_category), "Основное")
    if category == "Основное":
        category = category_for(name + " " + localized(row.get("summary")))
    return {
        "id": f"ut-{row.get('slug') or index}",
        "title": name,
        "description": localized(row.get("summary")),
        "image": photo.get("url"),
        "photoCredit": " / ".join(x for x in [photo.get("author"), photo.get("license")] if x),
        "category": category,
        "cuisine": "Русская" if row.get("country") in ("RU", "RUS", "Russia") else None,
        "servings": int(row.get("baseServings") or 4),
        "minutes": int((row.get("prepMinutes") or 0) + (row.get("cookMinutes") or 0)) or 30,
        "difficulty": str(row.get("difficulty") or "Просто").capitalize(),
        "ingredients": ingredients,
        "steps": steps,
        "nutrition": {
            "calories": round(float(nutrition.get("calories") or 0)),
            "protein": round(float(nutrition.get("protein") or 0), 1),
            "fat": round(float(nutrition.get("fat") or 0), 1),
            "carbs": round(float(nutrition.get("carbs") or 0), 1),
        } if nutrition else None,
        "nutritionBasis": "portion" if nutrition else None,
        "tags": [category, (row.get("country") or "")],
        "source": "UniTools",
        "sourceUrl": "https://theunitools.com/en/data",
        "popularity": 0,
    }


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    print("Загружаем UniTools...")
    unitools_raw = httpx.get(UNITOOLS_URL, timeout=120).json()
    if isinstance(unitools_raw, dict):
        unitools_raw = unitools_raw.get("recipes") or unitools_raw.get("data") or []
    unitools = [x for x in (normalize_unitools(r, i) for i, r in enumerate(unitools_raw)) if x]
    print(f"UniTools: {len(unitools)} рецептов")

    print(f"Загружаем Поваренок: {HF_ROWS} строк...")
    all_rows = []
    with httpx.Client(limits=httpx.Limits(max_connections=3), timeout=90) as client:
        with ThreadPoolExecutor(max_workers=3) as pool:
            futures = [pool.submit(fetch_page, client, offset) for offset in range(0, HF_ROWS, HF_PAGE)]
            for future in as_completed(futures):
                all_rows.extend(future.result())
    print(f"Получено строк: {len(all_rows)}")
    all_rows.sort(key=lambda r: int(r.get("views") or 0), reverse=True)
    povarenok = []
    seen = set()
    for index, row in enumerate(all_rows):
        if len(povarenok) >= HF_KEEP:
            break
        url = row.get("page_url")
        if url in seen:
            continue
        item = normalize_povarenok(row, index)
        if item:
            seen.add(url)
            povarenok.append(item)
    print(f"Поваренок: {len(povarenok)} рецептов")

    recipes = unitools + povarenok
    payload = {
        "meta": {
            "title": "Рецептура",
            "owner": "Надежда Аришина",
            "count": len(recipes),
            "sources": [
                {"name": "UniTools World Recipes", "url": "https://theunitools.com/en/data", "license": "CC BY-SA 4.0"},
                {"name": "Поваренок", "url": "https://www.povarenok.ru/", "license": "apache-2.0 (набор Hugging Face)"},
            ],
        },
        "recipes": recipes,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Готово: {OUT} ({OUT.stat().st_size / 1024 / 1024:.1f} МБ, {len(recipes)} рецептов)")


if __name__ == "__main__":
    main()
