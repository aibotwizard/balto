// The lines are what Claude Code 2.1.330 printed for "claude -p --output-format stream-json
// --verbose --include-partial-messages" on 1 December 2026, cut to the fields that are read.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMapper } from './stream';

const lines = (name: string): string[] => readFileSync(join(__dirname, '..', '..', '..', 'test', 'fixtures', 'claude', name), 'utf8').split('\n').filter(Boolean);
const mapped = (all: string[], cwd = '/workspaces/app') => {
  const map = createMapper(cwd);
  return all.flatMap((line) => map(line));
};
const result = (over: Record<string, unknown>) => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', permission_denials: [], ...over });

describe('Claude Code\'s output as the events of a conversation (UC-37 step 3)', () => {
  it('UC-37: Claude\'s words arrive as they are written, and once', () => {
    expect(mapped(lines('answer.ndjson'))).toEqual([
      { kind: 'text', text: 'bridge works' },
      { kind: 'done', outcome: 'ok', error: null },
    ]);
  });

  it('UC-37: a Claude Code that prints no pieces gives the whole answer', () => {
    const whole = lines('answer.ndjson').filter((line) => !line.includes('"stream_event"'));
    expect(mapped(whole)).toEqual([
      { kind: 'text', text: 'bridge works' },
      { kind: 'done', outcome: 'ok', error: null },
    ]);
  });

  it('UC-37 A3: a tool is named with what it was used on, and a refusal is said at the end of the turn', () => {
    const events = mapped(lines('denied.ndjson'));
    expect(events[0]).toEqual({ kind: 'tool', name: 'Write', about: 'note.txt' });
    expect(events.filter((e) => e.kind === 'text').map((e) => e.text).join('')).toBe('I\'m not allowed to write note.txt — the write permission wasn\'t granted.');
    expect(events.slice(-2)).toEqual([
      { kind: 'denied', name: 'Write', about: 'note.txt' },
      { kind: 'done', outcome: 'ok', error: null },
    ]);
    // Neither what Claude thought nor what a tool returned is passed on.
    expect(events.map((e) => e.kind).filter((k) => !['tool', 'text', 'denied', 'done'].includes(k))).toEqual([]);
    expect(JSON.stringify(events)).not.toContain('requested permissions');
  });

  it('UC-37: a command is named by its first line, and a file outside the workspace by its whole path', () => {
    const tool = (name: string, input: Record<string, unknown>) => JSON.stringify({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: 't', name, input }] } });
    expect(mapped([tool('Bash', { command: `npm test\n${'x'.repeat(300)}` }), tool('Read', { file_path: '/etc/hosts' }), tool('Grep', { pattern: 'TODO' }), tool('Agent', { description: 'Find the callers', prompt: 'long' }), tool('TodoWrite', { todos: [] })])).toEqual([
      { kind: 'tool', name: 'Bash', about: 'npm test' },
      { kind: 'tool', name: 'Read', about: '/etc/hosts' },
      { kind: 'tool', name: 'Grep', about: 'TODO' },
      { kind: 'tool', name: 'Agent', about: 'Find the callers' },
      { kind: 'tool', name: 'TodoWrite', about: '' },
    ]);
    expect(mapped([tool('Bash', { command: 'y'.repeat(300) })])[0]).toEqual({ kind: 'tool', name: 'Bash', about: `${'y'.repeat(119)}…` });
  });

  it('UC-37: what a subagent writes is its own business: only the conversation\'s own words are shown', () => {
    const inner = JSON.stringify({ type: 'assistant', parent_tool_use_id: 'toolu_1', message: { content: [{ type: 'text', text: 'inner words' }, { type: 'tool_use', id: 't', name: 'Read', input: { file_path: '/workspaces/app/a.ts' } }] } });
    const piece = JSON.stringify({ type: 'stream_event', parent_tool_use_id: 'toolu_1', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'inner' } } });
    expect(mapped([inner, piece])).toEqual([]);
  });

  it('UC-37 E2: a turn that failed says why', () => {
    expect(mapped([result({ is_error: true, subtype: 'success', result: 'API Error: 403 The security token included in the request is expired' })])).toEqual([{ kind: 'done', outcome: 'failed', error: 'API Error: 403 The security token included in the request is expired' }]);
    expect(mapped([result({ is_error: true, subtype: 'error_max_turns', result: undefined })])).toEqual([{ kind: 'done', outcome: 'failed', error: 'Claude Code stopped: error_max_turns.' }]);
  });

  it('UC-37: a line that is not JSON, or of a kind that is not known, is passed over', () => {
    expect(mapped(['', 'not json', '[]', 'null', '{"type":"something_new","text":"x"}', '{"type":"assistant"}', '{"type":"stream_event"}', '{"type":"assistant","message":{"content":"text"}}'])).toEqual([]);
  });
});
