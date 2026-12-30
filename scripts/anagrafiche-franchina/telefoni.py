"""Validazione e correzione dei numeri di telefono italiani.

Regole (piano di numerazione italiano):
- fisso:   0 + 5..10 cifre (6..11 cifre in tutto), es. 0119721234, 01437741
- mobile:  3 + 8..9 cifre (9..10 cifre in tutto), es. 3331234567
- verde/servizi: 80x / 84x / 89x + 6..7 cifre, es. 800030030

`normalizza` toglie spazi, punti, trattini, prefisso +39/0039 e testo attaccato.
`dividi` prova a separare due numeri scritti uniti (es. fisso+mobile).
"""
import re

FISSO = re.compile(r"^0\d{5,10}$")
MOBILE = re.compile(r"^3\d{8,9}$")
SERVIZI = re.compile(r"^8[049]\d{6,7}$")


INTERNAZIONALE = re.compile(r"^\+(?!39)\d{8,14}$")


def normalizza(v):
    if v is None:
        return ""
    s = str(v).strip().lstrip("'")
    if INTERNAZIONALE.match(re.sub(r"[\s./\-()]", "", s)):
        return re.sub(r"[\s./\-()]", "", s)  # numero estero: resta con +prefisso
    s = re.sub(r"^(\+|00)39", "", re.sub(r"[\s./\-()]", "", s))
    return re.sub(r"\D", "", s)


def tipo(n):
    if INTERNAZIONALE.match(n):
        return "estero"
    if FISSO.match(n):
        return "fisso"
    if MOBILE.match(n):
        return "mobile"
    if SERVIZI.match(n):
        return "servizi"
    return None


def dividi(n):
    """Separa due numeri uniti: restituisce la coppia più plausibile o None."""
    migliori = []
    for i in range(6, len(n) - 5):
        a, b = n[:i], n[i:]
        ta, tb = tipo(a), tipo(b)
        if ta and tb:
            # preferisci fisso di 10 cifre / mobile di 10 cifre
            punti = (len(a) == 10) + (len(b) == 10)
            migliori.append((punti, a, b))
    if not migliori:
        # un solo numero valido in testa (fisso di 10 cifre) + resto incompleto
        if len(n) > 11 and FISSO.match(n[:10]):
            return n[:10], n[10:]
        return None
    migliori.sort(reverse=True)
    return migliori[0][1], migliori[0][2]


def analizza(v):
    """-> (stato, valori) con stato in ok | corretto | diviso | invalido | vuoto."""
    if v in (None, ""):
        return "vuoto", []
    n = normalizza(v)
    if tipo(n):
        return ("ok" if n == str(v).lstrip("'") else "corretto"), [n]
    d = dividi(n)
    if d:
        return "diviso", list(d)
    return "invalido", [n]


def correggi(dati, proposte_path):
    """Applica la validazione a J/K di una società: aggiorna proposte/correzioni/stati."""
    import json
    from export_xlsx import carica_griglia, testo

    d = json.load(open(proposte_path))
    stati = {(s["foglio"], s["riga"]): s for s in d["stati"]}
    cont = {}
    for foglio, fname in (("Cli", "cli"), ("For", "for")):
        for n, r in carica_griglia(dati, fname, foglio, d).items():
            if n == 1:
                continue
            note = []
            for col, i in (("J", 9), ("K", 10)):
                esito, val = analizza(r[i])
                if esito in ("ok", "vuoto"):
                    continue
                cont[esito] = cont.get(esito, 0) + 1
                orig = str(r[i]).lstrip("'")
                if esito == "corretto":
                    d["correzioni"].append({"foglio": foglio, "riga": n, "cella": f"{col}{n}", "value": "'" + val[0]})
                elif esito == "diviso":
                    primo, resto = val
                    d["proposte"].append({"foglio": foglio, "riga": n, "cella": f"{col}{n}", "value": "'" + primo,
                                          "fonte": f"telefono ricavato da numero unito {orig}", "ragione_sociale": testo(r[2])})
                    altro = "K" if col == "J" else "J"
                    if tipo(resto) and not r[10 if col == "J" else 9]:
                        d["proposte"].append({"foglio": foglio, "riga": n, "cella": f"{altro}{n}", "value": "'" + resto,
                                              "fonte": f"secondo numero da {orig}", "ragione_sociale": testo(r[2])})
                        note.append(f"auto: numero {orig} diviso in {primo} e {resto}")
                    else:
                        note.append(f"auto: da {orig} tenuto {primo}; resto {resto} parziale, da chiedere")
                else:  # invalido: frammento non recuperabile → tolto e annotato
                    d["correzioni"].append({"foglio": foglio, "riga": n, "cella": f"{col}{n}", "value": ""})
                    note.append(f"auto: {'cellulare' if col == 'K' else 'telefono'} {orig} parziale rimosso, da chiedere al cliente")
            if note:
                s = testo(r[14]) or ""
                parti = [p for p in s.split("; ") if p and "non valido" not in p and "incompleto (" not in p]
                stati[(foglio, n)] = {"foglio": foglio, "riga": n, "cella": f"O{n}", "value": "; ".join(parti + note)}
    d["stati"] = list(stati.values())
    json.dump(d, open(proposte_path, "w"), ensure_ascii=False, indent=1)
    return cont


if __name__ == "__main__":
    import sys
    print(correggi(*sys.argv[1:3]))
