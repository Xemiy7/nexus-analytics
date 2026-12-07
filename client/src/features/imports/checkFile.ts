import { IMPORT_LIMITS } from '@nexus/shared';

export const MAX_IMPORT_MB = IMPORT_LIMITS.maxFileBytes / 1024 / 1024;

/** Client-side pre-checks so obvious mistakes fail fast; the server re-validates everything. */
export function checkFile(file: File): string | null {
  if (!/\.csv$/i.test(file.name)) return 'Choose a .csv file.';
  if (file.size === 0) return 'The file is empty.';
  if (file.size > IMPORT_LIMITS.maxFileBytes) return `The file is larger than the ${MAX_IMPORT_MB} MB limit.`;
  return null;
}
