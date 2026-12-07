import { Compass, TriangleAlert } from 'lucide-react';
import { isRouteErrorResponse, Link, useRouteError } from 'react-router';

function Shell({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center px-4 text-center">
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-surface text-ink-muted shadow-card ring-1 ring-line">
        {icon}
      </div>
      <h1 className="text-lg font-semibold text-ink">{title}</h1>
      <p className="mt-1 max-w-md text-sm text-ink-muted">{body}</p>
      <div className="mt-5 flex gap-2">
        <Link
          to="/"
          className="inline-flex h-9 items-center rounded-lg bg-accent px-3.5 text-sm font-medium text-white hover:bg-accent-hover"
        >
          Go to dashboard
        </Link>
        <Link
          to="/reports"
          className="inline-flex h-9 items-center rounded-lg border border-line bg-surface px-3.5 text-sm font-medium text-ink hover:bg-canvas"
        >
          Open reports
        </Link>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <Shell
      icon={<Compass className="size-5" aria-hidden />}
      title="Page not found"
      body="The page you are looking for does not exist or may have moved."
    />
  );
}

/** Route-level error boundary: shows a recovery screen, never a stack trace. */
export function RouteErrorPage() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  if (import.meta.env.DEV) console.error(error);
  return (
    <Shell
      icon={<TriangleAlert className="size-5" aria-hidden />}
      title="Something went wrong"
      body="An unexpected error occurred while showing this page. Try again, or head back to the dashboard."
    />
  );
}
