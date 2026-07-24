#!/usr/bin/env python3
"""
Convert recipes from a Word .docx file into JSON for an Android app.

Usage:
  python tools/recipe-import/word_recipes_to_json.py rezepte.docx -o recipes.json
  python tools/recipe-import/word_recipes_to_json.py rezepte.docx --android-assets C:/path/to/MyApp/app/src/main/assets

Expected Word structure per recipe:
  Recipe title as a heading or a standalone title line
  Zutaten:
  - 200 g Mehl
  - 2 Eier
  Zubereitung:
  1. Alles mischen.
  2. Backen.

Optional fields detected:
  Portionen: 4
  Zeit: 45 Minuten
  Kategorie: Dessert
  Notizen:
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable
from xml.etree import ElementTree as ET


WORD_NS = {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
}

SECTION_INGREDIENTS = "ingredients"
SECTION_INSTRUCTIONS = "instructions"
SECTION_NOTES = "notes"

SECTION_ALIASES = {
    SECTION_INGREDIENTS: {
        "zutaten",
        "ingredienten",
        "ingredients",
        "einkaufsliste",
    },
    SECTION_INSTRUCTIONS: {
        "zubereitung",
        "anleitung",
        "zubereitungsschritte",
        "schritte",
        "kochschritte",
        "instructions",
        "directions",
    },
    SECTION_NOTES: {
        "notizen",
        "notiz",
        "hinweise",
        "tipp",
        "tipps",
        "notes",
    },
}

META_ALIASES = {
    "servings": {"portionen", "portion", "personen", "servings"},
    "time": {"zeit", "dauer", "gesamtzeit", "kochzeit", "backzeit", "time"},
    "category": {"kategorie", "gang", "art", "category"},
}


@dataclass
class Paragraph:
    text: str
    style: str = ""


@dataclass
class Recipe:
    title: str
    ingredients: list[str] = field(default_factory=list)
    instructions: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    servings: str = ""
    time: str = ""
    category: str = ""

    def to_dict(self) -> dict:
        return {
            "id": slugify(self.title),
            "title": self.title,
            "category": self.category,
            "servings": self.servings,
            "time": self.time,
            "ingredients": self.ingredients,
            "instructions": self.instructions,
            "notes": self.notes,
        }


def slugify(value: str) -> str:
    value = value.lower()
    replacements = {
        "ä": "ae",
        "ö": "oe",
        "ü": "ue",
        "ß": "ss",
    }
    for old, new in replacements.items():
        value = value.replace(old, new)
    value = re.sub(r"[^a-z0-9]+", "-", value).strip("-")
    return value or "rezept"


def normalize_label(value: str) -> str:
    value = value.lower().strip()
    value = re.sub(r"[:：]+$", "", value)
    return re.sub(r"\s+", " ", value)


def clean_line(value: str) -> str:
    value = value.strip()
    value = re.sub(r"^[•●▪◦\-–—*]\s*", "", value)
    value = re.sub(r"^\d+[\.)]\s*", "", value)
    return re.sub(r"\s+", " ", value).strip()


def is_heading(paragraph: Paragraph) -> bool:
    style = paragraph.style.lower()
    return style.startswith("heading") or style.startswith("titel") or style.startswith("ueberschrift")


def section_for_line(line: str) -> str | None:
    normalized = normalize_label(line)
    for section, aliases in SECTION_ALIASES.items():
        if normalized in aliases:
            return section
    return None


def split_meta(line: str) -> tuple[str, str] | None:
    if ":" not in line:
        return None
    label, value = line.split(":", 1)
    normalized = normalize_label(label)
    value = value.strip()
    if not value:
        return None
    for key, aliases in META_ALIASES.items():
        if normalized in aliases:
            return key, value
    return None


def docx_paragraphs(docx_path: Path) -> list[Paragraph]:
    if docx_path.suffix.lower() != ".docx":
        raise ValueError("Bitte eine .docx-Datei verwenden. Alte .doc-Dateien vorher in Word als .docx speichern.")

    try:
        with zipfile.ZipFile(docx_path) as archive:
            document_xml = archive.read("word/document.xml")
    except KeyError as exc:
        raise ValueError("Die Datei sieht nicht wie eine gueltige Word-.docx-Datei aus.") from exc

    root = ET.fromstring(document_xml)
    paragraphs: list[Paragraph] = []

    for paragraph in root.findall(".//w:p", WORD_NS):
        text_parts = [node.text or "" for node in paragraph.findall(".//w:t", WORD_NS)]
        text = "".join(text_parts).strip()
        style_node = paragraph.find("./w:pPr/w:pStyle", WORD_NS)
        style = ""
        if style_node is not None:
            style = style_node.attrib.get(f"{{{WORD_NS['w']}}}val", "")

        paragraphs.append(Paragraph(text=text, style=style))

    return paragraphs


def parse_recipes(paragraphs: Iterable[Paragraph]) -> list[Recipe]:
    paragraph_list = list(paragraphs)
    recipes: list[Recipe] = []
    current: Recipe | None = None
    active_section: str | None = None

    def start_recipe(title: str) -> None:
        nonlocal current, active_section
        if current is not None:
            recipes.append(current)
        current = Recipe(title=clean_line(title))
        active_section = None

    for index, paragraph in enumerate(paragraph_list):
        line = paragraph.text.strip()
        if not line:
            continue

        detected_section = section_for_line(line)
        meta = split_meta(line)

        if is_heading(paragraph) and detected_section is None:
            start_recipe(line)
            continue

        if current is None:
            start_recipe(line)
            continue

        if detected_section is not None:
            active_section = detected_section
            continue

        if meta is not None:
            key, value = meta
            setattr(current, key, value)
            continue

        cleaned = clean_line(line)
        if not cleaned:
            continue

        following = paragraph_list[index + 1 : index + 6]
        if looks_like_new_recipe_title(paragraph, line, current, following):
            start_recipe(line)
        elif active_section == SECTION_INGREDIENTS:
            current.ingredients.append(cleaned)
        elif active_section == SECTION_INSTRUCTIONS:
            current.instructions.append(cleaned)
        elif active_section == SECTION_NOTES:
            current.notes.append(cleaned)
        else:
            current.notes.append(cleaned)

    if current is not None:
        recipes.append(current)

    return [recipe for recipe in recipes if recipe.title]


def looks_like_new_recipe_title(
    paragraph: Paragraph,
    line: str,
    current: Recipe,
    following: Iterable[Paragraph] = (),
) -> bool:
    if is_heading(paragraph):
        return True
    if ":" in line:
        return False
    words = line.split()
    if not (1 <= len(words) <= 8) or line.endswith((".", "!", "?", ";", ",")):
        return False

    has_recipe_content = bool(current.ingredients or current.instructions or current.notes)
    if not has_recipe_content:
        return False

    meaningful_following = [item for item in following if item.text.strip()]
    for item in meaningful_following[:3]:
        if section_for_line(item.text) is not None or split_meta(item.text) is not None:
            return True
        if is_heading(item):
            break
    return False


def ensure_unique_ids(recipes: list[dict]) -> list[dict]:
    seen: dict[str, int] = {}
    for recipe in recipes:
        base_id = recipe["id"]
        count = seen.get(base_id, 0)
        seen[base_id] = count + 1
        if count:
            recipe["id"] = f"{base_id}-{count + 1}"
    return recipes


def write_output(recipes: list[Recipe], output_path: Path) -> None:
    payload = {
        "schemaVersion": 1,
        "recipes": ensure_unique_ids([recipe.to_dict() for recipe in recipes]),
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Konvertiert Rezepte aus einer Word-.docx-Datei in Android-freundliches JSON.")
    parser.add_argument("docx", type=Path, help="Pfad zur Word-Datei, z.B. rezepte.docx")
    parser.add_argument("-o", "--output", type=Path, default=Path("recipes.json"), help="Ziel-JSON-Datei")
    parser.add_argument(
        "--android-assets",
        type=Path,
        help="Optional: Android-Assets-Ordner, z.B. C:/MeinProjekt/app/src/main/assets",
    )
    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()

    try:
        paragraphs = docx_paragraphs(args.docx)
        recipes = parse_recipes(paragraphs)
        if not recipes:
            raise ValueError("Keine Rezepte gefunden. Nutze pro Rezept am besten eine Ueberschrift plus 'Zutaten:' und 'Zubereitung:'.")

        write_output(recipes, args.output)

        copied_to = None
        if args.android_assets:
            args.android_assets.mkdir(parents=True, exist_ok=True)
            copied_to = args.android_assets / args.output.name
            shutil.copy2(args.output, copied_to)

        print(f"Fertig: {len(recipes)} Rezept(e) nach {args.output} geschrieben.")
        if copied_to:
            print(f"Android-Asset aktualisiert: {copied_to}")
        return 0
    except Exception as exc:
        print(f"Fehler: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
