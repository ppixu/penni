import type { Kumppani, ListattuTosite } from '@penni/engine';
import { describe, expect, it } from 'vitest';
import { rivinKumppani } from './kumppani';

const kumppanit = [{ id: 7, nimi: 'Taksi Sininen Oy' }] as Kumppani[];
const tosite = (otsikko: string) =>
  ({ id: 1, otsikko, kumppani: 7, viennit: [] }) as unknown as ListattuTosite;

describe('rivinKumppani', () => {
  it('näkyy vain, kun otsikko ei jo kerro nimeä; yhtiömuoto ei ratkaise', () => {
    expect(rivinKumppani(tosite('Matka asemalle'), kumppanit)).toBe('Taksi Sininen Oy');
    expect(rivinKumppani(tosite('Taksi, Taksi Sininen'), kumppanit)).toBeUndefined();
    expect(rivinKumppani(tosite('TAKSI SININEN OY'), kumppanit)).toBeUndefined();
  });
});
