import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = __dirname;
const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.d.ts')).map((f) => join(src, f));
const text = (file: string) => readFileSync(file, 'utf8');
const rel = (file: string) => relative(src, file);

describe('Extension-next\'s structure (plan, section 1)', () => {
  it('rule 4: only the dispatcher shows a notification', () => {
    const callers = files.filter((f) => /notifications\.create\s*\(/.test(text(f))).map(rel);
    expect(callers).toEqual(['engine/dispatcher.ts']);
  });

  it('E1.1 AC2: the manifest asks for exactly the permissions of the plan and names no fixed host', () => {
    const manifest = JSON.parse(readFileSync(join(src, '..', 'manifest.json'), 'utf8')) as Record<string, unknown>;
    expect(manifest.permissions).toEqual(['storage', 'alarms', 'notifications', 'sidePanel', 'scripting', 'activeTab']);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.content_scripts).toBeUndefined();
    expect(manifest.optional_host_permissions).toEqual(['https://*/*', 'http://*/*']);
  });

  it('E3.4 AC4: nothing that runs on an alarm can change GitLab', () => {
    const writers = /setReviewers|commitFile|createProject|createBranch|updateMyFile|updateTeamFile|createSpace/;
    for (const name of ['engine/sync.ts', 'engine/dispatcher.ts', 'engine/badge.ts', 'engine/board.ts', 'engine/evaluate.ts']) {
      expect(writers.test(text(join(src, name))), name).toBe(false);
    }
    const alarm = /onAlarm\.addListener\(([\s\S]*?)\n\}\);/.exec(text(join(src, 'engine/index.ts')))?.[1] ?? '';
    expect(alarm).toMatch(/syncMine|syncTeam|refreshSurfaces/);
    expect(alarm).not.toMatch(/handle\(|writer|setReviewers|act/);
  });

  it('rule 20: the token never reaches a web page', () => {
    for (const file of files.filter((f) => rel(f).startsWith('content/') || rel(f).startsWith('ui/'))) expect(/\.token\b|PRIVATE-TOKEN/.test(text(file)), rel(file)).toBe(false);
  });

  it('rule 21: no GitLab or Jira address is written in the code', () => {
    for (const file of files) expect(/https?:\/\/(gitlab|jira)\.[a-z]/i.test(text(file)), rel(file)).toBe(false);
  });
});
