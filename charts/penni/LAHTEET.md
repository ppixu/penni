# Pennin tilikartta: lähteet ja suunnittelu

Tämä hakemisto on Pennin oma tilikarttapohja suomalaisille pienyrityksille (toiminimi, osakeyhtiö, avoin yhtiö, kommandiittiyhtiö ja osuuskunta). Tämä tiedosto kertoo, miten kartta on tehty ja mihin julkisiin lähteisiin se perustuu. Se on kartan alkuperäselvitys.

## Puhdastyö

Kartta on tehty itsenäisenä työnä spesifikaation `docs/design/oma-tilikartta.md` mukaan. Tekijä ei lukenut Kitsaksen tilikarttaa (`charts/yritys/`), Kitsaksen lähdekoodia (`kitsas-source/`), niiden git-historiaa, mitään verkosta löytyvää Kitsaksen tilikarttaa eikä Pennin tiedostoja, joissa vanha numerointi on (`packages/charts/src/pienyrittaja.ts`, `suosikit.ts`, `packages/palkat/src/viennit.ts`, demoaineisto ja testit).

Tiedostomuodon tekijä opetteli Pennin omista jäsentimistä:

- `packages/engine/src/accounts/tili.ts` ja `luonne.ts`: tilirivin kentät ja tyyppikoodit;
- `packages/engine/src/alv/koodit.ts` ja `kannat.ts`: arvonlisäverokoodit ja voimassa olevat verokannat;
- `packages/engine/src/resources/raporttiKaava.ts`, `raportti.ts` ja `saldot.ts`: raporttikaavojen syntaksi, summarivit ja tase- ja tulostilien merkkisäännöt;
- asetusavainten nimet Pennin sovelluskoodista, joka lukee niitä (esim. `myyntilaskuResource.ts`, `laskuasetukset.ts`, `laskuMalli.ts`, `tallennaPalkkaAjo.ts`).

Asetusavaimia etsittäessä hakutuloksiin osui muutama Pennin konformanssi- ja testikoodissa esimerkkinä käytetty vanhan kartan tilinumero. Niitä ei käytetty: kartan numerointi on johdettu yllä kuvatusta lakisääteisestä järjestyksestä, ja tällaiset numerot on tietoisesti jätetty pois.

Tilien valinta, nimet, ruotsinkieliset nimet, numerointi, ohjetekstit, raporttirivit ja asetusten tekstit ovat tekijän omia. Nimissä on käytetty lain omaa sanastoa siellä, missä laki nimeää erän (esim. "Myyntisaamiset", "Ostovelat", "Siirtovelat").

## Julkiset lähteet

Säädöksiin ei ole tekijänoikeutta (tekijänoikeuslaki 404/1961, 9 §).

| Lähde | Mihin sitä käytettiin |
|---|---|
| Valtioneuvoston asetus pien- ja mikroyrityksen tilinpäätöksessä esitettävistä tiedoista 1753/2015 (PMA), liitteet I ja V sekä 3 luvun 1–2 § (`docs/design/lahteet/pma-1753-2015-kaavat.md`) | Numeroinnin järjestys, otsikot ja kaikki raporttikaavat: `tulos/yleinen` (liite I), `tulos/pienbrutto` ja `tulos/mikrobrutto` (3 luku 1 §), `tase/yleinen` (liite V), `tase/PMA` (3 luku 2 §) |
| Kirjanpitolaki 1336/1997 (KPL), erityisesti 5 luvun 8, 9 ja 11 § | Aktivointi ja suunnitelman mukaiset poistot: kehittämismenot, liikearvo (enintään 10 vuotta, kun vaikutusaikaa ei voi arvioida), vuokraoikeudet |
| Laki elinkeinotulon verottamisesta 360/1968 (EVL) | Poistojen oletukset: koneet ja kalusto 25 % menojäännöksestä (30 §), rakennukset 7 % / 4 % ja kevytrakenteiset rakennukset ja rakennelmat 20 % (34 §), pienhankinnat 1 200 € / 3 600 € vuodessa (33 §), pitkävaikutteiset menot tasapoistoin (24 §), edustusmenojen puolittainen vähennys (8 §), vähennyskelvottomat erät (16 §), jälleenhankintavaraus (43 §) |
| Arvonlisäverolaki 1501/1993 (AVL) | Verokoodit ja käännetty verovelvollisuus: rakentamispalvelut (8 c §), yhteisöhankinnat ja palveluostot ulkomailta, vähäinen toiminta (3 §), kiinteistön käyttöoikeuden hakeutuminen (30 §), luottotappion oikaisu (78 §), vähennysrajoitukset (114 §: edustus, henkilöauto) |
| Tuloverolaki 1535/1992 (TVL) 53 a § | Osakaslainan ohjeteksti |
| Osakeyhtiölaki 624/2006, 13 luvun 10 § | Osakaslainan ohjeteksti; oman pääoman erät (8 luku) |
| Verohallinto, vero.fi: Arvonlisäveroprosentit (https://vero.fi/yritykset-ja-yhteisot/verot-ja-maksut/arvonlisaverotus/arvonlisaveroprosentit/) | Vuoden 2026 verokannat: yleinen 25,5 %, alennettu 13,5 % (1.1.2026 alkaen, aiemmin 14 %), 10 % vain sanoma- ja aikakauslehdille |
| Verohallinto, vero.fi: Alarajahuojennus (https://vero.fi/yritykset-ja-yhteisot/verot-ja-maksut/arvonlisaverotus/alarajahuojennus/) | Huojennus poistui 1.1.2025; tili jätettiin vanhoja kausia varten |
| Verohallinto, vero.fi: Poistot elinkeinoverotuksessa (syventävä ohje) | Menojäännös- ja tasapoistojen käytäntö |
| Verohallinnon päätökset verovapaista matkakustannusten korvauksista ja työhuonevähennyksestä | Kilometrikorvaus-, päiväraha- ja työhuonevähennystilit |
| Kirjanpitolautakunnan (KILA) yleisohjeet ja lausunnot | Erien sijoittelu: luontoisetujen vastatili ja palkkoihin saadut korvaukset henkilöstökuluissa, vapaaehtoiset henkilöstökulut liiketoiminnan muissa kuluissa, pankin palvelumaksut liiketoiminnan kuluissa |

## Rakenne ja numerointi

Numerot ovat nelinumeroisia, ja alueet seuraavat lakisääteisten kaavojen järjestystä (spesifikaation taulukko). Otsikot ovat numeroiden etuliitteitä, koska raporttikaavat valitsevat tilit etuliitteen perusteella.

**Periaate:** taseessa kolmas numero vastaa yleensä lain kohdan järjestysnumeroa, joten jokaiselle lakisääteiselle erälle on oma kolminumeroinen etuliite, ja käyttäjän lisäämä tili osuu oikeaan erään pelkän numeron perusteella.

| Etuliite | Sisältö | Raporttierä |
|---|---|---|
| 10 | aineettomat hyödykkeet (100 kehittämismenot, 101 oikeudet, 102 liikearvo, 103–108 muut, 109 ennakot) | A I 1–5 |
| 11 | maa-alueet (110) ja rakennukset (111–119) | A II 1–2 |
| 12 | koneet ja kalusto (120–125), muut (126–127), ennakot (128–129) | A II 3–5 |
| 13 | sijoitukset, kolmas numero = kohta 1–6 | A III |
| 14 | vaihto-omaisuus | B I |
| 15 | pitkäaikaiset saamiset, kolmas numero = kohta 1–7 | B II, pitkäaikaiset |
| 16–17 | lyhytaikaiset saamiset; 17 = arvonlisävero-, vero- ja siirtosaamiset | B II, lyhytaikaiset |
| 18 / 19 | rahoitusarvopaperit / rahat ja pankkisaamiset | B III / B IV |
| 20 | yhtiön pääomat ja rahastot, kolmas numero = rahasto | Vastattavaa A I–IV |
| 21 | toiminimen peruspääoma ja yksityistilit, henkilöyhtiön pääomapanokset | A I |
| 22 | edellisten tilikausien voitto (220–224) ja tilikauden voitto (225–229) | A V–VI |
| 24 / 25 | tilinpäätössiirtojen kertymä / pakolliset varaukset | B / C |
| 26–27 | pitkäaikainen vieras pääoma, kolmas numero = kohta 1–10; 27 = siirtovelat | D, pitkäaikainen |
| 28–29 | lyhytaikainen vieras pääoma; 29 = arvonlisävero-, vero-, palkka- ja siirtovelat | D, lyhytaikainen |
| 30–31 | liikevaihto: kotimaan myynti verokannoittain / EU-myynti ja vienti | 1 |
| 32 / 33 / 34 | varastojen muutos / valmistus omaan käyttöön / muut tuotot | 2 / 3 / 4 |
| 40 / 41 / 42 | ostot / varastojen muutos / ulkopuoliset palvelut | 5 a aa / ab / b |
| 50 / 55 / 57 | palkat ja palkkiot / eläkekulut / muut henkilösivukulut | 6 a / ba / bb |
| 65 | poistot (650–657) ja arvonalentumiset (658, 659) | 7 a–c |
| 70–77 | toimitilat, ajoneuvot, matkat, IT ja viestintä, kone- ja kalustokulut, markkinointi, henkilöstön muut kulut | 8 |
| 80–81 | hallinto ja muut kulut | 8 |
| 90 / 91 | rahoitustuotot (kohdat a–d) / rahoituskulut (e–g) | 10 |
| 92 / 93 / 98 | tilinpäätössiirrot / tuloverot / muut välittömät verot | 12 / 13 / 14 |

Tilin neljäs numero jättää väliä käyttäjän omille tileille. Raporttikaavat kattavat jokaisen alueen kokonaan, myös tällä hetkellä tyhjät etuliitteet (esim. 23, 60–64, 66–69, 94–97), joten myöhemmin lisätty tili ei putoa raportista.

## Valinnat

- **Laajuus:** tavalliset tilit `3`, harvinaiset `4` ja konserni- ja omistusyhteysyritysten tilit `5`.
- **Arvonlisävero:** oletukset ovat vuoden 2026 kantoja. Kotimaan myynnille on tili jokaiselle kannalle (25,5 %, 13,5 % ja 10 %), ja ostoissa matkaliput, majoitus ja kirjallisuus ovat 13,5 % ja lehtitilaukset 10 %. Käännetyn verovelvollisuuden ostot käyttävät koodeja 24 (tavarat EU:sta), 25 (palvelut EU:sta), 26 (rakentamispalvelut) ja 29 (palvelut EU:n ulkopuolelta) yleisellä kannalla. Vakuutukset, pankkimaksut, työterveyshuolto, matkakorvaukset ja edustus ovat oletuksena verottomia.
- **Poistot:** menojäännöspoistot EVL:n enimmäisprosenteilla, aineettomat erät tasapoistoin 5 vuodessa ja liikearvo 10 vuodessa.
- **Toiminimi:** yksityisotot ja -sijoitukset ovat omia `BY`-tilejään, ja ne sekä peruspääoma, YEL ja työhuonevähennys on rajattu toiminimelle (`muodot: ["tmi"]`).
- **Palkat:** ennakonpidätykset ja lähdevero menevät samalle oma-aloitteisten verojen tilille, koska ne ilmoitetaan ja maksetaan samalla kausiveroilmoituksella ja `BV` on uniikki tyyppi.

## Myöhemmät lisäykset (2026-11-09)

- **Ohjetekstit:** jokaisen tilin ja otsikon `ohje` on Pennin oma. Ne kirjoitti erillinen agentti tästä kartasta ja yleisestä kirjanpito- ja verotiedosta (KPL, EVL, AVL); se ei lukenut Kitsaksen lähdekoodia, vanhaa karttaa eikä vanhoja selitteitä.
- **5020 Palkanlisät:** palkkakoodin `LK` (rahapalkan lisät) tili. Spesifikaatio oli virheellisesti kuvannut koodin lomapalkaksi.
- **Tilikauden tulos -rivi:** tuloslaskelmien viimeinen rivi on `3..9== S`, kaikkien tulostilien summa, joka näkyy aina. Juokseva välisumma (`=`) jäisi pois, kun se toistaa liikevoiton.
