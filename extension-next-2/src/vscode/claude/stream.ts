// Claude Code's own output, "claude -p --output-format stream-json", as the events of a
// conversation (claude-tab.md, section 4). Pure. It passes on Claude's words, the names of the tools
// it used and what ended the turn; never what Claude thought and never what a tool returned.
import type { EventBody } from '../../claude/protocol';

type Draft = Exclude<EventBody, { kind: 'prompt' }>;
type Json = Record<string, unknown>;

const ABOUT_MAX = 120;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** What a tool was used on: a file, seen from the workspace, or the first line of a command. */
export function aboutOf(input: unknown, cwd: string): string {
  if (!isObject(input)) return '';
  const path = text(input.file_path) || text(input.notebook_path) || text(input.path);
  const root = cwd.endsWith('/') ? cwd : `${cwd}/`;
  const about = path ? (path.startsWith(root) ? path.slice(root.length) : path) : text(input.command) || text(input.pattern) || text(input.url) || text(input.query) || text(input.description);
  const line = about.split('\n')[0]?.trim() ?? '';
  return line.length > ABOUT_MAX ? `${line.slice(0, ABOUT_MAX - 1)}…` : line;
}

/** One mapper for one turn: it is given every line Claude Code prints, in order. */
export function createMapper(cwd: string): (line: string) => Draft[] {
  /** Pieces of the answer came by themselves: the whole message that follows repeats them. */
  let pieces = false;
  return (line) => {
    let o: unknown;
    try {
      o = JSON.parse(line);
    } catch {
      return [];
    }
    if (!isObject(o)) return [];
    // What a subagent writes and does is inside a tool of the conversation.
    if (o.parent_tool_use_id) return [];
    if (o.type === 'stream_event' && isObject(o.event)) {
      const delta = o.event.delta;
      if (o.event.type !== 'content_block_delta' || !isObject(delta) || delta.type !== 'text_delta' || !text(delta.text)) return [];
      pieces = true;
      return [{ kind: 'text', text: text(delta.text) }];
    }
    if (o.type === 'assistant' && isObject(o.message) && Array.isArray(o.message.content)) {
      const out: Draft[] = [];
      for (const block of o.message.content) {
        if (!isObject(block)) continue;
        if (block.type === 'text' && !pieces && text(block.text)) out.push({ kind: 'text', text: text(block.text) });
        if (block.type === 'tool_use') out.push({ kind: 'tool', name: text(block.name), about: aboutOf(block.input, cwd) });
      }
      pieces = false;
      return out;
    }
    if (o.type === 'result') {
      const denials = Array.isArray(o.permission_denials) ? o.permission_denials.filter(isObject) : [];
      const denied: Draft[] = denials.map((d) => ({ kind: 'denied', name: text(d.tool_name), about: aboutOf(d.tool_input, cwd) }));
      const failed = o.is_error === true || (typeof o.subtype === 'string' && o.subtype !== 'success');
      return [...denied, { kind: 'done', outcome: failed ? 'failed' : 'ok', error: failed ? text(o.result) || `Claude Code stopped: ${text(o.subtype) || 'no reason given'}.` : null }];
    }
    return [];
  };
}
