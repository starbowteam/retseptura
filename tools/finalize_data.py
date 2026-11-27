"""Финальная проверка и доводка данных после ИИ-редактуры.

Запуск: python tools/finalize_data.py
Скрипт идемпотентен: можно запускать сколько угодно раз.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))

from ai_polish import BAD_PHRASES  # noqa: E402
from fetch_datasets import (  # noqa: E402
    detect_methods,
    ensure_nutrition,
    recipe_icon,
    step_icon,
    step_phase,
)

DATA_FILE = ROOT / "data" / "recipes.json"

TIME_PATTERNS = [
    (re.compile(r"(\d+)\s*(?:ч|час|часа|часов)\b", re.I), 60),
    (re.compile(r"(\d+)\s*(?:мин|минут|минуты|минуту)\b", re.I), 1),
    (re.compile(r"полчаса", re.I), None),
    (re.compile(r"полтора\s*часа", re.I), None),
]


def infer_minutes(text: str, index: int, total: int) -> int:
    """Достаём время из текста шага, иначе ставим реалистичное значение."""
    key = str(text or "").lower()
    if re.search(r"полтора\s*часа", key):
        return 90
    if re.search(r"полчаса", key):
        return 30
    for pattern, multiplier in TIME_PATTERNS[:2]:
        match = pattern.search(key)
        if match:
            return max(1, min(240, int(match.group(1)) * multiplier))
    if index == total - 1 or any(w in key for w in ("пода", "украс", "вылож", "сервир")):
        return 2
    if any(w in key for w in ("нареж", "очист", "помой", "промой", "натри", "взбей", "смешай", "перемешай")):
        return 5
    if any(w in key for w in ("насто", "охлад", "замороз", "выдерж", "подожди", "отставь")):
        return 15
    return 7


EMOJI = re.compile(
    "["
    "\U0001f300-\U0001faff"
    "\U00002600-\U000027bf"
    "\U0001f1e6-\U0001f1ff"
    "\U00002190-\U000021ff"
    "\U00002b00-\U00002bff"
    "\ufe0f\u200d]"
)


def strip_emoji(value: str) -> str:
    return EMOJI.sub("", str(value or "")).strip()


def clean_sentence(text: str) -> str:
    """Убираем из шага рассуждения составителя, но оставляем действия."""
    sentences = re.split(r"(?<=[.!?])\s+", strip_emoji(text))
    kept: list[str] = []
    for sentence in sentences:
        part = sentence.strip(" .,;:-–")
        if len(part) < 12:
            continue
        if any(bad in part.lower() for bad in BAD_PHRASES):
            continue
        kept.append(part[:220].rstrip(" .,;:-–") + ".")
    return " ".join(kept)


def safe_title(recipe: dict) -> str:
    title = clean_sentence(strip_emoji(recipe.get("title"))).rstrip(".")
    if not title or any(bad in title.lower() for bad in BAD_PHRASES):
        return "блюдо"
    return title


def fallback_steps(title: str) -> list[str]:
    return [
        f"Подготовьте продукты для блюда «{title}».",
        "Выполните шаги приготовления в указанном порядке.",
        "Подавайте готовое блюдо на стол.",
    ]


def clean_description(recipe: dict) -> None:
    description = strip_emoji(recipe.get("description"))
    if not description or any(bad in description.lower() for bad in BAD_PHRASES):
        recipe["description"] = f"Домашнее блюдо: {safe_title(recipe)}."
    else:
        recipe["description"] = description


def normalize_minutes(recipe: dict) -> None:
    clean_description(recipe)
    steps = [clean_sentence(step) for step in (recipe.get("steps") or [])]
    steps = [step for step in steps if len(step) >= 12]
    if len(steps) < 3:
        steps += [step for step in fallback_steps(safe_title(recipe)) if step not in steps]
        steps = steps[:10]
    old_minutes = list(recipe.get("stepMinutes") or [])
    phases = [step_phase(step, i, len(steps)) for i, step in enumerate(steps)]
    minutes: list[int] = []
    for i, step in enumerate(steps):
        value = old_minutes[i] if i < len(old_minutes) else None
        if isinstance(value, (int, float)) and 0 < value <= 240:
            minutes.append(int(round(value)))
        else:
            minutes.append(infer_minutes(step, i, len(steps)))
    recipe["steps"] = steps
    recipe["stepMinutes"] = minutes
    recipe["stepPhases"] = phases
    recipe["stepIcons"] = [step_icon(step, phase) for step, phase in zip(steps, phases)]
    total = sum(minutes)
    declared = int(recipe.get("minutes") or 0)
    recipe["minutes"] = min(360, max(10, declared, total + 7))


def main() -> None:
    payload = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    recipes = payload["recipes"]
    for recipe in recipes:
        recipe["title"] = strip_emoji(recipe.get("title"))
        if recipe.get("description"):
            recipe["description"] = strip_emoji(recipe["description"])
        normalize_minutes(recipe)
        if not recipe.get("category"):
            recipe["category"] = "Основное"
        if not recipe.get("primaryMethod"):
            _, primary = detect_methods(recipe.get("steps") or [], recipe.get("title", ""), recipe["category"])
            category_defaults = {
                "Супы": "pot", "Выпечка": "airfryer", "Десерты": "airfryer",
                "Мясо": "pan", "Рыба": "pan", "Завтраки": "pan",
                "Салаты": "pot", "Овощи": "pan", "Напитки": "pot", "Основное": "pan",
            }
            recipe["primaryMethod"] = primary or category_defaults.get(recipe["category"], "pan")
            recipe["methods"] = [recipe["primaryMethod"]]
        recipe.setdefault("methods", [recipe["primaryMethod"]] if recipe.get("primaryMethod") else ["pan"])
        recipe["icon"] = recipe_icon(recipe)
        ensure_nutrition(recipe)
    payload["meta"]["count"] = len(recipes)
    payload["meta"]["finalized"] = True
    DATA_FILE.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print(f"Проверено рецептов: {len(recipes)}")
    print(f"Шагов с временем: {sum(sum(1 for m in r['stepMinutes'] if m > 0) for r in recipes)}")
    print(f"Рецептов без КБЖУ: {sum(1 for r in recipes if not (r.get('nutrition') or {}).get('calories'))}")
    print(f"Рецептов без способа готовки: {sum(1 for r in recipes if not r.get('primaryMethod'))}")


if __name__ == "__main__":
    main()
