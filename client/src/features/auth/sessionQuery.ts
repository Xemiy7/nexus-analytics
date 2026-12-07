import type { SessionDto } from '@nexus/shared';
import { api, ApiError } from '../../lib/api';

export const SESSION_KEY = ['session'] as const;

/** Resolves to null (signed out) instead of throwing on 401. */
export async function fetchSession(): Promise<SessionDto | null> {
  try {
    return await api<SessionDto>('/auth/me', { unscoped: true });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}
