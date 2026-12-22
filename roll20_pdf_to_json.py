# /// script
# requires-python = ">=3.10"
# dependencies = [
#     "pypdf",
# ]
# ///
#!/usr/bin/env python3
"""
roll20_pdf_to_json-v2.py
Version tolérante aux variations de version de pypdf pour l'extraction
de fiches D&D 5.5 (2024) exportées en PDF depuis Roll20.

Usage:
    uv run roll20_pdf_to_json-v2.py "Scare Kukra.pdf"
    python roll20_pdf_to_json-v2.py "Scare Kukra.pdf" -o "output.json"
"""

import argparse
import json
import re
from pathlib import Path
from typing import Dict, List, Optional

import pypdf


ABILITY_MAP = {
    "STRENGTH": "str",
    "DEXTERITY": "dex",
    "CONSTITUTION": "con",
    "INTELLIGENCE": "int",
    "WISDOM": "wis",
    "CHARISMA": "cha",
}

SKILL_MAP = {
    "Athletics": "ath",
    "Acrobatics": "acr",
    "Sleight of Hand": "slt",
    "Stealth": "ste",
    "Arcana": "arc",
    "History": "his",
    "Investigation": "inv",
    "Nature": "nat",
    "Religion": "rel",
    "Animal Handling": "ani",
    "Insight": "ins",
    "Medicine": "med",
    "Perception": "prc",
    "Survival": "sur",
    "Deception": "dec",
    "Intimidation": "itm",
    "Performance": "prf",
    "Persuasion": "per",
}

ABILITY_BLOCKS = [
    ("STRENGTH", "str", ["Athletics"]),
    ("DEXTERITY", "dex", ["Acrobatics", "Sleight of Hand", "Stealth"]),
    ("CONSTITUTION", "con", []),
    ("INTELLIGENCE", "int", ["Arcana", "History", "Investigation", "Nature", "Religion"]),
    ("WISDOM", "wis", ["Animal Handling", "Insight", "Medicine", "Perception", "Survival"]),
    ("CHARISMA", "cha", ["Deception", "Intimidation", "Performance", "Persuasion"]),
]


def _search(pattern: str, text: str, default: str = "", flags: int = re.MULTILINE | re.IGNORECASE) -> str:
    m = re.search(pattern, text, flags)
    return m.group(1).strip() if m else default


def _search_int(pattern: str, text: str, default: int = 0) -> int:
    val = _search(pattern, text, "")
    m = re.search(r"-?\d+", val)
    return int(m.group(0)) if m else default


def _parse_diamond_list(header: str, next_header: Optional[str], text: str) -> List[str]:
    if next_header:
        pattern = rf"{header}\s*(.*?)(?:\s*{next_header}|\Z)"
    else:
        pattern = rf"{header}\s*(.*)\Z"
    m = re.search(pattern, text, re.DOTALL | re.IGNORECASE)
    if not m:
        return []
    block = re.sub(r"\s+", " ", m.group(1))
    return [item.strip() for item in block.split("◆") if item.strip()]


def extract_roll20_pdf_to_json(pdf_path: str) -> Dict:
    reader = pypdf.PdfReader(pdf_path)
    pages_text = [page.extract_text() or "" for page in reader.pages]

    p1 = pages_text[0] if len(pages_text) > 0 else ""
    p2 = pages_text[1] if len(pages_text) > 1 else ""
    p3 = pages_text[2] if len(pages_text) > 2 else ""

    # --- 1. Identité / Meta ---
    lines_p1 = [l.strip() for l in p1.splitlines() if l.strip()]
    char_name = lines_p1[0] if lines_p1 else "Unknown"
    background = _search(r"([A-Za-z0-9 '’\-]+?)\s+BACKGROUND", p1)
    species = _search(r"([A-Za-z0-9 '’\-]+?)\s+SPECIES", p1)
    class_line = _search(r"([A-Za-z0-9 '’\-]+?\s+\d+)\s+CLASS", p1)
    subclass = _search(r"SPECIES\s+([^\n]+?)\s+SUBCLASS", p1)
    if subclass.upper() == "SUBCLASS":
        subclass = ""

    classes = []
    if class_line:
        m = re.match(r"(.+?)\s+(\d+)$", class_line)
        if m:
            classes.append({
                "name": m.group(1).strip(),
                "subclass": subclass,
                "level": int(m.group(2)),
            })

    xp_match = re.search(r"(\d+)\s*/\s*\d+\s+XP", p1, re.IGNORECASE)
    xp = int(xp_match.group(1)) if xp_match else 0

    # Tolérant à l'ordre ou aux espaces autour d'ALIGNMENT
    alignment = _search(r"ALIGNMENT\s+([A-Za-z ]+?)\s*(?:PRONOUNS|LANGUAGES|\n)", p2)
    size = _search(r"SIZE\s+([A-Za-z]+)", p1) or _search(r"Size:\s*([A-Za-z]+)", p2)

    # --- 2. Vitals ---
    ac = _search_int(r"CLASS\s+(\d+)\s+SHIELD", p1)
    hp_current = _search_int(r"TEMP\s+(\d+)\s+CURRENT", p1)
    hp_max = _search_int(r"CURRENT\s+(\d+)\s+MAX", p1)
    hit_die = _search(r"SPENT\s+(\d+D\d+)\s+MAX", p1)
    if classes and hit_die:
        m_hd = re.search(r"D\d+", hit_die, re.IGNORECASE)
        if m_hd:
            classes[0]["hitDie"] = m_hd.group(0).lower()

    prof_bonus = _search_int(r"PROFICIENCY\s+BONUS\s+\+?(\d+)", p1, 2)
    initiative = _search_int(r"INITIATIVE\s+([+-]?\d+)", p1, 0)
    speed = _search_int(r"SPEED\s+(\d+)", p1, 30)
    passive_perc = _search_int(r"PASSIVE\s+PERCEPTION\s+(\d+)", p1, 10)

    # --- 3. Caractéristiques (tolérant aux espaces/retours avant SCORE) ---
    abilities: Dict[str, int] = {}
    ability_mods: Dict[str, int] = {}
    for ab_label, ab_code in ABILITY_MAP.items():
        # Match: "STRENGTH  -1  MODIFIER  8  SCORE" ou "8SCORE"
        m = re.search(
            rf"{ab_label}\s+([+-]?\d+)\s+MODIFIER\s+(\d+)\s*SCORE",
            p1,
            re.IGNORECASE,
        )
        if not m:
            # Fallback si SCORE et MODIFIER sont inversés ou sans mot
            m = re.search(
                rf"{ab_label}\s+([+-]?\d+)\s+(\d+)",
                p1,
                re.IGNORECASE,
            )
        if m:
            ability_mods[ab_code] = int(m.group(1))
            abilities[ab_code] = int(m.group(2))

    # --- 4. Sauvegardes & Compétences (uniquement si abilities est rempli) ---
    saves: List[str] = []
    skills: Dict[str, int] = {}
    if len(ability_mods) == 6:
        for ab_label, ab_code, ab_skills in ABILITY_BLOCKS:
            mod = ability_mods[ab_code]
            if not ab_skills:
                m = re.search(rf"{ab_label}.*?Saving Throw\s+([+-]?\d+)", p1, re.DOTALL | re.IGNORECASE)
                if m and int(m.group(1)) > mod:
                    saves.append(ab_code)
            else:
                last_skill = ab_skills[-1]
                m = re.search(
                    rf"{ab_label}.*?{last_skill}\s*([+-]\d+(?:\s*[+-]\d+)*)",
                    p1,
                    re.DOTALL | re.IGNORECASE,
                )
                if m:
                    vals = [int(v) for v in re.findall(r"[+-]\d+", m.group(1))]
                    if len(vals) >= 1 and vals[0] > mod:
                        saves.append(ab_code)
                    for idx, sk_name in enumerate(ab_skills):
                        if idx + 1 < len(vals):
                            sk_val = vals[idx + 1]
                            if sk_val >= mod + 2 * prof_bonus:
                                skills[SKILL_MAP[sk_name]] = 2  # Expertise
                            elif sk_val == mod + prof_bonus:
                                skills[SKILL_MAP[sk_name]] = 1  # Proficiency

    # --- 5. Maîtrises & Langues ---
    weapons_str = _search(r"WEAPONS\s+(?!&)([A-Za-z ,\-]+)", p1)
    if not weapons_str:
        weapons_str = _search(r"WEAPONS\s+([A-Za-z ,\-]+?)\s*(?:TOOLS|PROFICIENCIES|\n)", p3)
    tools_str = _search(r"TOOLS\s+([^\n]+?)\s*(?:INITIATIVE|CLASS FEATURES|\n)", p1)
    langs_str = _search(r"LANGUAGES\s+([^\n]+?)\s*(?:EQUIPMENT|\n)", p2)

    weapons = [w.strip().lower() for w in weapons_str.split(",") if w.strip()]
    tools = [t.strip() for t in tools_str.split(",") if t.strip()]
    languages = [l.strip() for l in langs_str.split(",") if l.strip()]

    # --- 6. Features & Feats ---
    class_features = [
        {"name": f, "source": classes[0]["name"] if classes else "", "category": "class"}
        for f in _parse_diamond_list("CLASS FEATURES", "SPECIES TRAITS", p1)
    ]
    species_traits = [
        {"name": t, "source": species, "category": "species"}
        for t in _parse_diamond_list("SPECIES TRAITS", "FEATS", p1)
        if t.lower() != "medium size"
    ]
    feats = [
        {"name": ft, "category": "origin"}
        for ft in _parse_diamond_list("FEATS", None, p1)
    ]

    # --- 7. Sorts (Page 2) ---
    spell_ability = _search(r"([A-Z]{3})\s*/\s*[A-Z]{3}\s*/", p2).lower()
    spell_dc_m = re.search(r"(\d+)\s*/\s*\d+\s*/\s*\d+\s*Spell\s+Save\s+DC", p2, re.IGNORECASE)
    spell_dc = int(spell_dc_m.group(1)) if spell_dc_m else None
    spell_atk_m = re.search(r"([+-]?\d+)\s*/\s*[+-]?\d+\s*/\s*[+-]?\d+\s*Spell\s+Attack", p2, re.IGNORECASE)
    spell_atk = int(spell_atk_m.group(1)) if spell_atk_m else None

    slots: Dict[str, int] = {}
    m_slot1 = re.search(r"Expended\s+1\s+(\d+)", p2, re.IGNORECASE)
    if m_slot1:
        slots["1"] = int(m_slot1.group(1))

    spells_list = []
    m_spells_sec = re.search(r"CANTRIPS\s*&\s*PREPARED\s*SPELLS(.*?)APPEARANCE", p2, re.DOTALL | re.IGNORECASE)
    if m_spells_sec:
        # Format tolérant : niveau (0-9), nom du sort, puis Action / Bonus Action / Reaction
        sp_block = m_spells_sec.group(1)
        for m_sp in re.finditer(
            r"(?:^|\s)([0-9])\s+([A-Za-z][A-Za-z '’\-]+?)\s+(?:Action|Bonus\s+Action|Reaction|\d+\s+(?:minute|hour))",
            sp_block,
            re.IGNORECASE,
        ):
            spells_list.append({
                "name": m_sp.group(2).strip(),
                "level": int(m_sp.group(1)),
                "prepared": True,
            })

    # --- 8. Équipement (Page 2) ---
    eq_str = _search(r"EQUIPMENT\s+(.*?)\s*MAGIC\s+ITEM\s+ATTUNEMENT", p2, flags=re.DOTALL | re.IGNORECASE)
    items = []
    if eq_str:
        eq_clean = re.sub(r"\s+", " ", eq_str).strip()
        for raw_item in eq_clean.split(","):
            name = raw_item.strip()
            if name:
                items.append({"type": "auto", "name": name, "quantity": 1})

    # --- 9. Monnaie (Page 2) ---
    coins_m = re.search(
        r"CP\s+SP\s+EP\s+GP\s+PP\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)",
        p2,
        re.IGNORECASE,
    )
    currency = {"cp": 0, "sp": 0, "ep": 0, "gp": 0, "pp": 0}
    if coins_m:
        currency = {
            "cp": int(coins_m.group(1)),
            "sp": int(coins_m.group(2)),
            "ep": int(coins_m.group(3)),
            "gp": int(coins_m.group(4)),
            "pp": int(coins_m.group(5)),
        }

    # --- 10. Défenses & Sens (Page 3) ---
    darkvision = _search_int(r"DARKVISION\s+(\d+)\s*ft", p3, 0)
    cond_imm = []
    if re.search(r"CONDITION\s+IMMUNITIES.*?Sleep", p3, re.DOTALL | re.IGNORECASE):
        cond_imm.append("sleep")

    # --- 11. Backstory (Page 2) ---
    bs_m = re.search(r"BACKSTORY\s*&\s*PERSONALITY\s+(.*?)\s*ALIGNMENT", p2, re.DOTALL | re.IGNORECASE)
    backstory = re.sub(r"\s+", " ", bs_m.group(1)).strip() if bs_m else ""

    return {
        "schemaVersion": "1.0",
        "source": "roll20-pdf-2024",
        "meta": {
            "name": char_name.title(),
            "background": background,
            "species": species,
            "alignment": alignment,
            "size": size,
            "xp": xp,
        },
        "classes": classes,
        "abilities": abilities,
        "vitals": {
            "hpMax": hp_max,
            "hpCurrent": hp_current,
            "hpTemp": 0,
            "ac": ac,
            "speed": speed,
            "initiativeBonus": initiative,
            "proficiencyBonus": prof_bonus,
            "passivePerception": passive_perc,
        },
        "defenses": {
            "resistances": [],
            "vulnerabilities": [],
            "immunities": [],
            "conditionImmunities": cond_imm,
        },
        "senses": {
            "darkvision": darkvision,
        },
        "proficiencies": {
            "saves": saves,
            "skills": skills,
            "languages": languages,
            "tools": tools,
            "weapons": weapons,
            "armor": [],
        },
        "items": items,
        "features": class_features + species_traits,
        "feats": feats,
        "spells": {
            "ability": spell_ability,
            "spellSaveDc": spell_dc,
            "spellAttackBonus": spell_atk,
            "slots": slots,
            "list": spells_list,
        },
        "currency": currency,
        "notes": {
            "backstory": backstory,
        },
    }


def main():
    parser = argparse.ArgumentParser(
        description="Extrait une fiche PDF Roll20 (D&D 5.5 / 2024) en JSON intermédiaire pour Foundry VTT."
    )
    parser.add_argument("pdf", help="Chemin vers le fichier PDF Roll20")
    parser.add_argument("-o", "--output", help="Chemin du fichier JSON de sortie (optionnel)")
    args = parser.parse_args()

    data = extract_roll20_pdf_to_json(args.pdf)
    output_path = Path(args.output) if args.output else Path(args.pdf).with_suffix(".json")
    output_path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Extraction terminée -> {output_path}")


if __name__ == "__main__":
    main()
