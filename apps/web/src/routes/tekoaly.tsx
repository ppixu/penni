import { TulossaSivu } from '@/components/TulossaSivu';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/tekoaly')({
  component: () => <TulossaSivu otsikko="Tekoäly" />,
});
