import { ApiError } from './api';

/** A user-facing message for any thrown value. API errors carry a safe server message; anything else is generic. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Please try again.';
}
