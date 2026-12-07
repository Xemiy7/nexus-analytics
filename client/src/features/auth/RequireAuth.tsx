import { Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { EmptyState, ErrorState } from '../../components/ui/States';
import { useSession } from './session';

/** Gate for the protected app: redirects signed-out users to sign-in, preserving the target URL. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, isLoading, error, workspace, refetch } = useSession();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center" role="status" aria-label="Loading">
        <Loader2 className="size-6 animate-spin text-ink-subtle" aria-hidden />
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <ErrorState error={error} onRetry={refetch} title="Could not reach Nexus" />
      </div>
    );
  }
  if (!session) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  if (!workspace) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <EmptyState
          title="No workspace yet"
          description="You are not a member of any workspace. Ask a workspace owner to add you, or sign out and create a new account."
        />
      </div>
    );
  }
  return <>{children}</>;
}
