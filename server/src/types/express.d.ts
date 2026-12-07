import type { Currency, Role } from '@nexus/shared';

declare global {
  namespace Express {
    interface Request {
      /** Set by `authenticate` for signed-in requests. */
      auth?: {
        sessionId: string;
        user: { id: string; name: string; email: string; createdAt: Date };
      };
      /** Set by `requireWorkspace` once membership has been verified. */
      workspace?: {
        id: string;
        name: string;
        currency: Currency;
        timezone: string;
        isDemo: boolean;
        role: Role;
        memberId: string;
      };
    }
  }
}

export {};
