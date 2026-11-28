import { beforeEach, describe, expect, it, vi } from 'vitest';

const { handle } = vi.hoisted(() => ({ handle: vi.fn() }));
vi.mock('electron', () => ({ ipcMain: { handle } }));

const { rekisteroiKysy } = await import('./kysySilta.js');

describe('rekisteroiKysy — App Store -portti', () => {
  beforeEach(() => handle.mockClear());

  it('rekisteröi kysy-kanavat, kun koonti ei ole App Store -koonti', () => {
    rekisteroiKysy(() => null, false);
    expect(handle.mock.calls.map((k) => k[0]).sort()).toEqual([
      'kysy:kysy',
      'kysy:peruuta',
      'kysy:tila',
    ]);
  });

  it('ei rekisteröi mitään App Store -koonnissa', () => {
    rekisteroiKysy(() => null, true);
    expect(handle).not.toHaveBeenCalled();
  });
});
