import { TulossaSivu } from '@/components/TulossaSivu';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/tarkistettavat')({
  component: () => <TulossaSivu otsikko="Tarkistettavat" />,
});
