import { CSRF_HEADER, CSRF_HEADER_VALUE, WORKSPACE_HEADER, type ApiErrorBody, type ErrorCode } from '@nexus/shared';

/** Base URL of the API. Defaults to the same-origin path served by the Vite proxy / reverse proxy. */
export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '/api/v1';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode | 'NETWORK_ERROR',
    message: string,
    public readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The workspace every scoped request targets. Kept in a module variable so hooks stay simple. */
let currentWorkspaceId: string | null = null;
export function setApiWorkspace(id: string | null) {
  currentWorkspaceId = id;
}

/** Called once per 401 so the session layer can clear its cache and redirect to sign-in. */
let onUnauthenticated: (() => void) | null = null;
export function setUnauthenticatedHandler(handler: (() => void) | null) {
  onUnauthenticated = handler;
}

export type Query = Record<string, string | number | boolean | string[] | undefined | null>;

export function toSearchParams(query: Query = {}): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length) params.set(key, value.join(','));
    } else {
      params.set(key, String(value));
    }
  }
  return params;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Query;
  body?: unknown;
  /** Send without the workspace header (user-level endpoints). */
  unscoped?: boolean;
  signal?: AbortSignal;
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  const { method = 'GET', query, body, unscoped, signal } = options;
  const headers: Record<string, string> = { [CSRF_HEADER]: CSRF_HEADER_VALUE };
  if (!unscoped && currentWorkspaceId) headers[WORKSPACE_HEADER] = currentWorkspaceId;

  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const qs = toSearchParams(query).toString();
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}${qs ? `?${qs}` : ''}`, {
      method,
      headers,
      body: payload,
      credentials: 'include',
      signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Check your connection and try again.');
  }

  if (!response.ok) {
    let body: ApiErrorBody | undefined;
    try {
      body = (await response.json()) as ApiErrorBody;
    } catch {
      /* non-JSON error (e.g. proxy failure) */
    }
    if (response.status === 401 && onUnauthenticated && !path.startsWith('/auth/login')) onUnauthenticated();
    throw new ApiError(
      response.status,
      body?.error.code ?? 'INTERNAL_ERROR',
      body?.error.message ?? 'Something went wrong. Please try again.',
      body?.error.fieldErrors,
    );
  }
  return response;
}

/** JSON request that unwraps the `{ data }` envelope. */
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await send(path, options);
  if (response.status === 204) return undefined as T;
  const json = (await response.json()) as { data: T };
  return json.data;
}

/** Downloads a file endpoint, honouring the server-provided filename. */
export async function downloadFile(path: string, query?: Query, fallbackName = 'download.csv'): Promise<string> {
  const response = await send(path, { query });
  const disposition = response.headers.get('content-disposition') ?? '';
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName;
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

/**
 * Multipart upload with progress reporting. Uses XMLHttpRequest because fetch cannot report
 * upload progress. Resolves with the unwrapped `data` payload.
 */
export function uploadWithProgress<T>(
  path: string,
  form: FormData,
  onProgress: (fraction: number) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE}${path}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader(CSRF_HEADER, CSRF_HEADER_VALUE);
    if (currentWorkspaceId) xhr.setRequestHeader(WORKSPACE_HEADER, currentWorkspaceId);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onerror = () =>
      reject(new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Check your connection and try again.'));
    xhr.onload = () => {
      let body: unknown;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = undefined;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve((body as { data: T }).data);
        return;
      }
      if (xhr.status === 401 && onUnauthenticated) onUnauthenticated();
      const err = (body as ApiErrorBody | undefined)?.error;
      reject(
        new ApiError(
          xhr.status,
          err?.code ?? 'INTERNAL_ERROR',
          err?.message ?? 'Upload failed. Please try again.',
          err?.fieldErrors,
        ),
      );
    };
    xhr.send(form);
  });
}

/** Maps server field errors onto react-hook-form's setError. */
export function applyFieldErrors(
  error: unknown,
  setError: (name: never, error: { type: string; message: string }) => void,
): boolean {
  if (!(error instanceof ApiError) || !error.fieldErrors) return false;
  for (const [field, messages] of Object.entries(error.fieldErrors)) {
    setError(field as never, { type: 'server', message: messages[0] ?? 'Invalid value' });
  }
  return true;
}
