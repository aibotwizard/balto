// Validates request bodies against the schemas of api/openapi.yaml. The contract is the one
// source of the closed schema: an unknown field is refused, so no diff, description or comment
// can be sent along by mistake (constitution article 12).
import Ajv, { type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import { Refused } from '../core/ports';
import schemas from './generated/schemas.json';
import type { components } from './generated/api';

export type Schemas = components['schemas'];

const ajv = new Ajv({ strict: false, allErrors: false });
addFormats(ajv);
ajv.addSchema(schemas);
const compiled = new Map<string, ValidateFunction>();

export function parseBody<K extends keyof Schemas>(name: K, body: unknown): Schemas[K] {
  let validate = compiled.get(name);
  if (!validate) {
    validate = ajv.compile({ $ref: `balto#/components/schemas/${name}` });
    compiled.set(name, validate);
  }
  if (validate(body)) return body as Schemas[K];
  const error = validate.errors?.[0];
  const where = error?.instancePath.replace(/^\//, '').replace(/\//g, '.') ?? '';
  if (error?.keyword === 'additionalProperties') {
    const unknown = String((error.params as { additionalProperty?: string }).additionalProperty);
    const field = where ? `${where}.${unknown}` : unknown;
    throw new Refused(400, 'unknown_field', `The field "${field}" is not part of the API. Balto accepts MR metadata only.`, { field });
  }
  throw new Refused(400, 'invalid_request', `${where || 'The request'} ${error?.message ?? 'is not valid'}.`, where ? { field: where } : {});
}
