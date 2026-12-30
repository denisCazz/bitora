import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bonifica as B  # noqa: E402

B.load_comuni()
B.CACHE = tempfile.mkdtemp()


def riga(cod, rag, sede="GE", ind="VIA ROMA 1", prov="CN", email=None, tel=None, piva=None, loc=None,
         stato="KO: P.IVA non trovata; località mancante", nome=None, coddest="'0000000010"):
    return ["C", cod, rag, coddest, nome or rag, sede, ind, prov, email, tel, None, None,
            ("'" + piva) if piva else None, loc, stato]


class FakeVies:
    def __init__(self, data):
        self.data = data

    def lookup(self, p):
        return self.data.get(p, {"isValid": False})


class FakeOsm:
    def __init__(self, data):
        self.data = data

    def comuni(self, ind, sigla):
        return self.data.get((ind, sigla), [])


def run(rows, vies=None, osm=None, foglio="Cli"):
    data = {"1": ["h"] * 15}
    data.update({str(i + 2): r for i, r in enumerate(rows)})
    return B.Bonifica({foglio: data}, vies, osm, log=lambda *_: None).esegui()


class TestFormale(unittest.TestCase):
    def test_piva_checksum(self):
        self.assertTrue(B.piva_valida("00182160044"))  # Monge
        self.assertTrue(B.piva_valida("01833070046"))
        self.assertFalse(B.piva_valida("00182160045"))
        self.assertFalse(B.piva_valida("123"))

    def test_piva_da_pec(self):
        self.assertEqual(B.piva_da_pec("01833070046@impresa.italia.it"), "01833070046")
        self.assertIsNone(B.piva_da_pec("rttmtm87m16d205e@impresa.italia.it"))
        self.assertIsNone(B.piva_da_pec("mongespa@pec.it"))

    def test_telefoni(self):
        self.assertTrue(B.tel_ok("0172747111"))
        self.assertTrue(B.tel_ok("3401415099"))
        self.assertTrue(B.tel_ok("+33437610218"))
        self.assertFalse(B.tel_ok("017336297433847783"))
        self.assertFalse(B.tel_ok("francesca333 372 9"))
        self.assertTrue(B.tel_ok("330333331"))  # vecchi cellulari a 9 cifre
        self.assertTrue(B.tel_ok("390444419411"))
        self.assertTrue(B.tel_ok("800030030"))

    def test_nomi(self):
        self.assertGreater(B.name_similarity("MONGE & C. - S.P.A.", "MONGE & C. SPA"), 0.9)
        self.assertLess(B.name_similarity("MONGE & C. SPA", "BORSARI E. & C. S.R.L."), 0.5)

    def test_comuni(self):
        self.assertEqual(B.comune_ufficiale("mondovi", "CN"), "MONDOVÌ")
        self.assertIsNone(B.comune_ufficiale("TORINO", "CN"))
        self.assertEqual(B.comune_in_testo("CARGILL CHERASCO", "CN"), "CHERASCO")
        self.assertEqual(B.comune_in_testo("VISO-REVELLO", "CN"), "REVELLO")
        self.assertIsNone(B.comune_in_testo("FERRERO MANGIMI", "CN"))

    def test_vies_address(self):
        self.assertEqual(B.Vies.parse_address("VIA SAVIGLIANO 31 \n12030 MONASTEROLO DI SAVIGLIANO CN\n"),
                         ("VIA SAVIGLIANO 31", "12030", "MONASTEROLO DI SAVIGLIANO", "CN"))


class TestRegole(unittest.TestCase):
    def test_non_sovrascrive(self):
        b = run([riga("C1", "ACME SRL", loc="BRA", piva="00182160044", stato="OK")],
                vies=FakeVies({"00182160044": {"isValid": True, "name": "ACME SRL", "address": "VIA ROMA 1\n12042 BRA CN"}}))
        self.assertEqual(b.proposte, {})

    def test_pec_e_propagazione_conto(self):
        b = run([riga("C1", "AGRARIA X SAS", email="01833070046@impresa.italia.it"),
                 riga("C1", "AGRARIA X SAS", sede="CO", nome="DEPOSITO", coddest="'00020", stato="KO: località mancante")])
        self.assertEqual(b.proposte[("Cli", 2, B.PIVA)]["value"], "'01833070046")
        self.assertEqual(b.proposte[("Cli", 3, B.PIVA)]["value"], "'01833070046")

    def test_vies_riempie_localita(self):
        v = FakeVies({"00182160044": {"isValid": True, "name": "MONGE & C. - S.P.A.",
                                      "address": "VIA SAVIGLIANO 31 \n12030 MONASTEROLO DI SAVIGLIANO CN\n"}})
        b = run([riga("C1", "MONGE & C. SPA", ind="VIA SAVIGLIANO 31", piva="00182160044", stato="KO: località mancante")], vies=v)
        self.assertEqual(b.proposte[("Cli", 2, B.LOC)]["value"], "MONASTEROLO DI SAVIGLIANO")
        self.assertNotIn("località mancante", b.nuovo_stato(b.righe[0]))

    def test_vies_nome_diverso_non_riempie(self):
        v = FakeVies({"00165060195": {"isValid": True, "name": "ALTRA DITTA SRL", "address": "VIA X 1\n26014 ROMANENGO CR"}})
        b = run([riga("C1", "MOLINO GALLI S.R.L.", piva="00165060195", prov="CR")], vies=v)
        self.assertNotIn(("Cli", 2, B.LOC), b.proposte)
        self.assertTrue(any("nome diverso" in m for _, m in b.problemi))

    def test_vies_sede_diversa_non_riempie(self):
        v = FakeVies({"00182160044": {"isValid": True, "name": "MONGE SPA", "address": "VIA TORINO 5\n12037 SALUZZO CN"}})
        b = run([riga("C1", "MONGE SPA", ind="VIA SAVIGLIANO 31", piva="00182160044")], vies=v)
        self.assertNotIn(("Cli", 2, B.LOC), b.proposte)

    def test_stesso_indirizzo(self):
        b = run([riga("C1", "BORELLO SPA", ind="VIA DON ORIONE 200", loc="BRA", stato="OK"),
                 riga("C2", "BUNGE", sede="CO", nome="FRATELLI BORELLO", ind="VIA DON ORIONE 200", stato="KO: località ambigua: BRA / VERZUOLO")])
        self.assertEqual(b.proposte[("Cli", 3, B.LOC)]["value"], "BRA")

    def test_nome_destinatario(self):
        b = run([riga("C1", "CARGILL", sede="CO", nome="ROQUETTE VIGNOLE", prov="AL", ind="LOCALITA PRECIPIANO")])
        self.assertEqual(b.proposte[("Cli", 2, B.LOC)]["value"], "VIGNOLE BORBERA")

    def test_osm_solo_se_unico(self):
        osm = FakeOsm({("VIA PAPERIA 3", "TO"): ["PRALORMO"], ("VIA CASTELLERO 1", "TO"): ["TORINO", "CHIERI"],
                       ("VIA ROMA 1", "TO"): ["TORINO"]})
        b = run([riga("C1", "A SRL", ind="VIA PAPERIA 3", prov="TO"), riga("C2", "B SRL", ind="VIA CASTELLERO 1", prov="TO"),
                 riga("C3", "C SRL", ind="VIA ROMA 1", prov="TO")], osm=osm)
        self.assertEqual(b.proposte[("Cli", 2, B.LOC)]["value"], "PRALORMO")
        self.assertNotIn(("Cli", 3, B.LOC), b.proposte)  # due comuni
        self.assertNotIn(("Cli", 4, B.LOC), b.proposte)  # via troppo comune

    def test_via_generica(self):
        for v in ("VIA ROMA 5", "VIA SALUZZO 13", "CORSO ALESSANDRIA", "VIA MAZZINI 13", "VIA DEL PORTO 32", "VIA TORINO"):
            self.assertTrue(B.via_generica(v), v)
        for v in ("VIA PAPERIA 13", "VIA POCHETTINO", "STRADA DEGLI OCCHINI", "VIA MOLINERA LANZA"):
            self.assertFalse(B.via_generica(v), v)

    def test_pec_rifiutata_se_vies_invalida(self):
        b = run([riga("C1", "ROSSI MARIA", email="01833070046@impresa.italia.it")], vies=FakeVies({}))
        self.assertNotIn(("Cli", 2, B.PIVA), b.proposte)

    def test_stessa_azienda_altro_foglio(self):
        data_c = {"1": ["h"] * 15, "2": riga("C1", "AGRI-FARM S.R.L.", ind="VIA PANCALIERI 24", prov="TO")}
        data_f = {"1": ["h"] * 15, "2": ["F", "F1", "AGRI FARM SRL", "'0000000010", "AGRI FARM SRL", "GE", "VIA PANCALIERI 24",
                                         "TO", "x@pec.it", "'0119802489", None, None, "'06294110017", "VIGONE", "OK"]}
        b = B.Bonifica({"Cli": data_c, "For": data_f}, None, None, log=lambda *_: None).esegui()
        self.assertEqual(b.proposte[("Cli", 2, B.PIVA)]["value"], "'06294110017")
        self.assertEqual(b.proposte[("Cli", 2, B.LOC)]["value"], "VIGONE")
        self.assertEqual(b.proposte[("Cli", 2, B.EMAIL)]["value"], "x@pec.it")


if __name__ == "__main__":
    unittest.main()


def test_merge_contatti_tel_valido():
    from merge_contatti import tel_valido
    assert tel_valido("011 596 370") == "011596370"
    assert tel_valido("+39") is None
    assert tel_valido("3331234567") == "3331234567"
    assert tel_valido("12") is None


def test_telefoni():
    from telefoni import analizza
    assert analizza("'0114645111") == ("ok", ["0114645111"])
    assert analizza("+39 011 4645111") == ("corretto", ["0114645111"])
    assert analizza("+33437610218")[0] == "ok"
    assert analizza("800030030")[0] == "ok"
    assert analizza("3333729")[0] == "invalido"
    assert analizza("017336297433847783") == ("diviso", ["0173362974", "33847783"])


def test_stessa_via():
    from merge_contatti import _stessa_via
    assert _stessa_via("VIA G. FERRARI", "VIA G. FERRARI 19")
    assert not _stessa_via("VIA ROMA", "CORSO FRANCIA 3")


def test_elenco_indirizzo():
    from elenco_clienti import indirizzo, piva_ok
    assert indirizzo("VIA GRANGE N.44", "") == "VIA GRANGE 44"
    assert indirizzo("REG. PASCHERE, 31-B", "CERVIGNASCO") == "REG. PASCHERE 31-B - CERVIGNASCO"
    assert indirizzo("VIA RIVAROSSA S.N", "") == "VIA RIVAROSSA SNC"
    assert piva_ok("01654010345") and not piva_ok("01654010346")
