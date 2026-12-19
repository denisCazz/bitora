#!/usr/bin/env python3
"""Incrocia due anagrafiche: per ogni riga GE senza P.IVA cerca nell'altra anagrafica
la stessa società (nome molto simile, stessa provincia se nota) con P.IVA presente.

Scrive un result_cross.jsonl nel formato di merge_piva.py, che poi RIVERIFICA tutto su VIES.

Uso: cross_match.py <dir_dati_destinazione> <dir_dati_sorgente> <proposte_sorgente.json|-> <out.jsonl>
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from merge_piva import somiglianza_stretta  # noqa: E402

RAG, PROV, PIVA, LOC, TIPO, STATO = 2, 7, 12, 13, 5, 14
SOGLIA = 0.85


def carica(dir_dati, proposte=None):
    righe = {}
    for foglio, f in (("Cli", "cli"), ("For", "for")):
        rows = json.load(open(os.path.join(dir_dati, f + ".json")))["value"]["rows"]
        for k, r in rows.items():
            if k != "1":
                righe[(foglio, int(k))] = list(r) + [None] * (15 - len(r))
    if proposte:
        for p in proposte.get("proposte", []) + proposte.get("correzioni", []) + proposte.get("stati", []):
            righe[(p["foglio"], p["riga"])][ord(p["cella"][0]) - 65] = p["value"]
    return righe


def pulito(v):
    return str(v).lstrip("'").strip() if v else ""


def main(dest, src, prop_src, out):
    prop = json.load(open(prop_src)) if prop_src != "-" else None
    d, s = carica(dest), carica(src, prop)
    fonti = [(r, pulito(r[PIVA])) for r in s.values() if pulito(r[PIVA]).isdigit()]
    n = 0
    with open(out, "w", encoding="utf-8") as f:
        for (foglio, num), r in sorted(d.items()):
            if r[TIPO] != "GE" or pulito(r[PIVA]) or "persona fisica" in (r[STATO] or ""):
                continue
            best = None
            for rs, piva in fonti:
                if r[PROV] and rs[PROV] and r[PROV] != rs[PROV]:
                    continue
                sim = somiglianza_stretta(r[RAG] or "", rs[RAG] or "")
                if sim >= SOGLIA and (not best or sim > best[0]):
                    best = (sim, piva, rs)
            if best:
                n += 1
                f.write(json.dumps({"id": f"{foglio}{num}", "piva": best[1], "status": "da_altra_anagrafica",
                                    "fonte": f"altra anagrafica: {best[2][RAG]} ({best[2][PROV]})"},
                                   ensure_ascii=False) + "\n")
                print(f"{foglio}{num} {r[RAG]} -> {best[1]} ({best[2][RAG]}, sim {best[0]:.2f})")
    print("trovate:", n)


if __name__ == "__main__":
    main(*sys.argv[1:5])
