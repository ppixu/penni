import { createMemoryStorage } from '@penni/storage-memory';
import { createOpfsStorage } from '@penni/storage-opfs';
import { expect, it, vi } from 'vitest';
import { OLETUS_SYOTE } from './luoSiemen.js';
import { luoOpfsKirjanpito, makeClient } from './makeClient.js';

vi.mock('@penni/storage-opfs', () => ({ createOpfsStorage: vi.fn() }));

it('uusi kirjanpito siemennetään jo avoimeen OPFS-varastoon', async () => {
  const nollaa = vi.fn(async () => {});
  // Kuten oikea OPFS: ensimmäinen Worker pitää tiedostot yksinoikeudella, toinen avaus kaatuu.
  vi.mocked(createOpfsStorage)
    .mockResolvedValueOnce({ ...createMemoryStorage({}), close: vi.fn(), nollaa })
    .mockRejectedValue(new Error('Access Handles cannot be created'));

  await makeClient('local');
  await luoOpfsKirjanpito({ ...OLETUS_SYOTE, nimi: 'Testi Tmi' });

  expect(createOpfsStorage).toHaveBeenCalledOnce();
  expect(nollaa).toHaveBeenCalledWith(
    expect.objectContaining({ asetukset: expect.objectContaining({ Nimi: 'Testi Tmi' }) }),
  );
});
