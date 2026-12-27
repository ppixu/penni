import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Kaynnistysvirhe } from './Kaynnistysvirhe';

it('kertoo, ettei Penni avautunut, ja tarjoaa uuden yrityksen', () => {
  render(<Kaynnistysvirhe />);
  expect(screen.getByRole('alert')).toHaveTextContent('auki toisessa ikkunassa');
  expect(screen.getByRole('button', { name: 'Yritä uudelleen' })).toBeEnabled();
});
