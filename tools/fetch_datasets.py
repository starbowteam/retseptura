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


# КБЖУ на 100 г для самых частых продуктов. Значения округлены и нужны только
# для того, чтобы у каждого рецепта была честная цифра на порцию, а не прочерк.
NUTRITION_TABLE: list[tuple[str, float, float, float, float]] = [
    ("яичный желток", 322, 15.9, 26.5, 0.6), ("яичный белок", 52, 10.8, 0.0, 0.7),
    ("яйцо", 157, 12.7, 11.5, 0.7), ("куриная грудка", 113, 23.6, 1.9, 0.4),
    ("филе куриное", 113, 23.6, 1.9, 0.4), ("курица", 165, 18.7, 9.6, 0.4),
    ("индейка", 114, 19.2, 3.7, 0.0), ("утка", 202, 18.3, 13.5, 0.0),
    ("говядина", 170, 19.0, 10.0, 0.0), ("телятина", 90, 19.0, 1.0, 0.0),
    ("свинина", 259, 16.0, 21.0, 0.0), ("баранина", 203, 16.0, 15.0, 0.0),
    ("фарш", 200, 17.0, 14.0, 0.0), ("ребра", 290, 15.0, 25.0, 0.0),
    ("рулька", 240, 16.0, 19.0, 0.0), ("печень", 109, 18.0, 3.3, 0.3),
    ("колбаса", 260, 12.0, 23.0, 2.0), ("сосиск", 240, 11.0, 21.0, 2.0),
    ("бекон", 417, 13.0, 40.0, 0.5), ("ветчина", 209, 16.0, 15.0, 1.0),
    ("лосось", 208, 20.0, 13.0, 0.0), ("форель", 168, 20.0, 9.0, 0.0),
    ("треска", 72, 16.0, 0.8, 0.0), ("судак", 84, 17.0, 1.1, 0.0),
    ("щука", 79, 17.0, 1.0, 0.0), ("сельдь", 169, 17.0, 11.0, 0.0),
    ("тунец", 132, 23.0, 4.0, 0.0), ("креветк", 97, 21.0, 1.0, 0.5),
    ("кальмар", 92, 18.0, 1.0, 0.0), ("миди", 86, 12.0, 2.0, 3.0),
    ("рыба", 125, 17.0, 6.0, 0.0), ("икра", 250, 28.0, 15.0, 0.0),
    ("молоко", 60, 3.0, 3.2, 4.7), ("сливки", 206, 2.4, 20.0, 3.0),
    ("сметана", 206, 3.0, 20.0, 3.0), ("йогурт", 66, 4.0, 3.0, 5.0),
    ("кефир", 53, 3.0, 3.0, 4.0), ("ряженка", 86, 3.0, 4.0, 8.0),
    ("творог", 121, 16.0, 5.0, 2.0), ("сыр пармезан", 392, 36.0, 26.0, 3.2),
    ("сыр моцарелла", 280, 22.0, 20.0, 1.0), ("сыр", 270, 22.0, 19.0, 1.5),
    ("брынза", 264, 20.0, 20.0, 1.0), ("сгущен", 320, 7.0, 8.0, 56.0),
    ("масло сливочное", 748, 0.5, 82.5, 0.8), ("сливочное масло", 748, 0.5, 82.5, 0.8),
    ("масло растительное", 899, 0.0, 99.9, 0.0), ("масло оливковое", 899, 0.0, 99.9, 0.0),
    ("масло", 820, 0.0, 91.0, 0.0), ("майонез", 680, 2.0, 75.0, 3.0),
    ("горчица", 66, 4.4, 1.9, 6.9), ("кетчуп", 96, 1.0, 1.0, 20.0),
    ("соевый соус", 53, 8.0, 0.6, 4.0), ("уксус", 20, 0.0, 0.0, 5.0),
    ("картоф", 77, 2.0, 0.4, 17.0), ("морков", 41, 0.9, 0.2, 9.0),
    ("свекл", 40, 1.5, 0.2, 9.0), ("лук", 41, 1.1, 0.1, 9.0),
    ("чеснок", 149, 6.5, 0.5, 30.0), ("капуста", 28, 1.3, 0.1, 5.4),
    ("помидор", 20, 1.1, 0.2, 4.0), ("томатная паста", 82, 4.0, 0.5, 16.0),
    ("огурц", 14, 0.8, 0.1, 2.8), ("кабач", 24, 0.6, 0.3, 5.0),
    ("баклажан", 24, 1.2, 0.1, 5.0), ("тыкв", 26, 1.0, 0.1, 6.0),
    ("шампиньон", 27, 2.6, 0.3, 3.0), ("гриб", 25, 2.5, 0.3, 3.0),
    ("перец болгар", 27, 1.0, 0.2, 5.0), ("перец остр", 40, 1.0, 0.4, 9.0),
    ("горох", 81, 5.0, 0.4, 14.0), ("фасоль", 102, 7.0, 0.5, 18.0),
    ("кукуруз", 96, 3.5, 1.5, 19.0), ("спарж", 20, 2.2, 0.1, 3.0),
    ("сельдерей", 32, 0.7, 0.3, 7.0), ("шпинат", 23, 2.9, 0.4, 2.0),
    ("салат", 15, 1.2, 0.2, 2.0), ("редис", 16, 1.2, 0.1, 2.8),
    ("реп", 28, 0.9, 0.1, 6.0), ("порей", 43, 1.2, 0.3, 9.0),
    ("оливк", 145, 1.0, 15.0, 4.0), ("маслин", 145, 1.0, 15.0, 4.0),
    ("броккол", 34, 2.8, 0.4, 6.0), ("цветн капуст", 30, 2.5, 0.3, 5.4),
    ("квашен капуст", 19, 0.9, 0.1, 3.6), ("зелень", 30, 2.0, 0.4, 5.0),
    ("укроп", 31, 3.0, 0.5, 4.0), ("петрушк", 36, 3.7, 0.6, 4.0),
    ("кинз", 23, 2.0, 0.4, 4.0), ("базилик", 23, 2.0, 0.4, 4.0),
    ("имбир", 80, 1.8, 0.8, 18.0), ("яблок", 47, 0.4, 0.4, 10.0),
    ("груш", 42, 0.4, 0.3, 10.0), ("банан", 89, 1.1, 0.3, 21.0),
    ("апельсин", 43, 0.9, 0.2, 10.0), ("мандарин", 41, 0.8, 0.2, 9.0),
    ("лимон", 30, 0.9, 0.3, 7.0), ("лайм", 30, 0.7, 0.2, 7.0),
    ("виноград", 62, 0.6, 0.2, 15.0), ("клубник", 32, 0.7, 0.3, 6.0),
    ("малин", 41, 0.8, 0.4, 8.0), ("смородин", 38, 0.6, 0.2, 8.0),
    ("клюкв", 43, 0.5, 0.2, 10.0), ("вишн", 52, 0.8, 0.3, 11.0),
    ("слив", 49, 0.7, 0.3, 11.0), ("абрикос", 44, 0.9, 0.1, 10.0),
    ("персик", 39, 0.9, 0.2, 9.0), ("ананас", 50, 0.4, 0.2, 12.0),
    ("киви", 47, 0.8, 0.4, 10.0), ("авокадо", 160, 2.0, 15.0, 7.0),
    ("изюм", 290, 2.0, 0.5, 72.0), ("кураг", 270, 3.0, 0.5, 66.0),
    ("чернослив", 242, 2.4, 0.6, 60.0), ("финик", 275, 2.5, 0.5, 68.0),
    ("мука пшеничная", 334, 10.3, 1.3, 69.0), ("мука", 330, 10.0, 1.2, 68.0),
    ("манк", 333, 11.0, 1.0, 67.0), ("крахмал", 342, 0.3, 0.1, 85.0),
    ("рис", 116, 2.2, 0.5, 25.0), ("гречка", 110, 4.0, 1.0, 21.0),
    ("овсян", 88, 3.0, 1.5, 16.0), ("кускус", 112, 3.8, 0.2, 23.0),
    ("булгур", 105, 3.5, 0.2, 22.0), ("макарон", 150, 5.0, 1.0, 30.0),
    ("спагетт", 150, 5.0, 1.0, 30.0), ("лапш", 138, 4.5, 1.0, 27.0),
    ("сахар", 399, 0.0, 0.0, 99.8), ("мед", 329, 0.8, 0.0, 81.0),
    ("варенье", 269, 0.3, 0.1, 67.0), ("джем", 250, 0.3, 0.1, 62.0),
    ("дрожж", 320, 12.0, 4.0, 55.0), ("разрыхлит", 250, 0.0, 0.0, 60.0),
    ("сода", 0, 0.0, 0.0, 0.0), ("какао", 228, 24.0, 14.0, 31.0),
    ("шоколад", 540, 7.0, 31.0, 60.0), ("ваниль", 290, 0.1, 0.1, 75.0),
    ("кориц", 247, 4.0, 1.2, 50.0), ("паприк", 282, 14.0, 13.0, 31.0),
    ("перец черн", 251, 10.0, 3.3, 51.0), ("лавр", 313, 8.0, 8.0, 48.0),
    ("желатин", 335, 87.0, 0.1, 0.0), ("хлеб", 260, 8.0, 3.0, 48.0),
    ("сухар", 331, 11.0, 5.0, 60.0), ("печенье", 430, 7.0, 16.0, 65.0),
    ("орех", 600, 15.0, 53.0, 18.0), ("миндал", 579, 21.0, 50.0, 22.0),
    ("кунжут", 565, 19.0, 49.0, 23.0), ("мак", 556, 18.0, 48.0, 22.0),
    ("семечк", 560, 21.0, 49.0, 18.0), ("кокос", 660, 6.0, 65.0, 18.0),
    ("соль", 0, 0.0, 0.0, 0.0), ("спец", 250, 8.0, 8.0, 40.0),
    ("приправ", 250, 8.0, 8.0, 40.0), ("бульон", 20, 1.0, 0.5, 2.0),
    ("вода", 0, 0.0, 0.0, 0.0), ("чай", 1, 0.0, 0.0, 0.2),
    ("кофе", 2, 0.1, 0.0, 0.3), ("вино", 82, 0.1, 0.0, 2.0),
    ("пив", 43, 0.5, 0.0, 4.0), ("коньяк", 240, 0.0, 0.0, 0.0),
    ("сок", 45, 0.5, 0.2, 10.0), ("лимонад", 40, 0.0, 0.0, 10.0),
]

PIECE_GRAMS: list[tuple[str, float]] = [
    ("желтк", 18), ("белок", 30), ("яйц", 50), ("чеснок", 5),
    ("картоф", 150), ("морков", 80), ("лук", 90), ("помидор", 120),
    ("огурц", 120), ("яблок", 150), ("груш", 160), ("банан", 120),
    ("апельсин", 180), ("мандарин", 100), ("лимон", 100), ("лайм", 60),
    ("абрикос", 40), ("персик", 120), ("слив", 40), ("вишн", 10),
    ("клубник", 20), ("гриб", 25), ("шампиньон", 20), ("лавр", 0.5),
    ("гвоздик", 0.2), ("кубик", 5), ("пакет", 400), ("банк", 400),
    ("пач", 400), ("упак", 500), ("пучк", 100), ("горст", 30),
]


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


# --- Чистка рецептов: понятные шаги, точные меры, способы готовки ---

def norm_text(value) -> str:
    return re.sub(r"[^a-zа-я0-9]+", " ", str(value or "").lower().replace("ё", "е")).strip()


COMPONENT_PATTERNS = [
    r"^тесто\b", r"^дрожжевое тесто\b", r"^слоеное тесто\b", r"^песочное тесто\b",
    r"^опарное тесто\b", r"^заправка\b", r"^борщевая заправка\b", r"^начинка\b",
    r"^соус(?:\s|$)", r"^крем для\b", r"^глазурь\b", r"^маринад\b",
    r"^бульон\b", r"^отвар\b", r"^приправа\b", r"^специ\b", r"^основа для\b",
]


def is_component_recipe(title: str) -> bool:
    title_norm = norm_text(title)
    return any(re.search(pattern, title_norm) for pattern in COMPONENT_PATTERNS)


# Сколько продукта обычно берут на одну порцию. Используем, когда в исходнике
# количество не указано или написано «по вкусу», чтобы не получить «2 г картофеля».
AMOUNT_RULES = [
    ("ваниль", 2.0, "г"), ("зеленый лук", 4.0, "г"), ("лук зелен", 4.0, "г"), ("зелен", 5.0, "г"),
    ("укроп", 4.0, "г"), ("петрушк", 4.0, "г"), ("кинз", 4.0, "г"),
    ("базилик", 3.0, "г"), ("тимьян", 1.0, "г"), ("орегано", 1.0, "г"),
    ("розмарин", 1.0, "г"), ("мята", 2.0, "г"), ("чеврец", 1.0, "г"),
    ("чеснок", 1.0, "шт"), ("имбир", 4.0, "г"), ("корень", 20.0, "г"),
    ("картоф", 150.0, "г"), ("морков", 70.0, "г"), ("свекл", 100.0, "г"),
    ("лук", 60.0, "г"), ("капуст", 120.0, "г"), ("помидор", 100.0, "г"),
    ("томатн паст", 15.0, "г"), ("огурц", 100.0, "г"), ("кабач", 150.0, "г"),
    ("баклажан", 120.0, "г"), ("тыкв", 120.0, "г"), ("гриб", 80.0, "г"),
    ("шампиньон", 80.0, "г"), ("перец болгар", 80.0, "г"), ("горох", 50.0, "г"),
    ("фасол", 60.0, "г"), ("кукуруз", 60.0, "г"), ("спарж", 80.0, "г"),
    ("сельдерей", 30.0, "г"), ("салат лист", 30.0, "г"), ("шпинат", 40.0, "г"),
    ("редис", 40.0, "г"), ("реп", 80.0, "г"), ("порей", 50.0, "г"),
    ("оливк", 20.0, "г"), ("маслин", 20.0, "г"), ("броккол", 80.0, "г"),
    ("цветн капуст", 100.0, "г"), ("квашен капуст", 80.0, "г"),
    ("яблок", 150.0, "г"), ("груш", 150.0, "г"), ("банан", 100.0, "г"),
    ("апельсин", 130.0, "г"), ("мандарин", 100.0, "г"), ("лимон", 30.0, "г"),
    ("лайм", 30.0, "г"), ("виноград", 100.0, "г"), ("клубник", 100.0, "г"),
    ("малин", 80.0, "г"), ("смородин", 60.0, "г"), ("клюкв", 50.0, "г"),
    ("вишн", 100.0, "г"), ("слив", 100.0, "г"), ("абрикос", 100.0, "г"),
    ("персик", 120.0, "г"), ("ананас", 120.0, "г"), ("киви", 80.0, "г"),
    ("авокадо", 100.0, "г"), ("изюм", 25.0, "г"), ("кураг", 25.0, "г"),
    ("чернослив", 25.0, "г"), ("финик", 25.0, "г"), ("арбуз", 200.0, "г"),
    ("дын", 200.0, "г"), ("яйц", 1.0, "шт"), ("яйцо", 1.0, "шт"),
    ("желт", 1.0, "шт"), ("белок", 1.0, "шт"),
    ("куриц груд", 150.0, "г"), ("филе кури", 150.0, "г"), ("куриц", 150.0, "г"),
    ("грудк", 150.0, "г"), ("крыл", 120.0, "г"), ("индейк", 150.0, "г"),
    ("утк", 150.0, "г"), ("гус", 150.0, "г"), ("говядин", 150.0, "г"),
    ("свин", 150.0, "г"), ("баран", 150.0, "г"), ("фарш", 150.0, "г"),
    ("ребр", 200.0, "г"), ("рульк", 200.0, "г"), ("печен", 100.0, "г"),
    ("колбас", 50.0, "г"), ("сосис", 60.0, "г"), ("бекон", 30.0, "г"),
    ("ветчин", 40.0, "г"), ("кост", 100.0, "г"),
    ("лосос", 150.0, "г"), ("форел", 150.0, "г"), ("треск", 150.0, "г"),
    ("щук", 150.0, "г"), ("судак", 150.0, "г"), ("сельд", 100.0, "г"),
    ("тунец", 120.0, "г"), ("шпрот", 60.0, "г"), ("кревет", 100.0, "г"),
    ("миди", 100.0, "г"), ("кальмар", 120.0, "г"), ("краб", 120.0, "г"),
    ("икр", 30.0, "г"), ("рыб", 150.0, "г"),
    ("молок", 60.0, "мл"), ("сливк", 40.0, "мл"), ("сметана", 30.0, "г"),
    ("йогурт", 60.0, "г"), ("кефир", 60.0, "мл"), ("ряженк", 60.0, "мл"),
    ("сгущ", 30.0, "г"), ("творог", 60.0, "г"), ("сыр", 30.0, "г"),
    ("пармезан", 15.0, "г"), ("моцарелл", 40.0, "г"), ("брынз", 25.0, "г"),
    ("масло сливоч", 15.0, "г"), ("сливочн масл", 15.0, "г"),
    ("масло", 10.0, "мл"), ("майонез", 25.0, "г"), ("горчиц", 4.0, "г"),
    ("кетчуп", 15.0, "г"), ("соев соус", 8.0, "мл"), ("уксус", 4.0, "мл"),
    ("вино", 30.0, "мл"), ("пив", 50.0, "мл"), ("коньяк", 5.0, "мл"),
    ("сок", 30.0, "мл"), ("лимонад", 60.0, "мл"), ("вода", 100.0, "мл"),
    ("бульон", 150.0, "мл"), ("ча", 2.0, "г"), ("кофе", 5.0, "г"),
    ("мук", 30.0, "г"), ("манк", 30.0, "г"), ("крупа", 50.0, "г"),
    ("рис", 50.0, "г"), ("греч", 50.0, "г"), ("овсян", 40.0, "г"),
    ("кускус", 50.0, "г"), ("булгур", 50.0, "г"), ("макар", 80.0, "г"),
    ("спагетт", 80.0, "г"), ("лапш", 80.0, "г"), ("крахмал", 10.0, "г"),
    ("сахар", 20.0, "г"), ("мед", 10.0, "г"), ("варень", 20.0, "г"),
    ("джем", 20.0, "г"), ("дрожж", 4.0, "г"), ("разрыхлит", 2.0, "г"),
    ("сода", 2.0, "г"), ("какао", 8.0, "г"), ("шоколад", 20.0, "г"),
    ("ванил", 2.0, "г"), ("кориц", 1.0, "г"), ("куркум", 1.0, "г"),
    ("паприк", 2.0, "г"), ("кардамон", 1.0, "г"), ("гвоздик", 1.0, "шт"),
    ("лавр", 0.5, "шт"), ("желатин", 4.0, "г"), ("лимонн кисл", 1.0, "г"),
    ("хлеб", 40.0, "г"), ("сухар", 20.0, "г"), ("печенье", 30.0, "г"),
    ("орех", 20.0, "г"), ("грецк орех", 20.0, "г"), ("миндал", 20.0, "г"),
    ("кунжут", 8.0, "г"), ("мак", 5.0, "г"), ("семечк", 8.0, "г"),
    ("кокос", 20.0, "г"), ("соль", 2.0, "г"), ("перец черн", 0.6, "г"),
    ("перец молот", 0.6, "г"), ("перец", 0.6, "г"), ("спец", 1.0, "г"),
    ("приправ", 2.0, "г"),
]
TASTE_RULES = AMOUNT_RULES


def format_amount(value: float, unit: str) -> str:
    rounded = int(value) if float(value).is_integer() else round(float(value), 1)
    text = str(rounded).replace(".", ",")
    return f"{text} {unit}".strip()


def taste_amount(name: str, servings: int) -> tuple[float, str]:
    key = norm_text(name)
    amount, unit = 2.0, "г"
    for needle, per_serving, found_unit in TASTE_RULES:
        if needle in key:
            amount, unit = per_serving, found_unit
            break
    value = amount * max(1, servings)
    if unit == "шт":
        value = max(1, round(value))
    elif value >= 10:
        value = round(value)
    return value, unit


def split_ingredient_names(name: str) -> list[str]:
    parts = re.split(r"\s*(?:,|/|\s+и\s+)\s*", name)
    return [part.strip(" .-") for part in parts if part.strip(" .-")]


def guess_unit(name: str) -> str:
    key = norm_text(name)
    if any(word in key for word in ("яйц", "желт", "белок", "луб", "петрух", "лавр")):
        return "шт"
    if any(word in key for word in ("молоко", "сливк", "масло", "вода", "бульон", "сок", "уксус", "вино")):
        return "мл"
    return "г"


CUP_RULES = [
    ("сахар", 200.0, "г"), ("мук", 150.0, "г"), ("крупа", 190.0, "г"),
    ("рис", 200.0, "г"), ("молоко", 250.0, "мл"), ("сливк", 250.0, "мл"),
    ("вода", 250.0, "мл"), ("бульон", 250.0, "мл"), ("масло", 220.0, "мл"),
]
TEASPON_RULES = [
    ("соль", 6.0), ("сахар", 4.0), ("мук", 3.0), ("масло", 5.0),
    ("мед", 7.0), ("какао", 3.0), ("разрыхлит", 3.0), ("спец", 2.0),
]


def convert_to_grams(name: str, qty: float, unit: str) -> tuple[float, str]:
    key = norm_text(name)
    unit_key = norm_text(unit)
    if any(word in unit_key for word in ("ломтик", "дольк", "зубч", "пуч", "штук", "яйц")):
        return qty, "шт"
    if "кг" in unit_key:
        return qty * 1000.0, "г"
    if "стак" in unit_key or "чашк" in unit_key:
        for needle, amount, target in CUP_RULES:
            if needle in key:
                return qty * amount, target
        return qty * 200.0, "г"
    if "ч. л" in unit.lower() or "ч.л" in unit.lower() or "чайн" in unit_key:
        for needle, amount in TEASPON_RULES:
            if needle in key:
                return qty * amount, "г"
        return qty * 3.0, "г"
    if "ст. л" in unit.lower() or "ст.л" in unit.lower() or "столов" in unit_key:
        for needle, amount in TEASPON_RULES:
            if needle in key:
                return qty * amount * 3, "г"
        return qty * 15.0, "г"
    return qty, unit


COUNTABLE_UNITS = (
    "шт", "зуб", "дол", "ломт", "пуч", "бан", "пакет", "пач", "упак",
    "щепот", "горст", "sprig", "веточ", "вилок", "кубик", "капл", "яйц",
)


def finalize_unit(qty: float, unit: str) -> tuple[float, str]:
    """В приложении только три меры: граммы, миллилитры и штуки."""
    key = norm_text(unit)
    if any(key.startswith(word) for word in COUNTABLE_UNITS):
        return qty, "шт"
    if key in ("л", "литр", "литры") or key.startswith("литр"):
        return qty * 1000.0, "мл"
    if "мл" in key or "милли" in key:
        return qty, "мл"
    return qty, "г"


def ingredient_grams(item: dict) -> float:
    """Приблизительный вес ингредиента: нужна общая масса блюда для КБЖУ."""
    try:
        qty = max(0.0, float(item.get("qty") or 0))
    except (TypeError, ValueError):
        return 0.0
    unit = norm_text(item.get("unit"))
    key = norm_text(item.get("name"))
    if unit.startswith("шт") or unit.startswith("зуб") or unit.startswith("дол"):
        for needle, grams in PIECE_GRAMS:
            if needle in key:
                return qty * grams
        return qty * 100.0
    if "мл" in unit:
        return qty
    return qty


def nutrition_for(name: str) -> tuple[float, float, float, float] | None:
    key = norm_text(name)
    for needle, kcal, protein, fat, carbs in NUTRITION_TABLE:
        words = needle.split()
        if all(word in key for word in words):
            return kcal, protein, fat, carbs
    return None


def finish_nutrition(calories: float, protein: float, fat: float, carbs: float) -> dict:
    calories = min(900.0, max(35.0, calories))
    return {
        "calories": round(calories),
        "protein": round(max(0.0, protein), 1),
        "fat": round(max(0.0, fat), 1),
        "carbs": round(max(0.0, carbs), 1),
    }


def compute_nutrition(ingredients: list[dict], servings: int, category: str) -> dict:
    portions = max(1, servings)
    kcal = protein = fat = carbs = weight = 0.0
    for item in ingredients:
        grams = ingredient_grams(item)
        weight += grams
        values = nutrition_for(item.get("name", ""))
        if not values:
            continue
        share = grams / 100.0
        kcal += values[0] * share
        protein += values[1] * share
        fat += values[2] * share
        carbs += values[3] * share
    if kcal < 25 or weight < 50:
        defaults = {
            "Супы": (90, 4, 4, 9), "Салаты": (140, 5, 9, 10),
            "Завтраки": (220, 9, 10, 24), "Мясо": (290, 22, 20, 3),
            "Рыба": (190, 20, 10, 2), "Выпечка": (310, 7, 12, 42),
            "Десерты": (300, 5, 12, 44), "Напитки": (90, 1, 1, 20),
            "Овощи": (100, 4, 3, 14), "Основное": (210, 9, 9, 24),
        }
        kcal, protein, fat, carbs = defaults.get(category, defaults["Основное"])
    return finish_nutrition(kcal / portions, protein / portions, fat / portions, carbs / portions)


def ensure_nutrition(recipe: dict) -> None:
    """КБЖУ всегда на одну порцию: даже там, где источник дал только «на 100 г»."""
    servings = max(1, int(recipe.get("servings") or 4))
    ingredients = recipe.get("ingredients") or []
    nutrition = recipe.get("nutrition")
    basis = recipe.get("nutritionBasis")
    if isinstance(nutrition, dict) and nutrition.get("calories") not in (None, "", "-"):
        try:
            calories = float(nutrition["calories"])
            if basis == "portion" and 30 <= calories <= 900:
                recipe["nutrition"] = finish_nutrition(
                    calories, float(nutrition.get("protein") or 0),
                    float(nutrition.get("fat") or 0), float(nutrition.get("carbs") or 0),
                )
                recipe["nutritionBasis"] = "portion"
                return
            if basis == "100g" and 20 <= calories <= 500:
                weight = sum(ingredient_grams(item) for item in ingredients)
                if weight >= 100:
                    factor = weight / servings / 100.0
                    recipe["nutrition"] = finish_nutrition(
                        calories * factor, float(nutrition.get("protein") or 0) * factor,
                        float(nutrition.get("fat") or 0) * factor, float(nutrition.get("carbs") or 0) * factor,
                    )
                    recipe["nutritionBasis"] = "portion"
                    return
        except (TypeError, ValueError):
            pass
    recipe["nutrition"] = compute_nutrition(ingredients, servings, recipe.get("category", "Основное"))
    recipe["nutritionBasis"] = "portion"


RECIPE_ICONS = {
    "Супы": ["fa-bowl-food", "fa-bowl-rice", "fa-kitchen-set"],
    "Салаты": ["fa-leaf", "fa-carrot", "fa-seedling", "fa-bowl-rice"],
    "Завтраки": ["fa-egg", "fa-bread-slice", "fa-wheat-awn", "fa-cheese"],
    "Мясо": ["fa-drumstick-bite", "fa-bacon", "fa-hotdog", "fa-utensils"],
    "Рыба": ["fa-fish", "fa-fish-fins", "fa-cuttlefish"],
    "Овощи": ["fa-carrot", "fa-leaf", "fa-pepper-hot", "fa-jar"],
    "Выпечка": ["fa-bread-slice", "fa-wheat-awn", "fa-cookie-bite", "fa-bowl-food"],
    "Десерты": ["fa-cookie-bite", "fa-candy-cane", "fa-ice-cream", "fa-mug-hot"],
    "Напитки": ["fa-mug-hot", "fa-glass-water", "fa-wine-glass", "fa-beer-mug-empty"],
    "Основное": ["fa-utensils", "fa-plate-wheat", "fa-bowl-food", "fa-drumstick-bite"],
}


def recipe_icon(recipe: dict) -> str:
    key = norm_text(recipe.get("title", ""))
    hints = [
        ("суп", "fa-bowl-food"), ("борщ", "fa-bowl-food"), ("салат", "fa-leaf"),
        ("каша", "fa-bowl-rice"), ("блин", "fa-bread-slice"), ("пирог", "fa-bread-slice"),
        ("торт", "fa-cookie-bite"), ("печень", "fa-cookie-bite"), ("куриц", "fa-drumstick-bite"),
        ("рыб", "fa-fish"), ("яйц", "fa-egg"), ("молок", "fa-mug-hot"),
        ("масло", "fa-oil-can"), ("фарш", "fa-drumstick-bite"), ("хлеб", "fa-bread-slice"),
        ("гриль", "fa-fire-burner"), ("шашлык", "fa-fire-burner"),
    ]
    for needle, icon in hints:
        if needle in key and icon in RECIPE_ICONS.get(recipe.get("category"), []):
            return icon
    choices = RECIPE_ICONS.get(recipe.get("category"), RECIPE_ICONS["Основное"])
    index = sum(ord(char) for char in str(recipe.get("id", ""))) % len(choices)
    return choices[index]


def polish_ingredients(ingredients: list[dict], servings: int) -> list[dict]:
    result = []
    for item in ingredients:
        name = str(item.get("name") or "").strip()
        if not name:
            continue
        qty = item.get("qty")
        original = str(item.get("original") or "").lower()
        vague = qty is None or "по вкусу" in original
        if vague:
            names = split_ingredient_names(name) if (" и " in name or "," in name or "/" in name) else [name]
            for part in names:
                value, unit = taste_amount(part, servings)
                result.append({
                    "name": part,
                    "qty": value,
                    "unit": unit,
                    "original": format_amount(value, unit),
                    "scaling": "linear",
                })
            continue
        unit = str(item.get("unit") or "").strip()
        if not unit:
            unit = guess_unit(name)
        value, unit = convert_to_grams(name, float(qty), unit)
        value, unit = finalize_unit(value, unit)
        result.append({
            "name": name,
            "qty": round(value, 2),
            "unit": unit,
            "original": format_amount(value, unit),
            "scaling": item.get("scaling", "linear"),
        })
    return result


LEADING_NOISE = re.compile(
    r"^(?:\s*[-•–]\s*|\s*\d+\s*[.)]\s*|\s*шаг\s*\d+\s*[:.-]?\s*|"
    r"(?:а теперь|дальше|далее|потом|затем|ну вот|итак|собственно|кстати|"
    r"следующий\s*(?:пункт|шаг|этап|слой)?|следующ(?:ий|ая))\s*[,:!\-–]*\s*)",
    re.I,
)

COLLOQUIAL = [
    (r"\bдобавляем\b", "добавьте"), (r"\bперемешиваем\b", "перемешайте"),
    (r"\bмешаем\b", "перемешайте"), (r"\bрежем\b", "нарежьте"),
    (r"\bнарезаем\b", "нарежьте"), (r"\bтрем\b", "натрите"),
    (r"\bвзбиваем\b", "взбейте"), (r"\bжарим\b", "обжарьте"),
    (r"\bварим\b", "сварите"), (r"\bзапекаем\b", "запеките"),
    (r"\bставим\b", "поставьте"), (r"\bберем\b", "возьмите"),
    (r"\bналиваем\b", "влейте"), (r"\bкидаем\b", "положите"),
    (r"\bкладем\b", "положите"), (r"\bпробуем\b", "попробуйте"),
    (r"\bсмотрим\b", "следите"), (r"\bзаливаем\b", "залейте"),
    (r"\bпосыпаем\b", "посыпьте"), (r"\bподаем\b", "подавайте"),
    (r"\bвыложить\b", "выложите"), (r"\bзалить\b", "залейте"),
    (r"\bразмешать\b", "размешайте"), (r"\bвыпекать\b", "выпекайте"),
    (r"\bсмешать\b", "смешайте"), (r"\bнамазать\b", "намажьте"),
]



def replace_taste_mentions(text: str, servings: int) -> str:
    salt, salt_unit = taste_amount("соль", servings)
    pepper, pepper_unit = taste_amount("перец", servings)
    text = re.sub(
        r"\bсоль и перец по вкусу\b",
        f"соль {format_amount(salt, salt_unit)} и перец {format_amount(pepper, pepper_unit)}",
        text,
        flags=re.I,
    )

    def repl(match: re.Match) -> str:
        name = match.group(1)
        value, unit = taste_amount(name, servings)
        return f"{name} {format_amount(value, unit)}"

    return re.sub(
        r"\b([a-zа-яё]{2,24}(?:\s+[a-zа-яё]{2,16})?)\s+по вкусу\b",
        repl,
        text,
        flags=re.I,
    )


def replace_spoon_mentions(text: str) -> str:
    text = re.sub(r"\([!?]+\)", "", text)
    text = re.sub(r"\s+", " ", text)

    def amount_for(name: str, rules: list, default: float) -> float:
        key = norm_text(name)
        for rule in rules:
            if rule[0] in key:
                return float(rule[1])
        return default

    def make_repl(rules: list, default: float):
        def repl(match: re.Match) -> str:
            qty = float(match.group(1).replace(",", "."))
            name = match.group(2) or ""
            value = qty * amount_for(name, rules, default)
            if value >= 10:
                value = round(value)
            return f"{format_amount(value, 'г')} {name}".strip()
        return repl

    # В источниках «1 стак.» и «1 ст.» означают стакан, а не столовую ложку.
    text = re.sub(
        r"\b(\d+(?:[.,]\d+)?)\s*(?:стак|стакан|чашк)\.?\s*([a-zа-яё]+(?:\s+[a-zа-яё]+)?)?",
        make_repl(CUP_RULES, 200.0),
        text,
        flags=re.I,
    )
    text = re.sub(
        r"\b(\d+(?:[.,]\d+)?)\s*ст\.\s*л\.\s*([a-zа-яё]+(?:\s+[a-zа-яё]+)?)?",
        make_repl([(n, v * 3) for n, v in TEASPON_RULES], 15.0),
        text,
        flags=re.I,
    )
    text = re.sub(
        r"\b(\d+(?:[.,]\d+)?)\s*ч\.\s*л\.\s*([a-zа-яё]+(?:\s+[a-zа-яё]+)?)?",
        make_repl(TEASPON_RULES, 3.0),
        text,
        flags=re.I,
    )
    text = re.sub(
        r"\b(\d+(?:[.,]\d+)?)\s*ст\.\s*([a-zа-яё]+(?:\s+[a-zа-яё]+)?)?",
        make_repl(CUP_RULES, 200.0),
        text,
        flags=re.I,
    )
    text = re.sub(r"\bщепотку\s+([a-zа-яё]+)", lambda m: f"2 г {m.group(1)}", text, flags=re.I)
    text = re.sub(r"\bчуть-чуть\s+([a-zа-яё]+\s+[a-zа-яё]+)", lambda m: f"2 г {m.group(1)}", text, flags=re.I)
    text = re.sub(r"\bслив\.\s*маслом\b", "сливочным маслом 20 г", text, flags=re.I)
    text = re.sub(r"\bс ложкой масла\b", "с 15 г масла", text, flags=re.I)
    text = re.sub(r"\bложку воды\b", "15 мл воды", text, flags=re.I)
    text = re.sub(r"\(!+\)", "", text)
    return text


def clean_step_text(raw: str, servings: int) -> str:
    text = re.sub(r"<[^>]+>", " ", str(raw or ""))
    text = re.sub(r"https?://\S+", " ", text)
    text = LEADING_NOISE.sub("", text)
    text = re.sub(
        r"\([^)]{0,200}(?:по желанию|как у меня|по вкусу|можно|если хоч|не обязательно)[^)]*\)",
        " ",
        text,
        flags=re.I,
    )
    text = re.sub(r"^следующий слой\s*[-:]?\s*", "Выложите слой: ", text, flags=re.I)
    text = re.sub(r"\b(?:а теперь|дальше|далее|затем|потом|ну вот|итак|собственно|кстати)\b\s*[,:!\-–]*\s*", " ", text, flags=re.I)
    text = re.sub(r"\bпо вкусу напомина", "напомина", text, flags=re.I)
    text = replace_spoon_mentions(text)
    text = replace_taste_mentions(text, servings)
    text = re.sub(r"\bпо вкусу\b", "2 г", text, flags=re.I)
    for pattern, replacement in COLLOQUIAL:
        text = re.sub(pattern, replacement, text, flags=re.I)
    text = re.sub(r"\?[^?!]*$", ".", text)
    text = re.sub(r"\s+", " ", text).strip(" .,;:-–")
    return text


def split_sentences(text: str) -> list[str]:
    if not text:
        return []
    protected = text
    # Защищаем точки в сокращениях и десятичных дробях, чтобы не разрезать шаг посреди меры.
    protected = re.sub(r"(?i)\b(?:ст|ч|т)\.\s*л\.", lambda m: m.group(0).replace(".", "§"), protected)
    protected = re.sub(r"(?<=\d),(?=\d)", "§DEC§", protected)
    raw_parts = re.split(
        r"(?<=[.!?])\s+(?=[А-ЯЁA-Z]|\d|добавьте|всыпьте|перемешайте|положите|влейте|нарежьте|обжарьте|сварите|запеките|выложите|залейте)"
        r"|(?<=[.!?])\s+$|\s*;\s*|\s+-\s+(?=[А-ЯЁ])",
        protected,
        flags=re.I,
    )
    parts = []
    for part in raw_parts:
        restored = part.replace("§DEC§", ",").replace("§", ".")
        restored = re.sub(r"\s+", " ", restored).strip(" .,;:-–")
        if len(restored) < 10:
            continue
        if restored and restored[0].islower():
            restored = restored[0].upper() + restored[1:]
        if len(restored) <= 150:
            parts.append(restored.rstrip(".") + ".")
            continue
        chunk = ""
        for piece in [p.strip() for p in restored.split(",") if p.strip()]:
            if chunk and len(chunk) + len(piece) + 2 > 150:
                parts.append(chunk.rstrip(".") + ".")
                chunk = piece
            else:
                chunk = f"{chunk}, {piece}" if chunk else piece
        if chunk:
            parts.append(chunk.rstrip(".") + ".")
    return parts


PREP_WORDS = ["нареж", "очист", "помой", "промой", "натри", "взбей", "смешай", "замес", "разогре", "растоп", "подогре", "просе", "отмер"]
COOK_WORDS = ["жар", "обжар", "подрумян", "вар", "кипят", "туш", "печ", "запек", "томи", "припуск", "держ", "огне", "духовк", "аэрогрил", "мультиварк", "сковор", "кастрюл"]
FINISH_WORDS = ["пода", "посып", "украс", "настоя", "осты", "вылож", "сними", "перелож", "сервир"]


def step_phase(step: str, index: int, total: int) -> str:
    key = norm_text(step)
    if any(word in key for word in FINISH_WORDS) or index >= total - 2:
        return "finish"
    if any(word in key for word in PREP_WORDS) or index <= 1:
        return "prepare"
    return "cook"


def step_icon(step: str, phase: str) -> str:
    key = norm_text(step)
    rules = [
        (("духовк", "запек", "аэрогрил", "гриль"), "fa-wind"),
        (("мультиварк",), "fa-gear"),
        (("кастрюл", "кипят", "варк", "суп", "борщ"), "fa-kitchen-set"),
        (("сковор", "обжар", "подрумян", "фритюр", "жар"), "fa-fire-burner"),
        (("блендер", "миксер", "взбей", "пробей"), "fa-blender"),
        (("нареж", "очист", "помой", "промой", "натри"), "fa-carrot"),
        (("яйц", "желтк", "белок", "омлет"), "fa-egg"),
        (("сыр", "сметана", "творог", "масло сливоч"), "fa-cheese"),
        (("масло", "маслом"), "fa-oil-can"),
        (("рыб", "лосос", "кревет", "форел"), "fa-fish"),
        (("куриц", "мясо", "говядин", "свин", "фарш"), "fa-drumstick-bite"),
        (("салат", "зелен", "укроп", "петрушк", "базилик", "кинз"), "fa-leaf"),
        (("помидор", "томат", "огурц", "кабач", "баклажан"), "fa-pepper-hot"),
        (("молок", "сливк", "бульон", "сок", "вино"), "fa-glass-water"),
        (("чай", "кофе", "напит"), "fa-mug-hot"),
        (("мук", "тесто", "хлеб", "просе"), "fa-bread-slice"),
        (("крупа", "рис", "греч", "макар", "спагетт"), "fa-wheat-awn"),
        (("минут", "часов", "насто", "томи", "выдерж"), "fa-clock-four"),
        (("пода", "украс", "посып", "вылож", "сервир"), "fa-bowl-rice"),
    ]
    for words, icon in rules:
        if any(word in key for word in words):
            return icon
    if phase == "finish":
        return "fa-bowl-food"
    return "fa-utensil-spoon"


def step_minutes(step: str) -> int | None:
    match = re.search(r"\b(\d+(?:[.,]\d+)?)\s*(минут|мин|час|ч)\b", step.lower())
    if not match:
        return None
    value = float(match.group(1).replace(",", "."))
    minutes = value * 60 if match.group(2).startswith("час") else value
    return min(180, max(1, round(minutes)))


def polish_steps(raw_steps: list, servings: int) -> list[str]:
    cleaned = []
    seen = set()
    for raw in raw_steps:
        text = clean_step_text(raw, servings)
        for sentence in split_sentences(text):
            key = norm_text(sentence)
            if len(key) < 10 or key in seen:
                continue
            if key.startswith(("готово", "приготовление", "приступим", "лирическое", "занимаемся")):
                continue
            if any(word in key for word in ("напомина", "здесь и", "по желанию", "как у меня", "коньяк", "для любимого")):
                continue
            if key.startswith("если ") and "пригора" not in key:
                continue
            seen.add(key)
            cleaned.append(sentence)
    if len(cleaned) > 10:
        cleaned = cleaned[:8] + cleaned[-2:]
    return cleaned


def detect_methods(raw_steps: list, title: str, category: str) -> tuple[list[str], str | None]:
    text = norm_text(" ".join([title, category] + [str(s) for s in raw_steps]))
    has_pot = category == "Супы" or any(w in text for w in ("кастрюл", "вар", "отвар", "бульон", "суп ", "борщ", "щи ", "кипят"))
    has_pan = any(w in text for w in ("сковор", "жар", "обжар", "подрумян", "фритюр", "гриль"))
    has_air = any(w in text for w in ("духовк", "запеч", "выпеч", "аэрогрил", "гриль", "конвекц", "пеките"))
    has_multi = any(w in text for w in ("мультиварк", "туш", "томи", "задерж", "медлен"))

    methods = []
    if has_pot:
        methods.append("pot")
    if has_pan:
        methods.append("pan")
    if has_air:
        methods.append("airfryer")
    if has_multi:
        methods.append("multicooker")
    if not methods and category == "Выпечка":
        methods, has_air = ["airfryer"], True
    if not methods and category == "Мясо":
        methods, has_pan = ["pan"], True

    # Основной способ — тот, без которого блюдо не получится.
    # У супов это кастрюля, у выпечки — духовка/аэрогриль, у тушёных — мультиварка,
    # у остальных — сковорода. Так один и тот же рецепт не попадает во все категории.
    if category == "Супы":
        primary = "pot"
    elif has_multi:
        primary = "multicooker"
    elif has_air:
        primary = "airfryer"
    elif has_pan:
        primary = "pan"
    elif has_pot:
        primary = "pot"
    else:
        primary = None
    return methods, primary


def polish_recipe(recipe: dict) -> dict | None:
    if is_component_recipe(recipe.get("title", "")):
        return None
    servings = max(1, int(recipe.get("servings") or 4))
    raw_steps = recipe.get("steps") or []
    steps = polish_steps(raw_steps, servings)
    if len(steps) < 2:
        return None
    recipe["ingredients"] = polish_ingredients(recipe.get("ingredients") or [], servings)
    if len(recipe["ingredients"]) < 2:
        return None
    recipe["steps"] = steps
    recipe["stepPhases"] = [step_phase(step, i, len(steps)) for i, step in enumerate(steps)]
    recipe["stepIcons"] = [step_icon(step, phase) for step, phase in zip(steps, recipe["stepPhases"])]
    recipe["stepMinutes"] = [step_minutes(step) for step in steps]
    recipe["methods"], recipe["primaryMethod"] = detect_methods(raw_steps, recipe.get("title", ""), recipe.get("category", ""))

    # Время готовки считаем из шагов, а не из значения «по умолчанию 30 минут».
    estimated = min(300, sum(value or 0 for value in recipe["stepMinutes"]) + 7)
    recipe["minutes"] = min(360, max(int(recipe.get("minutes") or 0), estimated, 10))

    # У UniTools ссылки на фото отдаются с 403 — ставим иллюстрацию вместо битых картинок.
    image = recipe.get("image")
    if image and "theunitools.com" in str(image):
        recipe["image"] = None
    recipe["icon"] = recipe_icon(recipe)
    ensure_nutrition(recipe)
    return recipe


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

    before = len(unitools) + len(povarenok)
    recipes = [item for recipe in unitools + povarenok if (item := polish_recipe(recipe))]
    print(f"После чистки осталось: {len(recipes)} рецептов (убрано {before - len(recipes)})")
    payload = {
        "meta": {
            "title": "Рецептура",
            "owner": "Домашняя коллекция",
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
