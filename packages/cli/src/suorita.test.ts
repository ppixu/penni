import { describe, expect, it } from 'vitest';
import { KOMENNOT } from './komennot.js';
import { onkoKomento, suorita } from './suorita.js';
import { io } from './testi/io.js';

describe('suorita', () => {
  it('onkoKomento tunnistaa vain komentosanat', () => {
    for (const k of ['mcp', 'ohje', 'perustiedot', 'puuttuvat-kuitit'])
      expect(onkoKomento(k), k).toBe(true);
    for (const k of ['', 'toString', '-psn_0_123', 'kirja.penni', '/a/mcp'])
      expect(onkoKomento(k), k).toBe(false);
  });

  it('ohje --json prints the registry schema dump, enriched with the invocable komento', async () => {
    const { out, io: streams } = io();
    const koodi = await suorita(['ohje', '--json'], streams);
    expect(koodi).toBe(0);
    const dump = JSON.parse(out.join(''));
    expect(dump.versio).toBe(1);
    expect(dump.tyokalut).toHaveLength(16);
    expect(dump.alvKoodit).toContainEqual({ koodi: 21, selite: expect.stringContaining('osto') });
    for (const tyokalu of dump.tyokalut) expect(typeof tyokalu.komento).toBe('string');
    const tilitHaku = dump.tyokalut.find((t: { nimi: string }) => t.nimi === 'tilit_haku');
    expect(tilitHaku.komento).toBe('tilit');
    const liite = dump.tyokalut.find((t: { nimi: string }) => t.nimi === 'liite_lisays');
    expect(liite).toMatchObject({ komento: 'liite', kirjoittava: true });
    expect(liite.kaytto).toContain('penni liite <tositeId> <tiedosto');
    const tiliote = dump.tyokalut.find((t: { nimi: string }) => t.nimi === 'tiliote');
    expect(tiliote.kaytto).toContain('--luonnokset');
    for (const tyokalu of dump.tyokalut) expect(tyokalu.kaytto).toMatch(/^penni /);
  });

  it('ohje (human) lists invocable command names, not raw registry tool names', async () => {
    const { out, io: streams } = io();
    const koodi = await suorita(['ohje'], streams);
    expect(koodi).toBe(0);
    const teksti = out.join('');
    expect(teksti).toMatch(/^ {2}tilit +Hae tilejä/m);
    expect(teksti).not.toContain('tilit_haku');
    // yksi rivi komentoa kohden, ei kuvauskappaleita
    for (const rivi of teksti.split('\n')) expect(rivi.length).toBeLessThan(100);
    for (const komento of Object.keys(KOMENNOT))
      expect(teksti.match(new RegExp(`^ {2}${komento} `, 'gm')), komento).toHaveLength(1);
  });

  it('ohje neuvoo kuukauden kulun ja kertoo, missä luonnokset ovat', async () => {
    const { out, io: streams } = io();
    await suorita(['ohje'], streams);
    const teksti = out.join('');
    const kohdat = ['perustiedot', '--kuitit', '--luonnokset', '--bucket luonnos'];
    const paikat = kohdat.map((k) => teksti.indexOf(k, teksti.indexOf('Kuukauden kirjaus')));
    expect(paikat).not.toContain(-1);
    expect([...paikat].sort((a, b) => a - b)).toEqual(paikat);
  });

  it('ylimääräinen argumentti on virhe eikä jää huomaamatta', async () => {
    const { err, io: streams } = io();
    expect(await suorita(['tilit', 'atk', '--kirja', 'x.penni'], streams)).toBe(1);
    expect(err.join('')).toContain('Ylimääräinen argumentti: atk');
    expect(err.join('')).toContain('penni tilit [--haku');
  });

  it('ohje <komento> and <komento> --help explain one command, without a book', async () => {
    const aja = async (...argv: string[]) => {
      const { out, io: streams } = io();
      expect(await suorita(argv, streams), argv.join(' ')).toBe(0);
      return out.join('');
    };
    const tiliote = await aja('ohje', 'tiliote');
    expect(tiliote).toContain('Käyttö: penni tiliote <tiliote.pdf|.xml|.csv|.txt>');
    expect(tiliote).toContain('--rivit \'[{"nro":1,"tili":7300,"alvProsentti":25.5}');
    expect(tiliote).toMatch(/^ {2}21 {2}osto Suomesta/m);
    expect(await aja('tiliote', '--help')).toBe(tiliote);
    expect(await aja('tiliote', '-h')).toBe(tiliote);
    for (const komento of [...Object.keys(KOMENNOT), 'mcp'])
      expect(await aja(komento, '--help')).toContain(`Käyttö: penni ${komento}`);
    expect(await aja('--help')).toBe(await aja('ohje'));
    const dump = JSON.parse(await aja('ohje', 'tiliote', '--json'));
    expect(dump.tyokalut.map((t: { nimi: string }) => t.nimi)).toEqual(['tiliote']);
    const { err, io: streams } = io();
    expect(await suorita(['ohje', 'toString'], streams)).toBe(1);
    expect(err.join('')).toContain('Tuntematon komento: toString');
  });

  it.each([
    [['tiliote', '--foo'], 'Tuntematon valinta: --foo. Komennon tiliote valinnat: --tili, '],
    [['tiliote', '--tili'], 'Valinnalta --tili puuttuu arvo'],
    [['tiliote', '--tili', '--json'], 'Valinnalta --tili puuttuu arvo'],
    [['tiliote', '--luonnokset=x'], 'Valinnalle --luonnokset ei anneta arvoa'],
    [['perustiedot', '-x'], 'Tuntematon valinta: -x. Komennon perustiedot valinnat: ei omia'],
  ])('explains bad options in Finnish: %j', async (argv, viesti) => {
    const { err, io: streams } = io();
    expect(await suorita(argv, streams)).toBe(1);
    expect(err.join('')).toContain(viesti);
    expect(err.join('')).not.toMatch(/option|argument/i);
  });

  it('fails with usage when the command is unknown', async () => {
    const { err, io: streams } = io();
    const koodi = await suorita(['hölynpöly'], streams);
    expect(koodi).toBe(1);
    expect(err.join('')).toContain('Käyttö');
  });

  it('fails clearly when --kirja is missing for a book command', async () => {
    const { err, io: streams } = io();
    const koodi = await suorita(['perustiedot'], streams);
    expect(koodi).toBe(1);
    expect(err.join('')).toContain('--kirja');
  });

  it('fails clearly when the book file does not exist', async () => {
    const { err, io: streams } = io();
    const koodi = await suorita(['--kirja', '/ei/ole/olemassa.penni', 'perustiedot'], streams);
    expect(koodi).toBe(1);
    expect(err.join('')).toContain('olemassa');
  });

  it('reports an unknown command as JSON when --json is set', async () => {
    const { err, io: streams } = io();
    const koodi = await suorita(['hölynpöly', '--json'], streams);
    expect(koodi).toBe(1);
    const virhe = JSON.parse(err.join(''));
    expect(virhe.koodi).toBe('KOMENTO');
    expect(virhe.virhe).toContain('Tuntematon komento');
  });

  it('reports a missing --kirja as JSON when --json is set', async () => {
    const { err, io: streams } = io();
    const koodi = await suorita(['perustiedot', '--json'], streams);
    expect(koodi).toBe(1);
    const virhe = JSON.parse(err.join(''));
    expect(virhe.koodi).toBe('KIRJA');
    expect(virhe.virhe).toContain('--kirja');
  });
});
