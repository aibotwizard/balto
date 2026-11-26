import { describe, expect, it } from 'vitest';
import { microsoftTenantOf } from './firebase';

describe('microsoftTenantOf', () => {
  it('UC-02 A7: an empty setting means Microsoft sign-in is not set up', () => {
    expect(microsoftTenantOf('')).toBeNull();
    expect(microsoftTenantOf('  ')).toBeNull();
  });

  it('UC-02 A7: one tenant is named by its ID or its domain', () => {
    expect(microsoftTenantOf(' 8EAEF023-2b34-4da1-9baa-8bc8c9d6a490 ')).toBe('8eaef023-2b34-4da1-9baa-8bc8c9d6a490');
    expect(microsoftTenantOf('company.onmicrosoft.com')).toBe('company.onmicrosoft.com');
  });

  it("UC-02 A7: Microsoft's shared tenants are refused, because any directory could then vouch for any address", () => {
    for (const shared of ['common', 'organizations', 'consumers', 'Common']) expect(() => microsoftTenantOf(shared)).toThrow();
    expect(() => microsoftTenantOf('not a tenant')).toThrow();
  });
});
