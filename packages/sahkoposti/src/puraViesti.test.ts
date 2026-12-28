import { describe, expect, it } from 'vitest';
import {
  LIITE_MAX_TAVUT,
  VIESTI_MAX_TAVUT,
  onkoViesti,
  puraViesti,
  viestinOngelma,
  yksilollinenNimi,
} from './index.js';
import { luoEml } from './testi/luoEml.js';

const PDF = new TextEncoder().encode('%PDF-1.4\n% testikuitti\n%%EOF\n');
/** `%PDF-1.4\n% testikuitti\n%%EOF\n` base64-koodattuna, kuten viestissä. */
const PDF_BASE64 = 'JVBERi0xLjQKJSB0ZXN0aWt1aXR0aQolJUVPRgo=';

function kuva(tavuja: number, alku = [0xff, 0xd8, 0xff, 0xe0]): Uint8Array {
  const data = new Uint8Array(tavuja).fill(7);
  data.set(alku);
  return data;
}
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Viesti riveinä; merkit latin1-tavuina, joten raaka 8-bittinenkin otsake onnistuu. */
function eml(...rivit: string[]): Uint8Array {
  return Uint8Array.from(rivit.join('\r\n'), (m) => m.charCodeAt(0));
}
const nimet = async (data: Uint8Array) => (await puraViesti(data)).liitteet.map((l) => l.nimi);

const GMAIL = eml(
  'Delivered-To: matti@example.com',
  'Received: by 2002:a05:6402:1234 with SMTP id x1; Sun, 11 Oct 2026 14:30:00 -0700 (PDT)',
  'MIME-Version: 1.0',
  'From: =?UTF-8?Q?Pilvikone_Oy_=E2=80=93_laskutus?= <laskut@example.com>',
  'Date: Mon, 12 Oct 2026 00:30:00 +0300',
  'Subject: =?UTF-8?Q?Lasku_syyskuulta:_s=C3=A4hk=C3=B6inen_kuitti?=',
  'To: Matti <matti@example.com>',
  'Content-Type: multipart/mixed; boundary="0000000000009f1c2b064f0a"',
  '',
  '--0000000000009f1c2b064f0a',
  'Content-Type: multipart/alternative; boundary="0000000000009f1c2a064f08"',
  '',
  '--0000000000009f1c2a064f08',
  'Content-Type: text/plain; charset="UTF-8"',
  'Content-Transfer-Encoding: quoted-printable',
  '',
  'Hei, liitteen=C3=A4 kuitti.',
  '',
  '--0000000000009f1c2a064f08',
  'Content-Type: text/html; charset="UTF-8"',
  '',
  '<div dir="ltr">Hei<script>alert(1)</script></div>',
  '',
  '--0000000000009f1c2a064f08--',
  '--0000000000009f1c2b064f0a',
  'Content-Type: application/pdf; name="Kuitti-2026-10.pdf"',
  'Content-Disposition: attachment; filename="Kuitti-2026-10.pdf"',
  'Content-Transfer-Encoding: base64',
  'Content-ID: <f_mg1x2y3z0>',
  'X-Attachment-Id: f_mg1x2y3z0',
  '',
  PDF_BASE64,
  '--0000000000009f1c2b064f0a--',
  '',
);

describe('puraViesti', () => {
  it('lukee Gmailin viestistä aiheen, lähettäjän, päivän ja PDF-liitteen', async () => {
    const viesti = await puraViesti(GMAIL);
    expect(viesti).toEqual({
      aihe: 'Lasku syyskuulta: sähköinen kuitti',
      lahettaja: 'Pilvikone Oy – laskutus <laskut@example.com>',
      // 12.10. klo 0.30 Suomen aikaa on UTC:ssä vielä 11.10.
      pvm: '2026-10-12',
      liitteet: [{ nimi: 'Kuitti-2026-10.pdf', tyyppi: 'application/pdf', data: PDF }],
      liianSuuret: [],
    });
    expect(viestinOngelma(viesti)).toBeNull();
  });

  it('purkaa liitteen ISO-8859-1-nimen kummallakin koodaustavalla', async () => {
    const viesti = (disposition: string) =>
      eml(
        'From: a@example.com',
        'Content-Type: multipart/mixed; boundary="x"',
        '',
        '--x',
        'Content-Type: application/pdf',
        `Content-Disposition: attachment; ${disposition}`,
        'Content-Transfer-Encoding: base64',
        '',
        PDF_BASE64,
        '--x--',
      );
    expect(await nimet(viesti('filename="=?ISO-8859-1?Q?Kes=E4kuun_s=E4hk=F6.pdf?="'))).toEqual([
      'Kesäkuun sähkö.pdf',
    ]);
    expect(await nimet(viesti("filename*=ISO-8859-1''Kes%E4kuu.pdf"))).toEqual(['Kesäkuu.pdf']);
  });

  it('tunnistaa tyypin sisällöstä: octet-stream-PDF kelpaa, PDF:ksi nimetty HTML ei', async () => {
    const { liitteet } = await puraViesti(
      luoEml({
        liitteet: [
          { nimi: 'lasku', tyyppi: 'application/octet-stream', data: PDF },
          {
            nimi: 'vale.pdf',
            tyyppi: 'application/pdf',
            data: new TextEncoder().encode('<html><script>alert(1)</script>'),
          },
        ],
      }),
    );
    expect(liitteet.map((l) => [l.nimi, l.tyyppi])).toEqual([['lasku.pdf', 'application/pdf']]);
  });

  it('ohittaa pienet ja viestin tekstiin upotetut kuvat, mutta ottaa kuitin valokuvan', async () => {
    const data = luoEml({
      html: '<p>Kiitos!</p><img src="cid:banneri@example.com">',
      liitteet: [
        { nimi: 'logo.png', tyyppi: 'image/png', data: kuva(4_000, PNG), sijoitus: 'inline' },
        {
          nimi: 'banneri.png',
          tyyppi: 'image/png',
          data: kuva(90_000, PNG),
          sijoitus: 'inline',
          contentId: 'banneri@example.com',
        },
        // iPhonen Mail lähettää valokuvan inline-osana, johon HTML ei viittaa.
        { nimi: 'IMG_0042.jpeg', tyyppi: 'image/jpeg', data: kuva(60_000), sijoitus: 'inline' },
      ],
    });
    expect(await nimet(data)).toEqual(['IMG_0042.jpeg']);
  });

  it('ohittaa multipart/related-osan kuvan', async () => {
    const iso = btoa(String.fromCharCode(...kuva(30_000, PNG)));
    const viesti = await puraViesti(
      eml(
        'From: a@example.com',
        'Content-Type: multipart/related; boundary="r"',
        '',
        '--r',
        'Content-Type: text/html',
        '',
        '<p>Tilausvahvistus</p>',
        '--r',
        'Content-Type: image/png; name="allekirjoitus.png"',
        'Content-ID: <a1@example.com>',
        'Content-Transfer-Encoding: base64',
        '',
        iso,
        '--r--',
      ),
    );
    expect(viesti.liitteet).toEqual([]);
    expect(viestinOngelma(viesti)).toBe(
      'Viestissä ei ole PDF- tai kuvaliitettä. Tulosta viesti PDF:ksi.',
    );
  });

  it('antaa PDF:t ennen kuvia ja saman sisällön vain kerran', async () => {
    const data = luoEml({
      liitteet: [
        { nimi: 'kuva.jpg', tyyppi: 'image/jpeg', data: kuva(30_000) },
        { nimi: 'lasku.pdf', tyyppi: 'application/pdf', data: PDF },
        { nimi: 'kopio.pdf', tyyppi: 'application/pdf', data: PDF },
      ],
    });
    expect(await nimet(data)).toEqual(['lasku.pdf', 'kuva.jpg']);
  });

  it('antaa samannimisille liitteille eri nimet', async () => {
    const toinen = new TextEncoder().encode('%PDF-1.4\n% toinen\n');
    const data = luoEml({
      liitteet: [
        { nimi: 'invoice.pdf', tyyppi: 'application/pdf', data: PDF },
        { nimi: 'Invoice.pdf', tyyppi: 'application/pdf', data: toinen },
      ],
    });
    expect(await nimet(data)).toEqual(['invoice.pdf', 'Invoice (2).pdf']);
  });

  it('avaa välitetyn viestin kahteen tasoon asti', async () => {
    const valita = (sisalto: Uint8Array, raja: string, tyyppi = 'message/rfc822') =>
      eml(
        'From: matti@example.com',
        'Subject: Fwd: Kuitti',
        `Content-Type: multipart/mixed; boundary="${raja}"`,
        '',
        `--${raja}`,
        'Content-Type: text/plain',
        '',
        'Tässä.',
        `--${raja}`,
        `Content-Type: ${tyyppi}`,
        'Content-Disposition: attachment; filename="Kuitti.eml"',
        '',
        `${String.fromCharCode(...sisalto)}`,
        `--${raja}--`,
      );
    const yksi = valita(GMAIL, 'taso1');
    const kaksi = valita(yksi, 'taso2');
    expect((await puraViesti(yksi)).aihe).toBe('Fwd: Kuitti');
    expect(await nimet(yksi)).toEqual(['Kuitti-2026-10.pdf']);
    expect(await nimet(valita(GMAIL, 'v', 'application/octet-stream'))).toEqual([
      'Kuitti-2026-10.pdf',
    ]);
    expect(await nimet(kaksi)).toEqual(['Kuitti-2026-10.pdf']);
    expect(await nimet(valita(kaksi, 'taso3'))).toEqual([]);
  });

  it('siivoaa liitteen nimestä polun, ohjausmerkit ja alun pisteet', async () => {
    const nimi = async (n: string) =>
      (await nimet(luoEml({ liitteet: [{ nimi: n, tyyppi: 'application/pdf', data: PDF }] })))[0];
    expect(await nimi('../../etc/kuitti.pdf')).toBe('kuitti.pdf');
    expect(await nimi('C:\\Temp\\kuitti.pdf')).toBe('kuitti.pdf');
    expect(await nimi('ku\u0000it\u0007ti\u202e.pdf')).toBe('kuitti.pdf');
    expect(await nimi('.piilo.pdf')).toBe('piilo.pdf');
    expect(await nimi('..')).toBe('liite.pdf');
    expect(await nimi('LASKU.PDF')).toBe('LASKU.PDF');
    const pitka = await nimi(`${'ä'.repeat(400)}.pdf`);
    expect(pitka).toMatch(/ä\.pdf$/);
    expect(new TextEncoder().encode(pitka).length).toBeLessThanOrEqual(200);
  });

  it('kertoo liian suuresta liitteestä', async () => {
    const iso = new Uint8Array(LIITE_MAX_TAVUT + 1);
    iso.set(PDF);
    const viesti = await puraViesti(
      luoEml({ liitteet: [{ nimi: 'iso.pdf', tyyppi: 'application/pdf', data: iso }] }),
    );
    expect(viesti.liitteet).toEqual([]);
    expect(viesti.liianSuuret).toEqual(['iso.pdf']);
    expect(viestinOngelma(viesti)).toBe('Liite on liian suuri (yli 10 Mt): iso.pdf.');
  });

  it('ei lue liian suurta viestiä, ja tyhjä tai rikkinäinen viesti on vain liitteetön', async () => {
    await expect(puraViesti(new Uint8Array(VIESTI_MAX_TAVUT + 1))).rejects.toThrow(
      'Viesti on liian suuri (yli 40 Mt).',
    );
    expect(await puraViesti(new Uint8Array())).toEqual({
      aihe: '',
      lahettaja: '',
      pvm: null,
      liitteet: [],
      liianSuuret: [],
    });
    expect((await puraViesti(eml('Date: eilen', '', 'roskaa'))).pvm).toBeNull();
  });
});

describe('apurit', () => {
  it('onkoViesti katsoo päätettä kirjainkoosta välittämättä', () => {
    expect(['a.eml', 'B.EML', 'a.eml.pdf', 'eml'].map(onkoViesti)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it('yksilollinenNimi varaa antamansa nimen', () => {
    const varatut = new Set(['a.pdf']);
    expect(yksilollinenNimi('A.pdf', varatut)).toBe('A (2).pdf');
    expect(yksilollinenNimi('a.pdf', varatut)).toBe('a (3).pdf');
    expect(yksilollinenNimi('b', varatut)).toBe('b');
  });
});
