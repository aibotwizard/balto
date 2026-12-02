import { describe, expect, it } from 'vitest';
import type { MrView } from '../engine/model';
import { pillText } from './pill';

const view = (over: Partial<MrView>): MrView => ({ key: 'a/b!1', projectPath: 'a/b', iid: 1, title: 'T', webUrl: 'x', sourceBranch: 'f', targetBranch: 'main', author: { username: 'sam', name: 'Sam Keller', member: true, usesBalto: true }, byAgent: false, ticket: null, pipeline: 'success', draft: false, urgent: false, state: 'waiting_for_review', holders: [{ username: 'ana', name: 'Ana Rossi', member: true, usesBalto: true }], holderKind: 'reviewers', answeredBy: [], role: 'other', onMe: false, clock: { kind: 'left', minutes: 240 }, heldMinutes: 0, level: 'ok', commitment: null, round: 1, suggestion: null, snoozedUntil: null, dismissedAt: null, returned: false, links: { overview: 'x', changes: 'x/diffs', pipeline: null, ticket: null, projectMrs: 'x' }, readAt: 'x', actions: [], ...over });
const text = (v: MrView | null) => pillText({ view: v, me: 'teo', mode: 'team', tracked: true });

describe('The pill on the MR page (UX section 6)', () => {
  it('says whose move it is, in every state', () => {
    expect(text(view({ draft: true, state: 'draft' }))).toEqual({ text: 'Draft · no clock', late: false });
    expect(text(view({ state: 'automated_checks' }))).toEqual({ text: 'Pipeline holds it', late: false });
    expect(text(view({}))).toEqual({ text: 'Ana holds it · 4 h left', late: false });
    expect(text(view({ clock: { kind: 'late', minutes: 60 } }))).toEqual({ text: 'Ana holds it · 1 h past target', late: true });
    expect(text(view({ state: 'with_author', role: 'author', holderKind: 'author' }))).toEqual({ text: 'You hold it · answer the review', late: false });
    expect(text(view({ state: 'ready_to_merge', role: 'author' }))).toEqual({ text: 'You hold it · ready to merge', late: false });
    expect(text(view({ state: 'needs_reviewer', role: 'author' }))).toEqual({ text: 'Nobody holds it · Set one', late: false });
  });

  it('UC-31: a dismissed MR says so, and still whose move it is', () => {
    expect(text(view({ dismissedAt: '2026-11-23T08:00:00.000Z', actions: ['restore'] }))).toEqual({ text: 'Dismissed · Ana holds it', late: false });
    expect(text(view({ dismissedAt: '2026-11-23T08:00:00.000Z', onMe: true, clock: { kind: 'late', minutes: 60 } }))).toEqual({ text: 'Dismissed · you hold it', late: false });
  });

  it('a project the team does not track: nothing', () => {
    expect(text(null)).toBeNull();
  });
});
