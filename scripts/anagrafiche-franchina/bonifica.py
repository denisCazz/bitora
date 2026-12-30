#!/usr/bin/env python3
"""Completamento anagrafiche CliFor Gruppo Franchina.

Legge i fogli esportati (data/cli.json, data/for.json: risposte readCells del
foglio Claude Sheets) e propone i valori mancanti SOLO nelle celle vuote,
con la fonte di ogni dato. Non sovrascrive mai un valore esistente.

Regole, in ordine:
  R1  P.IVA: controllo cifra di controllo (algoritmo ufficiale).
  R2  P.IVA ricavata dalla PEC del tipo <11 cifre>@impresa.italia.it.
  R3  Stessa azienda (ragione sociale normalizzata) presente in un altro
      conto/foglio: copia P.IVA, e-mail, telefono, località mancanti.
  R4  P.IVA propagata dalla sede GE alle destinazioni CO dello stesso conto.
  R5  VIES (Commissione UE): per ogni P.IVA verifica validità e confronta la
      ragione sociale; per la sede GE riempie località/provincia dalla sede VIES
      se l'indirizzo coincide.
  R6  Località da un'altra riga con stesso indirizzo e provincia.
  R7  Località dal nome destinatario che contiene un comune della provincia.
  R8  Località da OpenStreetMap (Nominatim) solo se via+provincia portano a un
      solo comune.
  R9  Controllo formato telefono/cellulare/e-mail (solo segnalazione).

Uscita: out/proposte.json (cella, valore, fonte), out/stato.json (nuovo testo
della colonna "Stato bonifica" per le righe toccate), out/report.md.
"""
import json
import os
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from difflib import SequenceMatcher

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get("BONIFICA_DIR", HERE)
DATA = os.path.join(BASE, "data")
OUT = os.path.join(BASE, "out")
CACHE = os.path.join(BASE, "cache")
UA = "bitora-anagrafiche/1.0 (script bonifica)"

# Colonne del foglio
TIPO, CODICE, RAGSOC, CODDEST, NOMEDEST, SEDE, INDIRIZZO, PROV, EMAIL, TEL, CELL, NOTE, PIVA, LOC, STATO = range(15)
COL = "ABCDEFGHIJKLMNO"

PROV_NOMI = {}  # sigla -> nome provincia (da comuni.json)
COMUNI = {}  # sigla -> {NOME_NORMALIZZATO: "NOME UFFICIALE"}


# ---------------------------------------------------------------- utilità
def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().upper()
    s = s.replace("'", " ").replace("’", " ")
    s = re.sub(r"[^A-Z0-9 ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


LEGAL = {"SRL", "S", "R", "L", "SPA", "P", "A", "SNC", "N", "C", "SAS", "SS", "E", "DI", "DEI", "DEL", "DELLA",
         "SOCIETA", "SOC", "AGRICOLA", "AGR", "SEMPLICE", "COOPERATIVA", "COOP", "IN", "NOME", "COLLETTIVO",
         "ACCOMANDITA", "RESPONSABILITA", "LIMITATA", "AZIENDA", "AZ", "FRATELLI", "F", "LLI", "IMPRESA",
         "INDIVIDUALE", "UNIPERSONALE", "SU", "SRLS", "SOCIALE", "SEM", "SO", "NO", "GIUSEP", "ALT", "POTRA"}


def name_key(s):
    return " ".join(t for t in norm(s).split() if t not in LEGAL)


def name_similarity(a, b):
    ka, kb = name_key(a), name_key(b)
    if not ka or not kb:
        return 0.0
    ta, tb = set(ka.split()), set(kb.split())
    jacc = len(ta & tb) / max(1, min(len(ta), len(tb)))
    return max(jacc, SequenceMatcher(None, ka, kb).ratio())


def clean_text(v):
    """Valore di cella -> stringa senza apostrofo di testo forzato."""
    if v is None:
        return None
    if isinstance(v, dict):
        v = v.get("value", v.get("number", ""))
    s = str(v).strip()
    return s[1:] if s.startswith("'") else s


def piva_valida(p):
    """Cifra di controllo della partita IVA italiana."""
    if not p or not re.fullmatch(r"\d{11}", p):
        return False
    tot = 0
    for i, ch in enumerate(p[:10]):
        n = int(ch)
        if i % 2 == 1:
            n *= 2
            if n > 9:
                n -= 9
        tot += n
    return (10 - tot % 10) % 10 == int(p[10])


def piva_da_pec(email):
    m = re.fullmatch(r"(\d{11})@impresa\.italia\.it", (email or "").strip().lower())
    return m.group(1) if m and piva_valida(m.group(1)) else None


def norm_street(s):
    s = norm(s)
    s = re.sub(r"\b(SNC|S N C)\b", "", s)
    rep = {"V ": "VIA ", "C SO ": "CORSO ", "P ZZA ": "PIAZZA ", "STR ": "STRADA ", "FRAZ ": "FRAZIONE ",
           "LOC ": "LOCALITA ", "REG ": "REGIONE ", "S ": "SAN "}
    for k, v in rep.items():
        if s.startswith(k):
            s = v + s[len(k):]
    s = re.sub(r"\b0+(\d)", r"\1", s)  # 0001 -> 1
    return re.sub(r"\s+", " ", s).strip()


def street_name_only(s):
    """'VIA DELLA FERROVIA 14' -> 'VIA DELLA FERROVIA'"""
    return re.sub(r"\s+\d+[A-Z]?(\s*/\s*\w+)?(\s.*)?$", "", norm_street(s)).strip()


def tel_ok(t):
    d = re.sub(r"[^\d+]", "", t or "")
    if d.startswith("+39"):
        d = d[3:]
    elif d.startswith("39") and len(d) >= 11:
        d = d[2:]
    if re.fullmatch(r"80\d{4,7}", d):
        return True
    if d.startswith("+"):
        return 8 <= len(d) <= 16
    return bool(re.fullmatch(r"0\d{5,10}|3\d{8,9}", d))


def email_ok(e):
    return bool(re.fullmatch(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", (e or "").strip().lower()))


# ------------------------------------------------------------ dati base
def load_comuni():
    os.makedirs(DATA, exist_ok=True)
    path = os.path.join(DATA, "comuni.json")
    if not os.path.exists(path):
        url = "https://raw.githubusercontent.com/matteocontrini/comuni-json/master/comuni.json"
        urllib.request.urlretrieve(url, path)
    for c in json.load(open(path, encoding="utf-8")):
        sig = c["sigla"]
        PROV_NOMI[sig] = c["provincia"]["nome"]
        COMUNI.setdefault(sig, {})[norm(c["nome"])] = c["nome"].upper()


def comune_ufficiale(nome, sigla):
    """Nome ufficiale del comune se 'nome' è un comune della provincia, altrimenti None."""
    n = norm(nome)
    if sigla:
        return COMUNI.get(sigla, {}).get(n)
    for d in COMUNI.values():
        if n in d:
            return d[n]
    return None


def comune_in_testo(testo, sigla):
    """Cerca nel testo (es. 'CARGILL CHERASCO') un comune della provincia; il più lungo vince."""
    t = " " + norm(testo) + " "
    trovati = [uff for n, uff in COMUNI.get(sigla, {}).items() if len(n) >= 4 and f" {n} " in t]
    if not trovati:
        # es. 'ROQUETTE VIGNOLE' -> VIGNOLE BORBERA: prima parola del comune, solo se unica in provincia
        parole = set(t.split())
        cand = [uff for n, uff in COMUNI.get(sigla, {}).items()
                if " " in n and len(n.split()[0]) >= 5 and n.split()[0] in parole]
        primi = {norm(c).split()[0] for c in cand}
        stessi = [n for n in COMUNI.get(sigla, {}) if n.split()[0] in primi]
        return cand[0] if len(cand) == 1 and len(stessi) == 1 else None
    trovati.sort(key=len, reverse=True)
    if len(trovati) > 1 and len(trovati[0]) == len(trovati[1]):
        return None
    return trovati[0]


ODONIMI_COMUNI = {
    "ROMA", "TORINO", "MILANO", "GENOVA", "MAZZINI", "GIUSEPPE MAZZINI", "GARIBALDI", "GIUSEPPE GARIBALDI", "CAVOUR",
    "MATTEOTTI", "GIACOMO MATTEOTTI", "GRAMSCI", "MARCONI", "GUGLIELMO MARCONI", "DANTE", "DANTE ALIGHIERI",
    "VITTORIO EMANUELE", "VITTORIO EMANUELE II", "UMBERTO I", "XX SETTEMBRE", "IV NOVEMBRE", "XXV APRILE",
    "REPUBBLICA", "DELLA REPUBBLICA", "LIBERTA", "DELLA LIBERTA", "CHIESA", "DELLA CHIESA", "STAZIONE", "DELLA STAZIONE",
    "MARTIRI", "MARTIRI DELLA LIBERTA", "PIAVE", "TRENTO", "TRIESTE", "VERDI", "GIUSEPPE VERDI", "CESARE BATTISTI",
    "BATTISTI", "GALILEO FERRARIS", "GALILEI", "PIEMONTE", "ITALIA", "EUROPA", "INDIPENDENZA", "NAZIONALE",
    "PROVINCIALE", "CIRCONVALLAZIONE", "MUNICIPIO", "CASTELLO", "DEL CASTELLO", "MOLINO", "DEL MOLINO", "PORTO", "DEL PORTO",
    "SAN GIORGIO", "SAN MARTINO", "SAN LORENZO", "SAN GIOVANNI", "SAN ROCCO", "SAN MICHELE", "SAN PIETRO",
    "SANTA MARIA", "SAN MARIA", "SAN GIUSEPPE", "SAN FRANCESCO", "DON BOSCO", "DON ORIONE", "PAPA GIOVANNI XXIII",
    "ALDO MORO", "DE GASPERI", "ALCIDE DE GASPERI", "ARTIGIANATO", "DELL ARTIGIANATO", "INDUSTRIA", "DELL INDUSTRIA",
    "MARTIRI PARTIGIANI", "PARTIGIANI", "RISORGIMENTO", "VENETO", "VALLE", "BORGO", "NUOVA", "VECCHIA", "STRETTO",
    "GENERALE PEROTTI", "SPERANZA", "LA LOGGIA", "VILLANOVA", "MONDOVI", "SAVIGLIANO", "SALUZZO", "CUNEO", "ASTI",
    "ALESSANDRIA", "NOVARA", "VERCELLI", "CHIERI", "POIRINO", "CARMAGNOLA", "RACCONIGI", "PINEROLO", "BRA", "ALBA",
}


def via_generica(indirizzo):
    """True se il nome della via è diffuso in molti comuni (es. VIA ROMA, VIA SALUZZO): OSM non basta."""
    via = street_name_only(indirizzo)
    nome = re.sub(r"^(VIA|VIALE|CORSO|PIAZZA|PIAZZALE|STRADA|VICOLO|LARGO|FRAZIONE|LOCALITA|REGIONE|BORGATA)\s+", "", via)
    nome = re.sub(r"^(DEL|DELLA|DELLE|DEI|DEGLI|DELL|DI)\s+", "", nome) if nome not in ODONIMI_COMUNI else nome
    if not nome or len(nome) < 4 or nome in ODONIMI_COMUNI:
        return True
    # via intitolata a un comune (VIA SAVIGLIANO, CORSO ALESSANDRIA...): esiste in molti paesi vicini
    return any(nome in d for d in COMUNI.values())


# ----------------------------------------------------------- servizi web
class Cache:
    def __init__(self, name):
        os.makedirs(CACHE, exist_ok=True)
        self.path = os.path.join(CACHE, name + ".json")
        self.d = json.load(open(self.path)) if os.path.exists(self.path) else {}

    def get(self, k):
        return self.d.get(k)

    def set(self, k, v):
        self.d[k] = v
        json.dump(self.d, open(self.path, "w"), ensure_ascii=False, indent=1)


def http_json(url, retries=3, pause=2.0):
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # rete, 429, 5xx
            last = e
            time.sleep(pause * (i + 1))
    raise RuntimeError(f"{url}: {last}")


class Vies:
    URL = "https://ec.europa.eu/taxation_customs/vies/rest-api/ms/IT/vat/{}"

    def __init__(self, fetch=http_json):
        self.cache = Cache("vies")
        self.fetch = fetch

    def lookup(self, piva):
        hit = self.cache.get(piva)
        if hit is not None:
            return hit
        r = self.fetch(self.URL.format(piva))
        if r.get("userError") not in ("VALID", "INVALID"):
            # servizio nazionale non disponibile: non salvare in cache
            return {"isValid": None, "error": r.get("userError")}
        res = {"isValid": r.get("isValid"), "name": r.get("name"), "address": r.get("address")}
        self.cache.set(piva, res)
        time.sleep(0.5)
        return res

    @staticmethod
    def parse_address(addr):
        """'VIA X 31 \\n12030 MONASTEROLO DI SAVIGLIANO CN\\n' -> (via, cap, città, prov)"""
        lines = [l.strip() for l in (addr or "").split("\n") if l.strip()]
        if len(lines) < 2:
            return None
        m = re.match(r"(\d{5})\s+(.+?)\s+([A-Z]{2})$", lines[-1])
        if not m:
            return None
        return lines[0], m.group(1), m.group(2), m.group(3)


class Nominatim:
    URL = "https://nominatim.openstreetmap.org/search?"

    def __init__(self, fetch=http_json):
        self.cache = Cache("nominatim")
        self.fetch = fetch
        self.last = 0.0

    def comuni(self, indirizzo, sigla):
        """Comuni (nomi ufficiali) in cui OSM trova quella via nella provincia."""
        key = f"{norm_street(indirizzo)}|{sigla}"
        hit = self.cache.get(key)
        if hit is None:
            q = {"street": norm_street(indirizzo), "county": PROV_NOMI.get(sigla, sigla), "country": "Italia",
                 "format": "json", "addressdetails": 1, "limit": 40}
            wait = 1.1 - (time.time() - self.last)  # policy: max 1 richiesta/s
            if wait > 0:
                time.sleep(wait)
            self.last = time.time()
            hit = self.fetch(self.URL + urllib.parse.urlencode(q))
            self.cache.set(key, hit)
        via = street_name_only(indirizzo)
        if len(hit) >= 40:
            return ["(troppi risultati)", "(troppi risultati 2)"]
        out = set()
        for r in hit:
            a = r.get("address", {})
            iso = a.get("ISO3166-2-lvl6", "")
            if sigla and iso and iso != f"IT-{sigla}":
                continue
            road = norm_street(a.get("road", ""))
            if via and road and SequenceMatcher(None, road, via).ratio() < 0.8:
                continue
            for k in ("city", "town", "village", "municipality"):
                if a.get(k):
                    c = comune_ufficiale(a[k], sigla)
                    if c:
                        out.add(c)
                    break
        return sorted(out)


# ------------------------------------------------------------- motore
class Riga:
    def __init__(self, foglio, num, cells):
        self.foglio, self.num = foglio, num
        self.c = list(cells) + [None] * (15 - len(cells))

    def val(self, col):
        return clean_text(self.c[col])

    @property
    def ge(self):
        return self.c[SEDE] == "GE"

    @property
    def persona_fisica(self):
        return "persona fisica" in (self.c[STATO] or "")


class Bonifica:
    def __init__(self, fogli, vies=None, osm=None, log=print):
        self.righe = []
        for nome, rows in fogli.items():
            for k, cells in rows.items():
                if k != "1":
                    self.righe.append(Riga(nome, int(k), cells))
        self.vies, self.osm, self.log = vies, osm, log
        self.proposte = {}  # (foglio, riga, col) -> {value, fonte}
        self.note = {}  # (foglio, riga) -> [testi]
        self.risolti = {}  # (foglio, riga) -> set(motivi risolti)
        self.problemi = []

    # valore attuale tenendo conto delle proposte
    def get(self, r, col):
        p = self.proposte.get((r.foglio, r.num, col))
        return p["value"] if p else r.val(col)

    def proponi(self, r, col, value, fonte, risolve=()):
        if r.val(col) not in (None, ""):
            return False
        k = (r.foglio, r.num, col)
        if k in self.proposte:
            return False
        if col == PIVA:
            value = "'" + value
        self.proposte[k] = {"foglio": r.foglio, "riga": r.num, "cella": f"{COL[col]}{r.num}", "value": value,
                            "fonte": fonte, "ragione_sociale": r.val(RAGSOC)}
        self.note.setdefault((r.foglio, r.num), []).append(f"{fonte}")
        self.risolti.setdefault((r.foglio, r.num), set()).update(risolve)
        return True

    def piva(self, r):
        p = self.get(r, PIVA)
        return p[1:] if p and p.startswith("'") else p

    # R1 + R2
    def r_piva_formale(self):
        for r in self.righe:
            p = self.piva(r)
            if p and re.fullmatch(r"\d+", p) and not piva_valida(p):
                self.problemi.append((r, f"P.IVA {p} con cifra di controllo errata"))
            if not p:
                pec = piva_da_pec(r.val(EMAIL))
                if pec and self.vies:
                    try:
                        v = self.vies.lookup(pec)
                    except Exception:
                        v = {"isValid": None}
                    if not v.get("isValid") or name_similarity(v.get("name") or "", r.val(RAGSOC)) < 0.5:
                        self.problemi.append((r, f"PEC {r.val(EMAIL)}: P.IVA {pec} non valida in VIES o intestata ad altri ({v.get('name')}) – non inserita"))
                        pec = None
                if pec:
                    self.proponi(r, PIVA, pec, "P.IVA ricavata dalla PEC @impresa.italia.it",
                                 ("P.IVA non trovata", "P.IVA non ancora cercata"))

    # R3
    def r_stessa_azienda(self):
        per_nome = {}
        for r in self.righe:
            if r.ge or r.val(NOMEDEST) == r.val(RAGSOC):
                per_nome.setdefault(name_key(r.val(RAGSOC)), []).append(r)
        for key, gruppo in per_nome.items():
            if len(key) < 5 or len(gruppo) < 2:
                continue
            for r in gruppo:
                for altra in gruppo:
                    if altra is r or not altra.ge:
                        continue
                    dove = f"{altra.foglio} riga {altra.num} ({altra.val(CODICE)})"
                    same_addr = norm_street(altra.val(INDIRIZZO)) == norm_street(r.val(INDIRIZZO))
                    for col, motivo in ((PIVA, ("P.IVA non trovata", "P.IVA non ancora cercata")),
                                        (EMAIL, ()), (TEL, ("telefono mancante",)), (CELL, ())):
                        v = self.get(altra, col)
                        if v:
                            v = v[1:] if col == PIVA and v.startswith("'") else v
                            self.proponi(r, col, v, f"{'P.IVA' if col == PIVA else 'dato'} dalla stessa azienda in {dove}", motivo)
                    if same_addr and altra.val(LOC):
                        self.proponi(r, LOC, altra.val(LOC), f"località dalla stessa azienda in {dove}",
                                     ("località mancante",))

    # R4
    def r_piva_conto(self):
        conti = {}
        for r in self.righe:
            conti.setdefault((r.foglio, r.val(CODICE)), []).append(r)
        for rows in conti.values():
            ge = [r for r in rows if r.ge and self.piva(r)]
            if not ge:
                continue
            p = self.piva(ge[0])
            for r in rows:
                if not r.ge:
                    self.proponi(r, PIVA, p, f"P.IVA del conto {r.val(CODICE)} (sede GE)")

    # R5
    def r_vies(self):
        if not self.vies:
            return
        for r in self.righe:
            p = self.piva(r)
            if not p or not piva_valida(p) or not r.ge:
                continue
            try:
                v = self.vies.lookup(p)
            except Exception as e:
                self.problemi.append((r, f"VIES non raggiungibile: {e}"))
                continue
            if v.get("isValid") is None:
                self.problemi.append((r, f"VIES non disponibile ({v.get('error')})"))
                continue
            if not v["isValid"]:
                self.problemi.append((r, f"P.IVA {p} NON valida in VIES (cessata o non iscritta)"))
                continue
            sim = name_similarity(v.get("name") or "", r.val(RAGSOC))
            if sim < 0.5:
                self.problemi.append((r, f"VIES: P.IVA {p} intestata a '{v.get('name')}' (nome diverso)"))
                continue
            parsed = Vies.parse_address(v.get("address"))
            if not parsed:
                continue
            via, cap, citta, prov = parsed
            com = comune_ufficiale(citta, prov) or citta
            stessa_via = SequenceMatcher(None, street_name_only(via), street_name_only(r.val(INDIRIZZO) or "")).ratio() >= 0.75
            if not r.val(PROV) and stessa_via:
                self.proponi(r, PROV, prov, f"provincia da VIES ({via}, {cap} {citta})", ("provincia mancante",))
            if stessa_via and (r.val(PROV) or prov) == prov:
                self.proponi(r, LOC, com, f"località da VIES (sede {via}, {cap} {citta})", ("località mancante",))
            elif not r.val(LOC):
                self.problemi.append((r, f"VIES: sede legale {via}, {cap} {citta} {prov} diversa dall'indirizzo in anagrafica"))
            if "non confermata da VIES" in (r.c[STATO] or "") or "P.IVA da verificare" in (r.c[STATO] or ""):
                self.note.setdefault((r.foglio, r.num), []).append(f"VIES: P.IVA valida, intestata a {v.get('name')}")

    # R6
    def r_stesso_indirizzo(self):
        idx = {}
        for r in self.righe:
            loc = self.get(r, LOC)
            if loc and r.val(INDIRIZZO):
                idx.setdefault((norm_street(r.val(INDIRIZZO)), r.val(PROV)), set()).add(loc)
        for r in self.righe:
            if self.get(r, LOC) or not r.val(INDIRIZZO):
                continue
            locs = idx.get((norm_street(r.val(INDIRIZZO)), r.val(PROV)), set())
            if len(locs) == 1:
                self.proponi(r, LOC, next(iter(locs)), "località da altra riga con stesso indirizzo e provincia",
                             ("località mancante", "località ambigua"))

    # R7
    def r_nome_destinatario(self):
        for r in self.righe:
            if self.get(r, LOC) or r.ge or not r.val(PROV):
                continue
            c = comune_in_testo(r.val(NOMEDEST), r.val(PROV))
            if c:
                self.proponi(r, LOC, c, f"località dal nome destinatario '{r.val(NOMEDEST)}'",
                             ("località mancante", "località ambigua"))

    # R8
    def r_osm(self):
        if not self.osm:
            return
        for r in self.righe:
            ind = r.val(INDIRIZZO)
            if self.get(r, LOC) or not ind or not r.val(PROV) or not re.search(r"[A-Za-z]{3}", ind):
                continue
            if via_generica(ind):
                self.problemi.append((r, f"località non ricavabile in automatico: via '{norm_street(ind)}' troppo comune"))
                continue
            try:
                com = self.osm.comuni(ind, r.val(PROV))
            except Exception as e:
                self.problemi.append((r, f"OpenStreetMap non raggiungibile: {e}"))
                continue
            if len(com) == 1:
                self.proponi(r, LOC, com[0], f"località da OpenStreetMap (unico comune in {r.val(PROV)} con {norm_street(ind)})",
                             ("località mancante", "località ambigua"))
            elif len(com) > 1 and "località ambigua" not in (r.c[STATO] or ""):
                self.problemi.append((r, f"località ambigua (OpenStreetMap): {' / '.join(com)}"))

    # R9
    def r_formati(self):
        for r in self.righe:
            for col, nome in ((TEL, "telefono"), (CELL, "cellulare")):
                v = r.val(col)
                if v and not tel_ok(v):
                    self.problemi.append((r, f"{nome} non valido: {v}"))
            if r.val(EMAIL) and not email_ok(r.val(EMAIL)):
                self.problemi.append((r, f"e-mail non valida: {r.val(EMAIL)}"))

    def esegui(self):
        for nome, f in (("R1-R2 P.IVA formale/PEC", self.r_piva_formale), ("R3 stessa azienda", self.r_stessa_azienda),
                        ("R4 P.IVA conto", self.r_piva_conto), ("R5 VIES", self.r_vies),
                        ("R3 stessa azienda (2° giro)", self.r_stessa_azienda), ("R4 P.IVA conto (2° giro)", self.r_piva_conto),
                        ("R6 stesso indirizzo", self.r_stesso_indirizzo), ("R7 nome destinatario", self.r_nome_destinatario),
                        ("R8 OpenStreetMap", self.r_osm), ("R6 stesso indirizzo (2° giro)", self.r_stesso_indirizzo),
                        ("R9 formati", self.r_formati)):
            n0 = len(self.proposte)
            f()
            self.log(f"{nome}: +{len(self.proposte) - n0} valori")
        return self

    def nuovo_stato(self, r):
        """Testo aggiornato di 'Stato bonifica' per una riga toccata."""
        k = (r.foglio, r.num)
        stato = r.c[STATO] or ""
        if not stato.startswith("KO:"):
            return None
        motivi = [m.strip() for m in stato[3:].split(";") if m.strip()]
        risolti = self.risolti.get(k, set())
        motivi = [m for m in motivi if not any(m.startswith(x) for x in risolti)]
        aggiunte = list(dict.fromkeys(self.note.get(k, [])))
        if not aggiunte:
            return None
        base = motivi + [f"auto {time.strftime('%d/%m')}: {a}" for a in aggiunte]
        ha_valori = any(k[0] == r.foglio and k[1] == r.num for k in self.proposte)
        if ha_valori and not any("celle gialle" in m for m in base):
            base.append("dati inseriti da verificare (celle gialle)")
        return "KO: " + "; ".join(base)


def carica(nome):
    d = json.load(open(os.path.join(DATA, f"{nome}.json"), encoding="utf-8"))
    v = d.get("value", d)
    return v["revision"], v["rows"]


def main(argv):
    offline = "--offline" in argv
    load_comuni()
    rev_c, cli = carica("cli")
    rev_f, forn = carica("for")
    b = Bonifica({"Cli": cli, "For": forn}, None if offline else Vies(), None if offline else Nominatim())
    b.esegui()
    os.makedirs(OUT, exist_ok=True)
    proposte = sorted(b.proposte.values(), key=lambda p: (p["foglio"], p["riga"], p["cella"]))
    stati = []
    for r in b.righe:
        s = b.nuovo_stato(r)
        if s:
            stati.append({"foglio": r.foglio, "riga": r.num, "cella": f"O{r.num}", "value": s})
    json.dump({"revision": {"Cli": rev_c, "For": rev_f}, "proposte": proposte, "stati": stati},
              open(os.path.join(OUT, "proposte.json"), "w"), ensure_ascii=False, indent=1)
    with open(os.path.join(OUT, "report.md"), "w") as f:
        f.write(f"# Bonifica automatica – {len(proposte)} valori proposti\n\n")
        for p in proposte:
            f.write(f"- {p['foglio']}!{p['cella']} {p['ragione_sociale']}: **{p['value']}** — {p['fonte']}\n")
        f.write(f"\n## Segnalazioni ({len(b.problemi)})\n\n")
        for r, m in b.problemi:
            f.write(f"- {r.foglio} riga {r.num} {r.val(RAGSOC)}: {m}\n")
    print(f"{len(proposte)} valori proposti, {len(stati)} stati aggiornati, {len(b.problemi)} segnalazioni -> {OUT}")


if __name__ == "__main__":
    main(sys.argv[1:])
