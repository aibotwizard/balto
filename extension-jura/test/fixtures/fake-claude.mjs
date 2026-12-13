#!/usr/bin/env node
// A stand-in for Claude Code in the tests. It is started as the bridge starts Claude Code, reads the
// prompt on its input, reads the MCP config the bridge wrote, and speaks MCP over HTTP to the bridge
// as the real one does (spike S3, 13 December 2026). It prints lines of the shape of
// "claude -p --output-format stream-json".
// The prompt decides what it does, line by line:
//   CALL <tool> <json>   calls mcp__jira__<tool> with those arguments, and says what came back
//   TOOLS                says which tools it was offered
//   PARALLEL             makes its calls at once, not one after the other
//   SLOW                 waits until it is stopped
//   CRASH                ends as Claude Code does without credentials
// Anything else is answered with "You said: …".
import { appendFileSync, readFileSync } from 'node:fs';

let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
prompt = prompt.trim();
const args = process.argv.slice(2);
const at = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const session = at('--resume') ?? at('--session-id');
const print = (line) => process.stdout.write(`${JSON.stringify({ ...line, session_id: session, parent_tool_use_id: null })}\n`);
const piece = (text) => print({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } });
const result = (text) => print({ type: 'result', subtype: 'success', is_error: false, result: text, permission_denials: [] });
let mcpConfig = null;
try {
  mcpConfig = JSON.parse(readFileSync(at('--mcp-config'), 'utf8'));
} catch {
  mcpConfig = null;
}
if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify({ args, cwd: process.cwd(), prompt, mcp: mcpConfig, nested: process.env.CLAUDECODE ?? null, toolTimeout: process.env.MCP_TOOL_TIMEOUT ?? null })}\n`);

print({ type: 'system', subtype: 'init', cwd: process.cwd(), model: 'fake', tools: [] });
if (prompt.includes('CRASH')) {
  process.stderr.write('Warning: something harmless\nCould not load credentials from any providers\n');
  process.exit(1);
}
if (prompt.includes('SLOW')) {
  piece('Working');
  process.on('SIGINT', () => process.exit(130));
  setInterval(() => undefined, 1000);
} else {
  const server = mcpConfig?.mcpServers?.jira;
  let n = 0;
  /** One JSON-RPC message; the answer as JSON, or from a stream. */
  const rpc = async (method, params, notify = false) => {
    const body = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++n, method, params };
    const response = await fetch(server.url, { method: 'POST', headers: { ...server.headers, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) });
    if (notify) return null;
    const text = await response.text();
    if ((response.headers.get('content-type') ?? '').includes('text/event-stream')) {
      const data = text.split('\n').filter((l) => l.startsWith('data: ')).pop();
      return data ? JSON.parse(data.slice(6)) : null;
    }
    return JSON.parse(text);
  };
  const said = [];
  if (server && /^(CALL |TOOLS$)/m.test(prompt)) {
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake-claude', version: '1' } });
    await rpc('notifications/initialized', {}, true);
    const listed = await rpc('tools/list', {});
    const tools = (listed?.result?.tools ?? []).map((t) => t.name);
    const one = async (tool, json) => {
      print({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: `toolu_${n}`, name: `mcp__jira__${tool}`, input: JSON.parse(json) }] } });
      let answer;
      // As the real one does when told so: the same call again, while the user decides.
      for (let tries = 0; tries < 50; tries += 1) {
        answer = await rpc('tools/call', { name: tool, arguments: JSON.parse(json) });
        if (!answer?.result?.content?.[0]?.text?.startsWith('Refused (still_waiting)')) break;
      }
      const text = answer?.result?.content?.[0]?.text ?? JSON.stringify(answer?.error ?? null);
      return `${tool}${answer?.result?.isError ? ' refused' : ''}: ${text.replace(/\s+/g, ' ').slice(0, 400)}`;
    };
    const lines = prompt.split('\n').map((l) => l.trim());
    if (lines.includes('TOOLS')) said.push(`Tools: ${tools.join(', ')}`);
    const wanted = lines.map((l) => /^CALL (\w+) (.*)$/.exec(l)).filter(Boolean);
    // PARALLEL: the calls at once, as Claude does when it uses several tools in one message.
    if (lines.includes('PARALLEL')) said.push(...(await Promise.all(wanted.map(([, tool, json]) => one(tool, json)))));
    else for (const [, tool, json] of wanted) said.push(await one(tool, json));
  }
  const words = said.length ? said.join('\n') : `You said: ${prompt}`;
  piece(words.slice(0, 5));
  await new Promise((resolve) => setTimeout(resolve, 10));
  piece(words.slice(5));
  print({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: words }] } });
  result(words);
}
