import { hash, verify, type Algorithm } from '@node-rs/argon2';

/** `Algorithm.Argon2id` (a const enum, which isolated-module builds cannot inline). */
const ARGON2ID = 2 as Algorithm;

/**
 * Argon2id with OWASP-recommended parameters (19 MiB memory, 2 iterations, 1 lane).
 * The encoded hash embeds its own parameters, so they can be raised later without
 * invalidating existing hashes.
 */
const OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

/**
 * A real Argon2id hash of a random value. When an email is unknown we still verify against
 * this, so sign-in takes the same time whether or not the account exists.
 */
let dummyHashPromise: Promise<string> | undefined;
export function dummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword(`dummy-${Math.random()}-${Date.now()}`);
  return dummyHashPromise;
}
