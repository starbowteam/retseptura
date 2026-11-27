"""Прогоняем ВСЕ рецепты через ИИ-редактора и сохраняем результат.

Запуск: python tools/ai_polish.py
Промежуточные ответы складываются в data/_cache/ai, поэтому при обрыве
сценарий продолжается с того места, где остановился.
"""

from __future__ import annotations

import json
import random
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))

from fetch_datasets import (  # noqa: E402
    detect_methods,
    step_icon,
    step_minutes,
    step_phase,
)

DATA_FILE = ROOT / "data" / "recipes.json"
CACHE = ROOT / "data" / "_cache" / "ai"
CACHE_FILE = CACHE / "results.json"
BASE_URL = "https://token-shop.online/v1/messages"
MODEL = "deepseek-v4-flash"
BATCH = 12
WORKERS = 6

CATEGORIES = [
    "Супы", "Салаты", "Завтраки", "Мясо", "Рыба", "Овощи",
    "Выпечка", "Десерты", "Напитки", "Основное",
]
METHODS = ["pot", "pan", "airfryer", "multicooker"]

SYSTEM = (
    "Ты главный кулинарный редактор сборника рецептов для Надежды Аришиной, которой 75 лет. "
    "Твоя задача — сделать каждый рецепт понятным, спокойным и точным. "
    "Перепиши шаги короткими действиями в повелительном наклонении: что взять, что сделать, сколько времени. "
    "Убери все комментарии составителя, рассуждения, сравнения, шутки, эмодзи, обещания вкуса, "
    "фразы «например», «как у меня», «по желанию», «у меня получилось», «совет», «не обязательно», "
    "«по вашему вкусу». Не меняй продукты и их количество. Не добавляй новых продуктов. "
    "ОБЯЗАТЕЛЬНО сохрани все времена и температуры из исходника. Если время варки, жарки, тушения, "
    "запекания или настаивания не указано, добавь реалистичное время в минутах. "
    "Для подготовительных действий время можно указать 0. "
    "Верни СТРОГО JSON-массив без пояснений и без обёртки в тройные кавычки, по одному объекту на рецепт: "
    '[{"id":"идети_reцепта","category":"odna iz: '
    + "|".join(CATEGORIES)
    + '","method":"odna iz: '
    + "|".join(METHODS)
    + '","minutes":45,"description":"одно короткое предложение или пустая строка",'
    '"steps":[{"text":"Короткое понятное действие с указанием времени.","minutes":10}]}]. '
    "Всего шагов от 3 до 10, каждый текст до 200 символов. Верни все запрошенные рецепты в том же порядке."
)

BAD_PHRASES = (
    "например", "как у меня", "по желанию", "у меня", "совет", "не обязательно",
    "получилось", "вкусн", "наверное", "если хотите", "по вашему", "лирическое",
    "попробуйте на вкус", "по вкусу", "это важно", "заметка", "комментарий",
)


def env_key() -> str:
    text = (ROOT / ".env").read_text(encoding="utf-8")
    match = re.search(r'ANTHROPIC_API_KEY\s*=\s*["\']?([^"\'\s]+)', text)
    return match.group(1) if match else ""


def compact(recipe: dict) -> dict:
    return {
        "id": recipe["id"],
        "title": recipe["title"],
        "category": recipe.get("category"),
        "servings": recipe.get("servings"),
        "minutes": recipe.get("minutes"),
        "ingredients": [item["name"] for item in recipe.get("ingredients", [])[:18]],
        "steps": [str(step)[:180] for step in recipe.get("steps", [])[:10]],
    }


def request(batch: list[dict], key: str) -> str:
    payload = {
        "model": MODEL,
        "max_tokens": 10000,
        "system": SYSTEM,
        "messages": [{"role": "user", "content": json.dumps([compact(r) for r in batch], ensure_ascii=False)}],
    }
    last_error = None
    for attempt in range(10):
        try:
            req = Request(
                BASE_URL,
                data=json.dumps(payload).encode("utf-8"),
                headers={
                    "x-api-key": key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
            )
            with urlopen(req, timeout=300) as response:
                result = json.load(response)
            text = "".join(part.get("text", "") for part in result.get("content", [])).strip()
            text = text.strip("`").removeprefix("json").strip()
            json.loads(text)  # проверяем до того, как положить в кеш
            return text
        except (HTTPError, URLError, ValueError, TimeoutError, json.JSONDecodeError) as error:
            last_error = error
            if isinstance(error, HTTPError) and error.code == 429:
                retry_after = error.headers.get("Retry-After")
                try:
                    delay = max(20, min(120, int(retry_after))) if retry_after else min(90, 20 + 10 * attempt)
                except (TypeError, ValueError):
                    delay = min(90, 20 + 10 * attempt)
            else:
                delay = min(45, 3 * (2 ** attempt))
            time.sleep(delay + random.random() * 2)
    raise RuntimeError(f"ИИ не ответил после 10 попыток: {last_error}")


def clean_step(text: str) -> str:
    text = re.sub(r"\s+", " ", str(text or "")).strip(" .,;:-–")
    text = re.sub(r"[`*_#\[\]]", "", text)
    if not text:
        return ""
    if text[0].islower():
        text = text[0].upper() + text[1:]
    return text[:220] + "."


def apply_result(recipe: dict, result: dict | None) -> dict:
    old_steps = list(recipe.get("steps") or [])
    steps: list[str] = []
    step_minutes_list: list[int | None] = []

    if isinstance(result, dict):
        raw_steps = result.get("steps") or []
        if isinstance(raw_steps, list):
            for item in raw_steps:
                if isinstance(item, dict):
                    text = clean_step(item.get("text"))
                    minutes = item.get("minutes")
                else:
                    text = clean_step(item)
                    minutes = None
                if len(text) < 12 or len(steps) >= 10:
                    continue
                if any(bad in text.lower() for bad in BAD_PHRASES):
                    continue
                steps.append(text)
                if isinstance(minutes, (int, float)):
                    step_minutes_list.append(max(0, min(180, int(round(minutes)))))
                else:
                    step_minutes_list.append(step_minutes(text))

    if len(steps) < 3:
        steps = old_steps[:10]
        step_minutes_list = [step_minutes(step) for step in steps]

    recipe["steps"] = steps
    recipe["stepMinutes"] = step_minutes_list
    recipe["stepPhases"] = [step_phase(step, i, len(steps)) for i, step in enumerate(steps)]
    recipe["stepIcons"] = [step_icon(step, phase) for step, phase in zip(steps, recipe["stepPhases"])]

    if isinstance(result, dict):
        category = str(result.get("category") or "").strip()
        if category in CATEGORIES:
            recipe["category"] = category
        description = str(result.get("description") or "").strip()
        if 20 <= len(description) <= 240 and not any(bad in description.lower() for bad in BAD_PHRASES):
            recipe["description"] = clean_step(description)
        method = str(result.get("method") or "").strip()
        if method in METHODS:
            recipe["primaryMethod"] = method
            recipe["methods"] = sorted(set((recipe.get("methods") or []) + [method]))
        minutes = result.get("minutes")
        if isinstance(minutes, (int, float)) and 5 <= minutes <= 360:
            recipe["minutes"] = int(round(minutes))

    total = sum(value or 0 for value in recipe["stepMinutes"])
    recipe["minutes"] = max(recipe.get("minutes") or 0, min(360, total + 5))
    if recipe["minutes"] < 10:
        recipe["minutes"] = 10
    if not recipe.get("primaryMethod"):
        _, primary = detect_methods(old_steps, recipe.get("title", ""), recipe.get("category", ""))
        recipe["primaryMethod"] = primary
        recipe["methods"] = [primary] if primary else []
    return recipe


def main() -> None:
    key = env_key()
    if not key:
        raise SystemExit("Нет ANTHROPIC_API_KEY в .env")

    recipes = json.loads(DATA_FILE.read_text(encoding="utf-8"))["recipes"]
    CACHE.mkdir(parents=True, exist_ok=True)
    results: dict[str, dict] = json.loads(CACHE_FILE.read_text(encoding="utf-8")) if CACHE_FILE.exists() else {}
    todo = [recipe for recipe in recipes if recipe["id"] not in results]
    print(f"Всего: {len(recipes)}. Уже обработано: {len(results)}. Осталось: {len(todo)}", flush=True)
    if not todo:
        print("Все рецепты уже обработаны ИИ", flush=True)
        return

    batches = [todo[i:i + BATCH] for i in range(0, len(todo), BATCH)]
    done = 0
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        futures = {pool.submit(request, batch, key): batch for batch in batches}
        for future in as_completed(futures):
            batch = futures[future]
            try:
                parsed = json.loads(future.result())
                for item in parsed:
                    if isinstance(item, dict) and item.get("id"):
                        results[str(item["id"])] = item
            except Exception as error:
                print(f"Ошибка ИИ: {error}", flush=True)
            done += 1
            CACHE_FILE.write_text(json.dumps(results, ensure_ascii=False), encoding="utf-8")
            if done % 5 == 0 or done == len(batches):
                remaining = len(recipes) - len(results)
                print(f"Готово батчей: {done}/{len(batches)}. В кеше: {len(results)}. Осталось рецептов: {remaining}", flush=True)

    missing = [recipe["id"] for recipe in recipes if recipe["id"] not in results]
    if missing:
        print(f"Внимание: без ИИ-ответа осталось {len(missing)} рецептов, применена обычная чистка", flush=True)

    for recipe in recipes:
        apply_result(recipe, results.get(recipe["id"]))

    payload = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    payload["recipes"] = recipes  # записываем именно отредактированные рецепты
    payload["meta"]["count"] = len(recipes)
    payload["meta"]["aiPolished"] = len(results)
    DATA_FILE.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Готово: {len(results)} рецептов обработано ИИ. Файл обновлён: {DATA_FILE}", flush=True)


if __name__ == "__main__":
    main()
