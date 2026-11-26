// Firebase Authentication checks who a person is: Google, Microsoft, or a sign-in link it emails itself.
// The web app hands Balto the ID token Firebase gave it; here it is checked against Google's keys.
// Balto keeps nothing of it: no password, no code, no token (constitution article 15).
import { getAuth } from 'firebase-admin/auth';
import type { IdentityVerifier, IdentityWebConfig, VerifiedIdentity } from '../../core/ports';

export class FirebaseIdentity implements IdentityVerifier {
  readonly kind = 'firebase' as const;

  /** `webConfig`: what the web app needs to open Firebase's sign-in. None of it is a secret. */
  constructor(
    readonly webConfig: IdentityWebConfig,
    readonly microsoftTenant: string | null = null,
  ) {}

  async verify(proof: string): Promise<VerifiedIdentity | null> {
    try {
      const token = await getAuth().verifyIdToken(proof);
      if (!token.email) return null;
      const provider = token.firebase?.sign_in_provider === 'microsoft.com' ? 'microsoft' : 'other';
      return { email: token.email, emailVerified: token.email_verified === true, signedInAt: new Date(token.auth_time * 1000), provider };
    } catch {
      return null; // forged, expired, or issued for another project
    }
  }
}

/**
 * The configured Microsoft Entra tenant, or null when Microsoft sign-in is not set up. Microsoft's
 * shared endpoints ("common", "organizations", "consumers") sign in people from any directory,
 * which would let a stranger's directory vouch for any address: they are refused.
 */
export function microsoftTenantOf(value: string): string | null {
  const tenant = value.trim().toLowerCase();
  if (tenant === '') return null;
  if (['common', 'organizations', 'consumers'].includes(tenant)) throw new Error('BALTO_MICROSOFT_TENANT must name one tenant: its ID or its domain.');
  if (!/^[a-z0-9][a-z0-9.-]*$/.test(tenant)) throw new Error('BALTO_MICROSOFT_TENANT is not a tenant ID or a domain.');
  return tenant;
}
