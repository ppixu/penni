import { renderRoute } from '@/test/renderRoute';
import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';

it('tuntematon osoite kertoo suomeksi, ettei sivua ole, ja vie kojelaudalle', async () => {
  await renderRoute('/laskut' as '/', {});
  expect(await screen.findByText('Sivua ei löydy')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Avaa Kojelauta' })).toHaveAttribute('href', '/');
});
