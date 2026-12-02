#!/usr/bin/env node
// A stand-in for Claude Code in the tests: it reads the prompt as "claude -p" does and prints
// lines of the same shape (see answer.ndjson, recorded from the real one). The prompt decides
// what it does: SLOW waits to be stopped, CRASH ends as Claude Code does without credentials,
// WRITE asks for a tool that is not allowed. Anything else is answered with how it was started.
import { appendFileSync } from 'node:fs';

let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
prompt = prompt.trim();
const args = process.argv.slice(2);
const session = args[args.indexOf('--resume') + 1 || args.indexOf('--session-id') + 1];
const print = (line) => process.stdout.write(`${JSON.stringify({ ...line, session_id: session, parent_tool_use_id: null })}\n`);
const piece = (text) => print({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } });
const whole = (content) => print({ type: 'assistant', message: { role: 'assistant', content } });
const result = (text, denials = []) => print({ type: 'result', subtype: 'success', is_error: false, result: text, permission_denials: denials });
if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify({ args, cwd: process.cwd(), prompt, nested: process.env.CLAUDECODE ?? null, region: process.env.AWS_REGION ?? null })}\n`);

print({ type: 'system', subtype: 'init', cwd: process.cwd(), model: 'fake', permissionMode: 'default' });
if (prompt.includes('CRASH')) {
  process.stderr.write('Warning: something harmless\nCould not load credentials from any providers\n');
  process.exit(1);
} else if (prompt.includes('SLOW')) {
  piece('Working');
  process.on('SIGINT', () => process.exit(130));
  setInterval(() => undefined, 1000);
} else if (prompt.includes('WRITE')) {
  const input = { file_path: `${process.cwd()}/note.txt`, content: 'hi' };
  whole([{ type: 'tool_use', id: 'toolu_1', name: 'Write', input }]);
  piece('I was not allowed to write note.txt.');
  whole([{ type: 'text', text: 'I was not allowed to write note.txt.' }]);
  result('I was not allowed to write note.txt.', [{ tool_name: 'Write', tool_use_id: 'toolu_1', tool_input: input }]);
} else {
  const words = `You said: ${prompt}`;
  piece(words.slice(0, 5));
  await new Promise((resolve) => setTimeout(resolve, 20));
  piece(words.slice(5));
  whole([{ type: 'text', text: words }]);
  result(words);
}
