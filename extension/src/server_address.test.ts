import { describe, expect, it } from 'vitest';
import { normaliseServerAddress, serverPattern } from './server_address.js';

const base = (input: string) => {
  const answer = normaliseServerAddress(input);
  return answer.ok ? answer.base : null;
};

describe('ROADMAP R13: Balto\'s address, tidied like the GitLab address', () => {
  it('keeps scheme, host, port and sub-path, with no trailing slash', () => {
    expect(base('https://balto.company.internal')).toBe('https://balto.company.internal');
    expect(base('https://balto.company.internal/')).toBe('https://balto.company.internal');
    expect(base('  HTTPS://Balto.Company.Internal:8443/tools/balto//  ')).toBe('https://balto.company.internal:8443/tools/balto');
    expect(base('https://balto.company.internal:443')).toBe('https://balto.company.internal');
    expect(base('http://127.0.0.1:5005/')).toBe('http://127.0.0.1:5005');
  });

  it('spellings of the same address give the same address', () => {
    const spellings = ['https://balto.company.internal', 'https://BALTO.company.internal/', 'balto.company.internal', 'https://balto.company.internal:443//'];
    expect(new Set(spellings.map(base))).toEqual(new Set(['https://balto.company.internal']));
  });

  it('an address typed without a scheme means https', () => {
    expect(normaliseServerAddress('balto.company.internal')).toEqual({ ok: true, base: 'https://balto.company.internal', unprotected: false });
  });

  it('refuses what is not an address of a Balto server', () => {
    for (const input of ['', '   ', 'ftp://balto.company.internal', 'https://', 'https://user:secret@balto.company.internal', 'javascript:alert(1)', 'https://bal to.test']) {
      expect(normaliseServerAddress(input)).toMatchObject({ ok: false });
    }
  });

  it('refuses a page with a query or a fragment, and says to type the address alone', () => {
    expect(normaliseServerAddress('https://balto.company.internal/queue?project=1')).toMatchObject({ ok: false, message: expect.stringContaining('without a page') });
    expect(normaliseServerAddress('https://balto.company.internal/#/queue')).toMatchObject({ ok: false, message: expect.stringContaining('without a page') });
  });

  it('UC-01 E4 for Balto: http:// is unprotected, except to this computer', () => {
    expect(normaliseServerAddress('http://balto.lan')).toEqual({ ok: true, base: 'http://balto.lan', unprotected: true });
    expect(normaliseServerAddress('http://10.0.0.4:8080')).toMatchObject({ ok: true, unprotected: true });
    expect(normaliseServerAddress('https://balto.lan')).toMatchObject({ ok: true, unprotected: false });
    for (const local of ['http://localhost:5005', 'http://127.0.0.1:5005', 'http://[::1]:5005']) {
      expect(normaliseServerAddress(local)).toMatchObject({ ok: true, unprotected: false });
    }
    // A name that only starts like this computer is not this computer.
    expect(normaliseServerAddress('http://localhost.evil.test')).toMatchObject({ ok: true, unprotected: true });
  });

  it('Chrome is asked for exactly the address and what lies below it', () => {
    expect(serverPattern('https://balto.company.internal/tools/balto')).toBe('https://balto.company.internal/tools/balto/*');
  });
});
