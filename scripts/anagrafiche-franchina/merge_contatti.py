"""Unisce telefoni/e-mail trovati (per P.IVA) nelle proposte di una società.

Uso: merge_contatti.py <dir_dati> <proposte.json> <risultati.json> [risultati2.json ...] [--skip PIVA,PIVA]

Ogni file risultati è un oggetto {piva: {"tel": str|null, "email": str|null, "fonte": str}}.
Scrive solo celle vuote: J (telefono) se mancano sia telefono sia cellulare, I (e-mail) se vuota.
Aggiorna la colonna stato (O) togliendo "telefono mancante" e annotando la fonte.
"""
import json
import re
import sys

from export_xlsx import carica_griglia, testo


def carica_risultati(paths):
    ris = {}
    for p in paths:
        for piva, v in json.load(open(p)).items():
            vecchio = ris.setdefault(piva, {})
            for k in ("tel", "email", "indirizzo", "comune", "fonte"):
                if v.get(k) and not vecchio.get(k):
                    vecchio[k] = v[k]
    return ris


def tel_valido(t):
    t = re.sub(r"\D", "", t or "")
    return t if 6 <= len(t) <= 11 and t[0] in "0389" else None


STOP = {"VIA", "STRADA", "STR", "CORSO", "PIAZZA", "LOCALITA", "LOC", "FRAZIONE", "FRAZ", "REGIONE", "BORGATA",
        "CASCINA", "VIALE", "VICOLO", "DI", "DEL", "DELLA", "DEI", "SAN", "S"}


def _norm(c):
    return re.sub(r"[^A-Z]", "", (c or "").upper())


def _stessa_via(a, b):
    ta = {t for t in re.findall(r"[A-Z]{2,}", a.upper()) if t not in STOP}
    tb = {t for t in re.findall(r"[A-Z]{2,}", b.upper()) if t not in STOP}
    return bool(ta) and (ta <= tb or tb <= ta)


def unisci(dati, proposte_path, ris, skip=()):
    d = json.load(open(proposte_path))
    stati = {(s["foglio"], s["riga"]): s for s in d["stati"]}
    cont = {"tel": 0, "email": 0}
    for foglio, fname in (("Cli", "cli"), ("For", "for")):
        for n, r in carica_griglia(dati, fname, foglio, d).items():
            piva = (testo(r[12]) or "").lstrip("'")
            x = ris.get(piva) if piva else ris.get(testo(r[2]) or "")
            if n == 1 or not x or piva in skip:
                continue
            fatti = []
            tel = tel_valido(x.get("tel"))
            if tel and not r[9] and not r[10]:
                d["proposte"].append({"foglio": foglio, "riga": n, "cella": f"J{n}", "value": "'" + tel,
                                      "fonte": "telefono da web: " + (x.get("fonte") or ""), "ragione_sociale": testo(r[2])})
                cont["tel"] += 1
                fatti.append("telefono")
            if x.get("email") and "@" in x["email"] and not r[8]:
                d["proposte"].append({"foglio": foglio, "riga": n, "cella": f"I{n}", "value": x["email"].strip().lower(),
                                      "fonte": "e-mail da web: " + (x.get("fonte") or ""), "ragione_sociale": testo(r[2])})
                cont["email"] += 1
                fatti.append("e-mail")
            ind = (x.get("indirizzo") or "").strip().upper()
            g = testo(r[6]) or ""
            senza_via = not re.search(r"[A-Za-z]{3,}", g)
            senza_civico = not senza_via and not re.search(r"\d", g)
            comune_ok = not x.get("comune") or not r[13] or _norm(x["comune"]) == _norm(testo(r[13]))
            if ind and re.search(r"\d", ind) and comune_ok and (senza_via or (senza_civico and _stessa_via(g, ind))):
                d["proposte"].append({"foglio": foglio, "riga": n, "cella": f"G{n}", "value": ind,
                                      "fonte": "indirizzo da web: " + (x.get("fonte") or ""), "ragione_sociale": testo(r[2])})
                cont["indirizzo"] = cont.get("indirizzo", 0) + 1
                fatti.append("indirizzo")
            if not fatti:
                continue
            s = testo(r[14]) or ""
            if "telefono" in fatti:
                s = re.sub(r"(; )?telefono mancante", "", s)
            if "dati inseriti da verificare (celle gialle)" not in s:
                s += "; dati inseriti da verificare (celle gialle)"
            s += f"; auto: {'/'.join(fatti)} da web, fonte: {x.get('fonte') or ''}"
            stati[(foglio, n)] = {"foglio": foglio, "riga": n, "cella": f"O{n}", "value": s.lstrip("; ")}
    d["stati"] = list(stati.values())
    json.dump(d, open(proposte_path, "w"), ensure_ascii=False, indent=1)
    return cont


if __name__ == "__main__":
    args = sys.argv[1:]
    skip = set()
    if "--skip" in args:
        i = args.index("--skip")
        skip = set(args[i + 1].split(","))
        del args[i:i + 2]
    dati, prop, *res = args
    print(unisci(dati, prop, carica_risultati(res), skip))
