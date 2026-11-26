import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTENSION_VERSION } from './config.js';

const manifest = JSON.parse(readFileSync(join(__dirname, '..', 'manifest.json'), 'utf8')) as {
  version: string;
  host_permissions?: string[];
  optional_host_permissions: string[];
  permissions: string[];
  content_scripts?: unknown;
};

describe('T0.21 AC1: the manifest', () => {
  it('ROADMAP R13, UC-24 E5: asks for access to no address up front, not even Balto\'s own', () => {
    expect(manifest.host_permissions ?? []).toEqual([]);
    expect(JSON.stringify(manifest)).not.toMatch(/balto-review|web\.app/);
  });
  it('UC-01, ROADMAP R13: holds no Balto, GitLab or Jira address; those are asked for at run time', () => {
    const text = JSON.stringify(manifest).toLowerCase();
    expect(text).not.toMatch(/gitlab\.|jira\.|atlassian/);
    expect(manifest.optional_host_permissions).toEqual(['https://*/*', 'http://*/*']);
    expect(manifest.content_scripts).toBeUndefined();
  });
  it('states the same version as the code', () => {
    expect(manifest.version).toBe(EXTENSION_VERSION);
  });
});
