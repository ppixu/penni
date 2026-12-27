import { describe, expect, it } from 'vitest';
import { lueKuuntelu } from './kuuntelu.js';

describe('lueKuuntelu', () => {
  it('kuuntelee oletuksena vain tätä konetta', () => {
    expect(lueKuuntelu({})).toEqual({ host: '127.0.0.1', port: 3000, varoitus: null });
    expect(lueKuuntelu({ HOST: ' ', PORT: '8080' })).toEqual({
      host: '127.0.0.1',
      port: 8080,
      varoitus: null,
    });
  });

  it.each(['127.0.0.1', '127.0.1.1', '::1', 'localhost'])('ei varoita silmukasta %s', (HOST) => {
    expect(lueKuuntelu({ HOST })).toMatchObject({ host: HOST, varoitus: null });
  });

  it.each(['0.0.0.0', '::', '192.0.2.10', '127.evil.example', 'penni.example'])(
    'varoittaa tunnistautumattomasta palvelimesta osoitteessa %s',
    (HOST) => {
      const kuuntelu = lueKuuntelu({ HOST });
      expect(kuuntelu.host).toBe(HOST);
      expect(kuuntelu.varoitus).toContain(HOST);
      expect(kuuntelu.varoitus).toMatch(/kirjautumista/);
    },
  );
});
