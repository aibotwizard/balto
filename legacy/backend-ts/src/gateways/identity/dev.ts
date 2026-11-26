// A stand-in for Firebase Authentication on a local run, in the emulator and in tests: it takes
// the address at its word. createApp refuses to start with it outside those (UC-02).
import type { IdentityVerifier, VerifiedIdentity } from '../../core/ports';

const PREFIX = 'dev:';

/**
 * The proof the stand-in accepts: `dev:<address>`, then `|unverified`, `|microsoft` or `|at=<moment>` for tests.
 * `|microsoft` stands for a Microsoft work account, which Firebase does not mark as verified.
 */
export function devProof(email: string, options: { verified?: boolean; at?: Date; microsoft?: boolean } = {}): string {
  return `${PREFIX}${email}${options.verified === false ? '|unverified' : ''}${options.microsoft ? '|microsoft' : ''}${options.at ? `|at=${options.at.toISOString()}` : ''}`;
}

export class DevIdentity implements IdentityVerifier {
  readonly kind = 'dev' as const;
  readonly webConfig = null;
  readonly microsoftTenant = null;

  constructor(private readonly now: () => Date) {}

  async verify(proof: string): Promise<VerifiedIdentity | null> {
    if (!proof.startsWith(PREFIX)) return null;
    const [email = '', ...marks] = proof.slice(PREFIX.length).split('|');
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) return null;
    const at = marks.find((m) => m.startsWith('at='))?.slice(3);
    const signedInAt = at ? new Date(at) : this.now();
    if (Number.isNaN(signedInAt.getTime())) return null;
    const microsoft = marks.includes('microsoft');
    return { email, emailVerified: !microsoft && !marks.includes('unverified'), signedInAt, provider: microsoft ? 'microsoft' : 'other' };
  }
}
