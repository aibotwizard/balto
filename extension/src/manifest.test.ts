import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BALTO_URL, EXTENSION_VERSION } from './config.js';

const manifest = JSON.parse(readFileSync(join(__dirname, '..', 'manifest.json'), 'utf8')) as {
  version: string;
  host_permissions: string[];
  optional_host_permissions: string[];
  permissions: string[];
  content_scripts?: unknown;
};

describe('T0.21 AC1: the manifest', () => {
  it('UC-24 E5: asks for access to Balto\'s address only', () => {
    expect(manifest.host_permissions).toEqual([`${BALTO_URL}/*`]);
  });
  it('UC-01: holds no GitLab or Jira address; those are asked for at run time', () => {
    const text = JSON.stringify(manifest).toLowerCase();
    expect(text).not.toMatch(/gitlab\.|jira\.|atlassian/);
    expect(manifest.optional_host_permissions).toEqual(['https://*/*', 'http://*/*']);
    expect(manifest.content_scripts).toBeUndefined();
  });
  it('states the same version as the code', () => {
    expect(manifest.version).toBe(EXTENSION_VERSION);
  });
});
