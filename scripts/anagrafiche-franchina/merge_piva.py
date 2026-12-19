#!/usr/bin/env python3
"""Integra le P.IVA trovate con ricerca web (result_*.jsonl) nelle proposte.

Ogni P.IVA viene RIVERIFICATA su VIES qui (cifra di controllo, validità,
somiglianza della ragione sociale): i risultati esterni non sono fidati.
Scrive solo celle vuote e aggiunge le proposte a out/proposte.json.

Uso: merge_piva.py <cartella_result> [BONIFICA_DIR nell'ambiente]
"""
import glob
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bonifica as B  # noqa: E402

SOGLIA_NOME = 0.6


def somiglianza_stretta(a, b):
    """Come B.name_similarity ma la sovrapposizione è sul nome più lungo (evita 'MONGE' ~ 'MANGIMI MONGE DI ...')."""
    ka, kb = B.name_key(a), B.name_key(b)
    if not ka or not kb:
        return 0.0
    ta, tb = set(ka.split()), set(kb.split())
    return max(len(ta & tb) / max(len(ta), len(tb)), B.SequenceMatcher(None, ka, kb).ratio())


def carica_risultati(cartella):
    ris = {}
    for f in sorted(glob.glob(os.path.join(cartella, "result_*.jsonl"))):
        for line in open(f, encoding="utf-8"):
            line = line.strip()
            if line:
                try:
                    o = json.loads(line)
                    ris[o["id"]] = o
                except (json.JSONDecodeError, KeyError):
                    pass
    return ris


def main(cartella):
    B.load_comuni()
    rev_c, cli = B.carica("cli")
    rev_f, forn = B.carica("for")
    out_path = os.path.join(B.OUT, "proposte.json")
    prev = json.load(open(out_path))
    b = B.Bonifica({"Cli": cli, "For": forn}, None, None, log=lambda *_: None)
    for p in prev["proposte"]:  # parte dalle proposte già applicate
        col = ord(p["cella"][0]) - 65
        b.proposte[(p["foglio"], p["riga"], col)] = p
    stati_prev = {(s["foglio"], s["riga"]): s["value"] for s in prev["stati"]}
    vies = B.Vies()
    per_riga = {(r.foglio, r.num): r for r in b.righe}
    nuove, scartate = [], []
    oggi = time.strftime("%d/%m")
    for rid, o in carica_risultati(cartella).items():
        foglio, num = rid[:3], int(rid[3:])
        r = per_riga.get((foglio, num))
        piva = (o.get("piva") or "").replace("IT", "").strip()
        if not r or not piva:
            continue
        if not B.piva_valida(piva):
            scartate.append((rid, piva, "cifra di controllo errata"))
            continue
        v = vies.lookup(piva)
        if not v.get("isValid"):
            scartate.append((rid, piva, f"VIES: {v.get('error') or 'non valida'}"))
            continue
        sim = somiglianza_stretta(v.get("name") or "", r.val(B.RAGSOC))
        if sim < SOGLIA_NOME:
            scartate.append((rid, piva, f"VIES intestata a '{v.get('name')}' (somiglianza {sim:.2f})"))
            continue
        fonte = f"P.IVA da ricerca web ({o.get('fonte') or 'n/d'}), confermata VIES: {v.get('name')}"
        toccate = []
        # sede GE + destinazioni CO dello stesso conto
        for altra in b.righe:
            if altra.foglio == r.foglio and altra.val(B.CODICE) == r.val(B.CODICE):
                if b.proponi(altra, B.PIVA, piva, fonte, ("P.IVA non trovata", "P.IVA non ancora cercata")):
                    toccate.append(altra)
        parsed = B.Vies.parse_address(v.get("address"))
        if parsed:
            via, cap, citta, prov = parsed
            com = B.comune_ufficiale(citta, prov) or citta
            if not r.val(B.PROV):
                b.proponi(r, B.PROV, prov, f"provincia da VIES ({via}, {cap} {citta})", ("provincia mancante",))
            if (r.val(B.PROV) or prov) == prov and not b.get(r, B.LOC):
                b.proponi(r, B.LOC, com, f"località da sede legale VIES ({via}, {cap} {citta})",
                          ("località mancante", "località ambigua"))
        if o.get("telefono") and B.tel_ok(o["telefono"]):
            b.proponi(r, B.TEL if not o["telefono"].lstrip("+39 ").startswith("3") else B.CELL,
                      "'" + "".join(ch for ch in o["telefono"] if ch.isdigit() or ch == "+"),
                      f"telefono da web ({o.get('fonte') or 'n/d'})", ("telefono mancante",))
        if o.get("email") and B.email_ok(o["email"]):
            b.proponi(r, B.EMAIL, o["email"].strip().lower(), f"e-mail da web ({o.get('fonte') or 'n/d'})")
        nuove.append((rid, piva, v.get("name"), len(toccate)))

    proposte = sorted(b.proposte.values(), key=lambda p: (p["foglio"], p["riga"], p["cella"]))
    stati = []
    for r in b.righe:
        s = b.nuovo_stato(r)
        k = (r.foglio, r.num)
        if s and k in stati_prev and s != stati_prev[k]:
            # stato già riscritto nel giro precedente: riparti da quello
            base = stati_prev[k]
            agg = [a for a in dict.fromkeys(b.note.get(k, [])) if a not in base]
            testa = "KO: " if base.startswith("KO: ") else ""
            parti = base[len(testa):].split("; ")
            for motivo in b.risolti.get(k, set()):
                parti = [m for m in parti if not m.startswith(motivo)]
            base = testa + "; ".join(parti)
            s = base + "".join(f"; auto {oggi}: {a}" for a in agg) if agg else base
        if s and s != stati_prev.get(k) and s != (r.c[B.STATO] or ""):
            stati.append({"foglio": r.foglio, "riga": r.num, "cella": f"O{r.num}", "value": s})
    gia = {(p["foglio"], p["cella"]) for p in prev["proposte"]}
    delta = [p for p in proposte if (p["foglio"], p["cella"]) not in gia]
    tutti_stati = {(s["foglio"], s["riga"]): s for s in prev["stati"]}
    tutti_stati.update({(s["foglio"], s["riga"]): s for s in stati})
    json.dump({"revision": prev["revision"], "proposte": proposte, "correzioni": prev.get("correzioni", []),
               "stati": list(tutti_stati.values())},
              open(out_path, "w"), ensure_ascii=False, indent=1)
    json.dump({"proposte": delta, "stati": stati}, open(os.path.join(B.OUT, "delta_piva.json"), "w"),
              ensure_ascii=False, indent=1)
    print(f"P.IVA accettate: {len(nuove)}, scartate: {len(scartate)}, nuovi valori: {len(delta)}, stati: {len(stati)}")
    for x in scartate:
        print("  scartata", *x)


if __name__ == "__main__":
    main(sys.argv[1])
