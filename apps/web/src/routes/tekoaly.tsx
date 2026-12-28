import { TekoalySivu } from '@/tekoaly/TekoalySivu';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/tekoaly')({ component: TekoalySivu });
