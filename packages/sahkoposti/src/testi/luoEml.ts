/// <reference lib="dom" />
/**
 * Rakentaa .eml-viestin testeihin: tekstiosa, halutessa HTML-osa ja liitteet base64-koodattuina,
 * kuten Gmailin "Lataa viesti" ja Apple Mailin raahattu viesti. Näin repoon ei tarvita oikeita
 * sähköposteja.
 */
export interface TestiLiite {
  nimi: string;
  tyyppi: string;
  data: Uint8Array;
  /** Content-Disposition; oletus `attachment`. */
  sijoitus?: 'attachment' | 'inline';
  contentId?: string;
}

export interface TestiViesti {
  aihe?: string;
  lahettaja?: string;
  html?: string;
  liitteet?: readonly TestiLiite[];
}

function base64(tavut: Uint8Array): string {
  let merkit = '';
  for (const tavu of tavut) merkit += String.fromCharCode(tavu);
  return (btoa(merkit).match(/.{1,76}/g) ?? []).join('\r\n');
}

/** Otsakkeen arvo: ei-ASCII UTF-8-koodisanana. */
function otsake(arvo: string): string {
  return /^[\x20-\x7e]*$/.test(arvo)
    ? arvo.replace(/[\\"]/g, '\\$&')
    : `=?UTF-8?B?${base64(new TextEncoder().encode(arvo)).replace(/\r\n/g, '')}?=`;
}

export function luoEml(viesti: TestiViesti = {}): Uint8Array {
  const raja = '000000000000a1b2c3064f0e';
  const osat = [
    'Content-Type: text/plain; charset="UTF-8"\r\n\r\nHei, liitteenä kuitti.',
    ...(viesti.html !== undefined
      ? [`Content-Type: text/html; charset="UTF-8"\r\n\r\n${viesti.html}`]
      : []),
    ...(viesti.liitteet ?? []).map((l) =>
      [
        `Content-Type: ${l.tyyppi}; name="${otsake(l.nimi)}"`,
        `Content-Disposition: ${l.sijoitus ?? 'attachment'}; filename="${otsake(l.nimi)}"`,
        'Content-Transfer-Encoding: base64',
        ...(l.contentId !== undefined ? [`Content-ID: <${l.contentId}>`] : []),
        '',
        base64(l.data),
      ].join('\r\n'),
    ),
  ];
  const teksti = [
    'MIME-Version: 1.0',
    'Date: Mon, 12 Oct 2026 09:15:00 +0300',
    `Subject: ${otsake(viesti.aihe ?? 'Kuitti')}`,
    `From: ${viesti.lahettaja ?? 'Pilvikone Oy <laskut@example.com>'}`,
    'To: matti@example.com',
    `Content-Type: multipart/mixed; boundary="${raja}"`,
    '',
    ...osat.map((osa) => `--${raja}\r\n${osa}`),
    `--${raja}--`,
    '',
  ].join('\r\n');
  return new TextEncoder().encode(teksti);
}
