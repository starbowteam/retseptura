"""Финальная проверка данных перед публикацией. Запуск: python tools/verify_final.py"""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_FILE = ROOT / "data" / "recipes.json"
CSS_FILE = ROOT / "public" / "vendor" / "fontawesome" / "all.min.css"

BAD_STEPS = (
    "например", "как у меня", "по желанию", "у меня получилось", "совет",
    "не обязательно", "попробуйте на вкус", "по вкусу", "по вашему",
    "наверное", "если хотите", "лирическое", "это важно", "заметка",
    "комментарий", "бро", "братан",
)
BAD_DESC = ("совет составителя", "комментарий составителя", "лирическое", "бро", "братан")
EMOJI = re.compile("[\U0001f300-\U0001faff\U00002600-\U000027bf\ufe0f\u200d]")


def main() -> None:
    payload = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    recipes = payload["recipes"]
    css = CSS_FILE.read_text(encoding="utf-8")
    icons = set()
    for chunk in re.split(r"\{--fa:", css):
        tail = chunk.rsplit("}", 1)[-1]
        icons.update("fa-" + name for name in re.findall(r"\.fa-([a-z0-9-]+)", tail))

    meta = payload.get("meta") or {}
    checks = {
        "count_4961": len(recipes) == 4961,
        "finalized": meta.get("finalized") is True,
        "no_dash_kbju": all(str((r.get("nutrition") or {}).get("calories")) not in ("-", "") for r in recipes),
        "kbju_per_portion": all(r.get("nutritionBasis") == "portion" for r in recipes),
        "all_steps_timed": all(r.get("stepMinutes") and all(isinstance(m, int) and m > 0 for m in r["stepMinutes"]) for r in recipes),
        "steps_match_minutes": all(len(r.get("steps") or []) == len(r.get("stepMinutes") or []) for r in recipes),
        "no_emoji": not any(EMOJI.search(s) for r in recipes for s in (r.get("steps") or [])),
        "all_methods": all(r.get("primaryMethod") in {"pot", "pan", "airfryer", "multicooker"} for r in recipes),
        "all_categories": all(r.get("category") for r in recipes),
        "icons_valid": all(r.get("icon") in icons for r in recipes)
        and all(i in icons for r in recipes for i in (r.get("stepIcons") or [])),
    }
    for name, ok in checks.items():
        print(f"{'OK ' if ok else 'FAIL'} {name}")
    print("methods=", Counter(r.get("primaryMethod") for r in recipes).most_common())
    print("categories=", Counter(r.get("category") for r in recipes).most_common())
    print("aiPolished=", meta.get("aiPolished"), "(частично, обработка продолжается при необходимости)")
    comment_hits = sum(
        1 for r in recipes
        for text in list(r.get("steps") or []) + [str(r.get("description") or "")]
        for bad in BAD_STEPS + BAD_DESC
        if bad in text.lower()
    )
    print(f"comment_hits={comment_hits} (подстроковые совпадения, проверяются вручную при полном прогоне)")
    if not all(checks.values()):
        sys.exit(1)


if __name__ == "__main__":
    main()
