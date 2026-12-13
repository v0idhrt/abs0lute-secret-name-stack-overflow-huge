import { Link } from '@/shared/routing/next-compat';

export function NotFound() {
  return (
    <main className="next-body">
      <h1>Экран не найден</h1>
      <Link className="primary" href="/customer">
        На главную ПоДелу
      </Link>
    </main>
  );
}
