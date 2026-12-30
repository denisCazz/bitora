"""Prepara un Excel di inserimento anagrafiche da un "ElencoClienti" (CFSCOD, RAGIONESOCIALE,
PARTIVA, CODFISC, INDIR, INDIR2, LOCALITA, CAP, PROV), nel tracciato dei file CliFor V2.

Uso:
  elenco_clienti.py base <ElencoClienti.xlsx> <base.json> [anagrafiche: dir_dati proposte.json ...]
      normalizza le righe e prende e-mail/telefoni già noti (stessa P.IVA) dalle anagrafiche indicate
  elenco_clienti.py excel <base.json> <uscita.xlsx> [risultati.json ...]
      aggiunge i contatti trovati (chiave P.IVA o CF) e scrive l'Excel con il solo foglio Clienti
  elenco_clienti.py filtra <base.json> <base_filtrata.json> <esclusi.xlsx> [nome dir_dati proposte.json ...]
      toglie i clienti già presenti come Clienti nelle anagrafiche ERP (stessa P.IVA)
"""
import json
import re
import sys

import openpyxl
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

from telefoni import analizza

# stesso tracciato dei file Franchina inviati (da_inviare)
COLONNE = ["Tipo conto", "Codice conto", "Rag. sociale", "Cod. destinazione", "Nome destinatario", "Tipo sede",
           "Indirizzo", "Località", "Provincia", "E-mail", "Telefono", "Cellulare", "Note", "Partita IVA"]
LARGHEZZE = [6, 10, 42, 11, 42, 6, 34, 24, 6, 34, 14, 14, 20, 14]


def spazi(s):
    return re.sub(r"\s+", " ", str(s or "")).strip()


def indirizzo(i1, i2):
    s = spazi(i1).upper()
    s = re.sub(r"\bN\.?\s*(?=\d)", "", s)          # "VIA GRANGE N.44" -> "VIA GRANGE 44"
    s = re.sub(r",\s*(?=\d)", " ", s)               # "REG. PASCHERE, 31-B" -> "REG. PASCHERE 31-B"
    s = re.sub(r"\bS\.\s?N\.?$", "SNC", s)
    s = spazi(s)
    fr = spazi(i2).upper()
    return f"{s} - {fr}" if fr else s


def piva_ok(p):
    if not re.fullmatch(r"\d{11}", p or ""):
        return False
    t = 0
    for i, ch in enumerate(p[:10]):
        x = int(ch)
        if i % 2:
            x = x * 2 - 9 if x * 2 > 9 else x * 2
        t += x
    return (10 - t % 10) % 10 == int(p[10])


def base(xlsx, out, anagrafiche):
    from export_xlsx import carica_griglia, testo
    noti = {}
    for dati, prop in zip(anagrafiche[::2], anagrafiche[1::2]):
        d = json.load(open(prop))
        for foglio, fname in (("Cli", "cli"), ("For", "for")):
            for n, r in carica_griglia(dati, fname, foglio, d).items():
                piva = (testo(r[12]) or "").lstrip("'")
                if n == 1 or not piva:
                    continue
                e = noti.setdefault(piva, {})
                for k, i in (("email", 8), ("tel", 9), ("cell", 10)):
                    v = (testo(r[i]) or "").lstrip("'")
                    if v and not e.get(k):
                        e[k] = v
    righe = []
    ws = openpyxl.load_workbook(xlsx).active
    for cod, rs, pi, cf, i1, i2, loc, cap, prov in ws.iter_rows(min_row=2, values_only=True):
        if not rs:
            continue
        pi = spazi(pi)
        if re.fullmatch(r"\d{1,10}", pi):
            pi = pi.zfill(11)
        r = {"cod": cod, "rs": spazi(rs).upper(), "piva": pi, "cf": spazi(cf).upper(),
             "ind": indirizzo(i1, i2), "loc": spazi(loc).upper(), "cap": str(cap or "").zfill(5) if cap else "",
             "prov": spazi(prov).upper(), "fonte": {}}
        for k, v in noti.get(pi, {}).items():
            r[k] = v
            r["fonte"][k] = "anagrafiche Franchina"
        righe.append(r)
    json.dump(righe, open(out, "w"), ensure_ascii=False, indent=1)
    return len(righe), sum(1 for r in righe if r.get("email")), sum(1 for r in righe if r.get("tel") or r.get("cell"))


def excel(base_json, out, risultati):
    righe = json.load(open(base_json))
    ris = {}
    for p in risultati:
        for k, v in json.load(open(p)).items():
            e = ris.setdefault(k, {})
            for c in ("tel", "email", "fonte"):
                if v.get(c) and not e.get(c):
                    e[c] = v[c]
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Clienti"
    ws.append(COLONNE)
    for c in ws[1]:
        c.font = Font(bold=True)
        c.fill = PatternFill("solid", fgColor="DDE6F0")
    for r in righe:
        x = ris.get(r["piva"] or r["cf"], {})
        email = r.get("email") or (x.get("email") or "").strip().lower() or None
        tel, cell = r.get("tel"), r.get("cell")
        if not tel and not cell and x.get("tel"):
            esito, val = analizza(x["tel"])
            if esito in ("ok", "corretto"):
                if val[0].startswith("3"):
                    cell = val[0]
                else:
                    tel = val[0]
        # CF vuoto: per le società coincide con la P.IVA, per le ditte individuali no → lo si lascia vuoto
        societa = re.search(r"\b(S\.?R\.?L|S\.?P\.?A|S\.?N\.?C|S\.?A\.?S|S\.?S|SOC|COOP|CONSORZIO)\b", r["rs"])
        cf = r["cf"] or (r["piva"] if societa and piva_ok(r["piva"]) else "")
        ws.append(["C", "", r["rs"], "0000000010", r["rs"], "GE", r["ind"], r["loc"], r["prov"],
                   email, tel, cell, f"cod. orig. {r['cod']}", r["piva"] or cf])
    for row in ws.iter_rows(min_row=2):
        for i in (3, 10, 11, 13):
            row[i].number_format = "@"
    for i, w in enumerate(LARGHEZZE, 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    wb.save(out)
    piene = lambda col: sum(1 for c in ws[col][1:] if c.value)
    return {"righe": ws.max_row - 1, "email": piene("J"), "telefono o cellulare":
            sum(1 for a, b in zip(ws["K"][1:], ws["L"][1:]) if a.value or b.value)}


def filtra_esistenti(base_json, out_json, out_esclusi_xlsx, anagrafiche):
    """Toglie dalla base i clienti già presenti come Clienti nelle anagrafiche ERP (stessa P.IVA).
    Chi è presente solo come fornitore resta, ma viene segnalato."""
    from export_xlsx import carica_griglia, testo
    dove = {}
    for nome, dati, prop in zip(anagrafiche[::3], anagrafiche[1::3], anagrafiche[2::3]):
        d = json.load(open(prop))
        for foglio, fname in (("Cli", "cli"), ("For", "for")):
            for n, r in carica_griglia(dati, fname, foglio, d).items():
                piva = (testo(r[12]) or "").lstrip("'")
                if n > 1 and piva:
                    dove.setdefault(piva, set()).add((nome, foglio, testo(r[1])))
    righe = json.load(open(base_json))
    tenute, esclusi, solo_for = [], [], []
    for r in righe:
        trov = dove.get(r["piva"], set())
        if any(f == "Cli" for _, f, _ in trov):
            esclusi.append((r, trov))
        else:
            if trov:
                solo_for.append((r, trov))
            tenute.append(r)
    json.dump(tenute, open(out_json, "w"), ensure_ascii=False, indent=1)
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Già in ERP"
    ws.append(["Partita IVA", "Rag. sociale (ElencoClienti)", "Cod. orig.", "Presente in ERP come", "Esito"])
    for r, trov in esclusi + solo_for:
        dettaglio = "; ".join(f"{n} {'cliente' if f == 'Cli' else 'fornitore'} {c}" for n, f, c in sorted(trov))
        esito = "tolto dal file di inserimento" if any(f == "Cli" for _, f, _ in trov) else "lasciato: in ERP solo come fornitore"
        ws.append([r["piva"], r["rs"], r["cod"], dettaglio, esito])
    for c in ws[1]:
        c.font = Font(bold=True)
    for i, w in enumerate([13, 45, 10, 60, 38], 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    wb.save(out_esclusi_xlsx)
    return {"in": len(righe), "tenute": len(tenute), "tolte": len(esclusi), "solo fornitori": len(solo_for)}


if __name__ == "__main__":
    cmd, *a = sys.argv[1:]
    if cmd == "base":
        print(base(a[0], a[1], a[2:]))
    elif cmd == "filtra":
        print(filtra_esistenti(a[0], a[1], a[2], a[3:]))
    else:
        print(excel(a[0], a[1], a[2:]))
