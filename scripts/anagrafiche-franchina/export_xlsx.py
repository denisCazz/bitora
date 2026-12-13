#!/usr/bin/env python3
"""Esporta i fogli Cli/For (dati readCells + proposte applicate) in Excel, con celle gialle.

Uso: export_xlsx.py <dir_dati> <proposte.json> <yellow.json> <cartella_uscita>
"""
import json, os, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter

GIALLO = PatternFill("solid", fgColor="FFFF00")
WIDTH_PX = {"A": 96, "B": 112, "C": 496, "D": 152, "E": 496, "F": 88, "G": 304, "H": 88, "I": 352, "J": 160,
            "K": 160, "L": 200, "M": 128, "N": 216, "O": 420}


def testo(v):
    if v is None:
        return None
    if isinstance(v, dict):
        v = v.get("value", v.get("number"))
    s = str(v)
    return s[1:] if s.startswith("'") else s


def main(dati, proposte_path, yellow_path, out):
    prop = json.load(open(proposte_path))
    yellow = json.load(open(yellow_path))
    os.makedirs(out, exist_ok=True)
    files = []
    for foglio, fname, titolo in (("Cli", "cli", "Clienti"), ("For", "for", "Fornitori")):
        rows = json.load(open(os.path.join(dati, f"{fname}.json")))["value"]["rows"]
        grid = {int(k): list(r) + [None] * (15 - len(r)) for k, r in rows.items()}
        for p in prop["proposte"] + prop.get("correzioni", []) + prop["stati"]:
            if p["foglio"] == foglio:
                col = ord(p["cella"][0]) - 65
                grid[int(p["cella"][1:])][col] = p["value"]
        gialle = set(yellow.get(foglio, [])) | {p["cella"] for p in prop["proposte"] if p["foglio"] == foglio}
        wb = Workbook()
        ws = wb.active
        ws.title = titolo
        for n in sorted(grid):
            for c, v in enumerate(grid[n]):
                cell = ws.cell(row=n, column=c + 1, value=testo(v))
                cell.number_format = "@"
        for rng in gialle:
            for row in ws[rng] if ":" in rng else [[ws[rng]]]:
                for cell in row:
                    cell.fill = GIALLO
        for c in ws[1]:
            c.font = Font(bold=True)
        for col, px in WIDTH_PX.items():
            ws.column_dimensions[col].width = round(px / 7)
        for row in ws.iter_rows(min_row=2, min_col=15, max_col=15):
            row[0].alignment = Alignment(wrap_text=False)
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = f"A1:O{max(grid)}"
        path = os.path.join(out, f"CliFor_Franchina_{titolo}.xlsx")
        wb.save(path)
        files.append(path)
    print("\n".join(files))


if __name__ == "__main__":
    main(*sys.argv[1:5])
