import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { observation } from '../../../test/observation.js';
import { canonical, fingerprintOf } from './fingerprint.js';

describe('T0.24 AC1: the fingerprint for "still the same"', () => {
  it('UC-24 A8: gives the value the backend gives (shared vector in api/fixtures)', async () => {
    const vector = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', '..', 'api', 'fixtures', 'fingerprint-vector.json'), 'utf8'));
    expect(await fingerprintOf(vector.observation)).toBe(vector.fingerprint);
  });

  it('orders keys by code point, whatever the locale, and keeps array order', () => {
    expect(canonical({ b: 1, a: [2, 1], B: 'ä' })).toBe('{"B":"ä","a":[2,1],"b":1}');
  });

  it('how an MR was read does not count; what was seen does', async () => {
    const base = await fingerprintOf(observation());
    expect(await fingerprintOf(observation({ trigger: 'background', readerVersion: 'rest-2', gitlabVersion: '19.0' }))).toBe(base);
    expect(await fingerprintOf(observation({ pipeline: 'failed' }))).not.toBe(base);
    expect(base).toMatch(/^[0-9a-f]{32}$/);
  });
});
