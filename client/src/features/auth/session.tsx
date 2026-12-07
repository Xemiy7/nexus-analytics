import { can, type Permission, type SessionDto, type WorkspaceSummaryDto } from '@nexus/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { setApiWorkspace, setUnauthenticatedHandler } from '../../lib/api';
import { fetchSession, SESSION_KEY } from './sessionQuery';

const WORKSPACE_STORAGE_KEY = 'nexus.workspaceId';
interface SessionContextValue {
  session: SessionDto | null;
  isLoading: boolean;
  error: unknown;
  workspace: WorkspaceSummaryDto | null;
  selectWorkspace: (id: string) => void;
  can: (permission: Permission) => boolean;
  /** Replaces the cached session (after sign-in / sign-up) without a refetch. */
  setSession: (session: SessionDto | null) => void;
  refetch: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function readStoredWorkspace(): string | null {
  try {
    return localStorage.getItem(WORKSPACE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: SESSION_KEY, queryFn: fetchSession, staleTime: 5 * 60_000 });
  const [selectedId, setSelectedId] = useState<string | null>(readStoredWorkspace);

  const session = query.data ?? null;
  const workspace = useMemo(() => {
    const list = session?.workspaces ?? [];
    return list.find((w) => w.id === selectedId) ?? list[0] ?? null;
  }, [session, selectedId]);

  // Scoped requests read the workspace from the API module; keep it in sync before children render.
  setApiWorkspace(workspace?.id ?? null);

  const setSession = useCallback(
    (next: SessionDto | null) => {
      queryClient.setQueryData(SESSION_KEY, next);
      if (!next) {
        // Signing out: drop every other cached query so no data from the previous user survives. The
        // session query itself is kept (now null) because the provider's observer is subscribed to it.
        queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] });
      }
    },
    [queryClient],
  );

  useEffect(() => {
    setUnauthenticatedHandler(() => {
      if (queryClient.getQueryData(SESSION_KEY)) setSession(null);
    });
    return () => setUnauthenticatedHandler(null);
  }, [queryClient, setSession]);

  const selectWorkspace = useCallback((id: string) => {
    setSelectedId(id);
    try {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, id);
    } catch {
      /* storage unavailable (private mode) — selection lasts for this tab only */
    }
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({
      session,
      isLoading: query.isPending,
      error: query.error,
      workspace,
      selectWorkspace,
      can: (permission) => (workspace ? can(workspace.role, permission) : false),
      setSession,
      refetch: () => void query.refetch(),
    }),
    [session, query, workspace, selectWorkspace, setSession],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider>');
  return ctx;
}

/** The active workspace for pages rendered inside the protected shell. */
export function useWorkspace(): WorkspaceSummaryDto {
  const { workspace } = useSession();
  if (!workspace) throw new Error('useWorkspace requires an active workspace');
  return workspace;
}
