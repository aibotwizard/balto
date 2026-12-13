// The bridge's MCP endpoint (architecture, section 4): JSON-RPC 2.0 over HTTP POST, for Claude Code
// only. It answers with the tools of the turn's offer, and holds a tool call until the browser
// answers it. It knows no Jira address and no credential (JR-1).
import { operation } from '../shared/catalogue';
import type { CallResult } from '../shared/protocol';
import type { Conversation } from './conversation';

export type McpResponse = { status: number; body?: unknown; stream?: Promise<unknown> };

const PROTOCOL = /^\d{4}-\d{2}-\d{2}$/;
const LATEST = '2025-06-18';
type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

const reply = (id: unknown, result: unknown): McpResponse => ({ status: 200, body: { jsonrpc: '2.0', id, result } });
const error = (id: unknown, code: number, message: string): McpResponse => ({ status: 200, body: { jsonrpc: '2.0', id: id ?? null, error: { code, message } } });

/** A call's result as Claude Code reads it. */
export function toolResult(result: CallResult): unknown {
  return result.ok
    ? { content: [{ type: 'text', text: typeof result.value === 'string' ? result.value : JSON.stringify(result.value, null, 1) }], isError: false }
    : { content: [{ type: 'text', text: `Refused (${result.error}): ${result.say}` }], isError: true };
}

/** One message to the endpoint, from the conversation whose turn holds its token. */
export function handleMcp(conversation: Conversation, body: string): McpResponse {
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return { status: 400, body: { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } } };
  }
  if (!isObject(message) || message.jsonrpc !== '2.0') return { status: 400, body: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } } };
  // A response or a notification from the client: taken, nothing to answer.
  if (typeof message.method !== 'string' || message.id === undefined) return { status: 202 };
  const id = message.id;
  const params = isObject(message.params) ? message.params : {};
  const turn = conversation.current();
  if (!turn) return error(id, -32000, 'This turn has ended.');
  switch (message.method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' && PROTOCOL.test(params.protocolVersion) ? params.protocolVersion : LATEST;
      return reply(id, { protocolVersion: asked, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'jura', version: '1' } });
    }
    case 'ping':
      return reply(id, {});
    case 'tools/list':
      return reply(id, {
        tools: turn.offer.map((tool) => {
          const op = operation(tool)!;
          return { name: op.tool, description: op.description, inputSchema: op.input };
        }),
      });
    case 'tools/call': {
      const name = typeof params.name === 'string' ? params.name : '';
      // A tool not offered is answered here, without the browser: it is not in this turn at all.
      if (!turn.offer.includes(name)) return reply(id, toolResult({ ok: false, error: 'not_offered', say: `The tool ${name} is not offered in this turn.`, note: '' }));
      const args = params.arguments === undefined ? {} : params.arguments;
      return { status: 200, stream: conversation.call(name, args).then((result) => ({ jsonrpc: '2.0', id, result: toolResult(result) })) };
    }
    default:
      return error(id, -32601, 'Method not found');
  }
}
