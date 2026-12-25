import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TopBar } from './TopBar.js';

describe('TopBar', () => {
  it('toiminnot rivittyvät eivätkä mene otsikon päälle', () => {
    render(<TopBar otsikko="Tositteet" toiminnot={<button type="button">+ Uusi</button>} />);
    expect(screen.getByRole('button', { name: '+ Uusi' }).parentElement).toHaveClass('flex-wrap');
    expect(screen.getByRole('banner')).toHaveClass('puhelin:flex-wrap', 'print:hidden');
  });

  it('valikkonappia ei ole sovelluskehyksen ulkopuolella', () => {
    render(<TopBar otsikko="Tositteet" />);
    expect(screen.queryByRole('button', { name: 'Avaa valikko' })).not.toBeInTheDocument();
  });
});
