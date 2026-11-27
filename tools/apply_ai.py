"""Применить кеш ИИ-ответов к data/recipes.json.

Используется после ai_polish.py: гарантирует, что в файл попадут именно
отредактированные рецепты, а не исходная копия. Запуск: python tools/apply_ai.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))

from ai_polish import CACHE_FILE, DATA_FILE, apply_result  # noqa: E402


def main() -> None:
    payload = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    recipes = payload["recipes"]
    results = json.loads(CACHE_FILE.read_text(encoding="utf-8")) if CACHE_FILE.exists() else {}
    for recipe in recipes:
        apply_result(recipe, results.get(recipe["id"]))
    payload["recipes"] = recipes
    payload["meta"]["count"] = len(recipes)
    payload["meta"]["aiPolished"] = len(results)
    DATA_FILE.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Применено ИИ-ответов: {len(results)}. Рецептов в файле: {len(recipes)}")


if __name__ == "__main__":
    main()
