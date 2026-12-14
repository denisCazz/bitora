#!/usr/bin/env python3
"""Esporta i fogli Cli/For (dati readCells + proposte applicate) in un Excel per società.

Il file contiene: Clienti, Fornitori (celle gialle = dati inseriti da verificare),
Riepilogo (conteggi di cosa manca) e Da completare (una riga per anagrafica incompleta).

Uso: export_xlsx.py <dir_dati> <proposte.json|-> <yellow.json> <cartella_uscita> [nome_società]
"""
import json
import os
import re
import sys

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

GIALLO = PatternFill("solid", fgColor="FFFF00")
GRIGIO = PatternFill("solid", fgColor="D9D9D9")
WIDTH_PX = {"A": 96, "B": 112, "C": 496, "D": 152, "E": 496, "F": 88, "G": 304, "H": 88, "I": 352, "J": 160,
            "K": 160, "L": 200, "M": 128, "N": 216, "O": 420}
RAG, TIPO, IND, PROV, EMAIL, TEL, CELL, PIVA, LOC, STATO = 2, 5, 6, 7, 8, 9, 10, 12, 13, 14


def testo(v):
    if v is None:
        return None
    if isinstance(v, dict):
        v = v.get("value", v.get("number"))
    s = str(v)
    return s[1:] if s.startswith("'") else s


def carica_griglia(dati, fname, foglio, prop):
    rows = json.load(open(os.path.join(dati, f"{fname}.json")))["value"]["rows"]
    grid = {int(k): list(r) + [None] * (15 - len(r)) for k, r in rows.items()}
    for p in prop.get("proposte", []) + prop.get("correzioni", []) + prop.get("stati", []):
        if p["foglio"] == foglio:
            grid[int(p["cella"][1:])][ord(p["cella"][0]) - 65] = p["value"]
    return grid


def mancanze(r):
    """Elenco di cosa manca (o è da controllare) in una riga, dai dati e dallo stato bonifica."""
    stato = testo(r[STATO]) or ""
    pf = "persona fisica" in stato
    ge = r[TIPO] != "CO"
    m = []
    ind = testo(r[IND]) or ""
    if not ind or not re.search(r"[A-Za-z]", ind):
        m.append("indirizzo (via)")
    if not r[PROV]:
        m.append("provincia")
    if not r[LOC]:
        m.append("località ambigua" if "località ambigua" in stato else "località")
    if ge and not pf:
        if not r[PIVA]:
            m.append("P.IVA")
        elif "non confermata da VIES" in stato or "P.IVA da verificare" in stato:
            m.append("P.IVA da confermare")
        if not r[TEL] and not r[CELL]:
            m.append("telefono")
        if not r[EMAIL]:
            m.append("e-mail")
    if "non valido" in stato or "incompleto" in stato:
        m.append("telefono/cellulare da correggere")
    return m


def foglio_dati(wb, titolo, grid, gialle, primo):
    ws = wb.active if primo else wb.create_sheet()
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


def main(dati, proposte_path, yellow_path, out, nome="Franchina"):
    prop = json.load(open(proposte_path)) if proposte_path != "-" else {}
    yellow = json.load(open(yellow_path))
    os.makedirs(out, exist_ok=True)
    wb = Workbook()
    riepilogo, da_fare = [], []
    for i, (foglio, fname, titolo) in enumerate((("Cli", "cli", "Clienti"), ("For", "for", "Fornitori"))):
        grid = carica_griglia(dati, fname, foglio, prop)
        gialle = set(yellow.get(foglio, [])) | {p["cella"] for p in prop.get("proposte", []) if p["foglio"] == foglio}
        foglio_dati(wb, titolo, grid, gialle, i == 0)
        righe = [grid[n] for n in sorted(grid) if n > 1]
        cont = {}
        for n in sorted(grid):
            if n == 1:
                continue
            m = mancanze(grid[n])
            for x in m:
                cont[x] = cont.get(x, 0) + 1
            if m:
                r = grid[n]
                da_fare.append([titolo, n, testo(r[1]), testo(r[RAG]), testo(r[4]) if r[TIPO] == "CO" else "",
                                testo(r[TIPO]), ", ".join(m), testo(r[STATO])])
        pf = sum(1 for r in righe if "persona fisica" in (testo(r[STATO]) or ""))
        ok = sum(1 for r in righe if (testo(r[STATO]) or "").startswith("OK"))
        completi = sum(1 for r in righe if not mancanze(r))
        riepilogo.append((titolo, len(righe), completi, ok, pf, cont))

    ws = wb.create_sheet("Riepilogo")
    ws.append([f"Anagrafiche {nome} – riepilogo bonifica"])
    ws["A1"].font = Font(bold=True, size=13)
    ws.append([])
    voci = ["P.IVA", "P.IVA da confermare", "località", "località ambigua", "provincia", "indirizzo (via)",
            "telefono", "e-mail", "telefono/cellulare da correggere"]
    ws.append(["", *[t for t, *_ in riepilogo]])
    ws.append(["Righe totali", *[r[1] for r in riepilogo]])
    ws.append(["Righe complete (nessun dato mancante)", *[r[2] for r in riepilogo]])
    ws.append(["Righe con stato OK", *[r[3] for r in riepilogo]])
    ws.append(["Persone fisiche (P.IVA/contatti non ricercati)", *[r[4] for r in riepilogo]])
    ws.append([])
    ws.append(["Dati mancanti (numero di righe)", *[t for t, *_ in riepilogo]])
    for v in voci:
        ws.append([v, *[r[5].get(v, 0) for r in riepilogo]])
    ws.append([])
    ws.append(["Legenda: celle gialle = dati inseriti automaticamente o da web, da verificare."])
    ws.append(["P.IVA e telefono non vengono cercati per le persone fisiche (dati personali)."])
    ws.append(["Per P.IVA e contatti mancanti: chiederli direttamente al cliente/fornitore o leggerli da fattura."])
    for row in (3, 9):
        for c in ws[row]:
            c.font = Font(bold=True)
            c.fill = GRIGIO
    ws.column_dimensions["A"].width = 52
    ws.column_dimensions["B"].width = 14
    ws.column_dimensions["C"].width = 14

    ws = wb.create_sheet("Da completare")
    ws.append(["Foglio", "Riga", "Codice conto", "Ragione sociale", "Destinazione", "Tipo sede", "Cosa manca",
               "Stato bonifica"])
    for r in da_fare:
        ws.append(r)
    for c in ws[1]:
        c.font = Font(bold=True)
        c.fill = GRIGIO
    for col, w in zip("ABCDEFGH", (11, 7, 13, 55, 40, 9, 45, 90)):
        ws.column_dimensions[col].width = w
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:H{len(da_fare) + 1}"

    path = os.path.join(out, f"Anagrafiche_{nome.replace(' ', '_')}.xlsx")
    wb.save(path)
    print(path)
    for t, tot, compl, ok, pf, cont in riepilogo:
        print(f"{t}: {tot} righe, {compl} complete, OK {ok}, persone fisiche {pf}; mancano: "
              + ", ".join(f"{k} {v}" for k, v in sorted(cont.items(), key=lambda x: -x[1])))


if __name__ == "__main__":
    main(*sys.argv[1:6])
