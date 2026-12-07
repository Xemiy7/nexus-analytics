import type { ZodTypeAny, output } from 'zod';
import { badRequest, zodFieldErrors } from './errors';

/** Parses untrusted input with a Zod schema, throwing a 400 with field errors on failure. */
export function parse<S extends ZodTypeAny>(
  schema: S,
  input: unknown,
  message = 'Some fields are invalid.',
): output<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw badRequest(message, zodFieldErrors(result.error));
  return result.data;
}
