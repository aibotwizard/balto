import { describe, expect, it } from 'vitest';
import schemas from './generated/schemas.json';

type Schema = { type?: string; properties?: Record<string, Schema>; additionalProperties?: unknown; items?: Schema; allOf?: Schema[] };

function objects(schema: Schema, path: string, found: [string, Schema][] = []): [string, Schema][] {
  if (schema.type === 'object' || schema.properties) found.push([path, schema]);
  for (const [name, child] of Object.entries(schema.properties ?? {})) objects(child, `${path}.${name}`, found);
  if (schema.items) objects(schema.items, `${path}[]`, found);
  for (const part of schema.allOf ?? []) objects(part, path, found);
  return found;
}

const all = Object.entries(schemas.components.schemas as Record<string, Schema>).flatMap(([name, schema]) => objects(schema, name));

// Constitution article 12: the contract has no field for a diff, a description or a comment,
// and refuses unknown fields.
describe('API contract', () => {
  it('every object schema is closed', () => {
    expect(all.length).toBeGreaterThan(40);
    for (const [path, schema] of all) expect(schema.additionalProperties, path).toBe(false);
  });

  it('no schema has a field that could carry source code or free text from GitLab', () => {
    const forbidden = /^(diff|patch|description|body|content|contents|comment|comments|note|notes|text|source)$/i;
    for (const [path, schema] of all) {
      for (const name of Object.keys(schema.properties ?? {})) expect(forbidden.test(name), `${path}.${name}`).toBe(false);
    }
  });

  it('an observation carries AI findings as counts only', () => {
    const findings = (schemas.components.schemas.MrObservation.properties.aiFindings as Schema).properties ?? {};
    for (const [name, schema] of Object.entries(findings)) expect(schema.type, name).toBe('integer');
  });
});
