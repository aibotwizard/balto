// A small subset of JSON Schema, and its validator (architecture, section 3). The catalogue's input
// schemas are written in it, the bridge hands them to Claude Code as they are, and the gate checks
// every call's arguments against them (JA-05.2, step 1). Pure.

export type Schema =
  | { type: 'string'; description?: string; minLength?: number; maxLength?: number; pattern?: string; enum?: readonly string[] }
  | { type: 'integer' | 'number'; description?: string; minimum?: number; maximum?: number }
  | { type: 'boolean'; description?: string }
  | { type: 'array'; description?: string; items: Schema; minItems?: number; maxItems?: number }
  | { type: 'object'; description?: string; properties: Record<string, Schema>; required?: readonly string[]; additionalProperties: false | Schema; maxProperties?: number }
  /** One of several simple types; `null` among them lets the value be null. */
  | { type: readonly ('string' | 'integer' | 'number' | 'null')[]; description?: string; minimum?: number; maximum?: number; maxLength?: number; pattern?: string }
  /** Any JSON value: written as a schema with no type. */
  | { type?: undefined; description?: string };

/** Where the arguments do not fit, in words Claude can act on; null when they fit. */
export function check(schema: Schema, value: unknown, at = 'arguments'): string | null {
  if (schema.type === undefined) return null;
  if (Array.isArray(schema.type)) {
    const types = schema.type as readonly ('string' | 'integer' | 'number' | 'null')[];
    if (value === null) return types.includes('null') ? null : `${at} must not be null`;
    const tried = types.filter((t) => t !== 'null').map((t) => check({ ...schema, type: t } as Schema, value, at));
    return tried.some((wrong) => wrong === null) ? null : (tried[0] ?? `${at} has not the expected type`);
  }
  switch (schema.type) {
    case 'string': {
      if (typeof value !== 'string') return `${at} must be a string`;
      if (schema.minLength !== undefined && value.length < schema.minLength) return `${at} must have at least ${schema.minLength} characters`;
      if (schema.maxLength !== undefined && value.length > schema.maxLength) return `${at} must have at most ${schema.maxLength} characters`;
      if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) return `${at} has not the expected form`;
      if (schema.enum && !schema.enum.includes(value)) return `${at} must be one of ${schema.enum.join(', ')}`;
      return null;
    }
    case 'integer':
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value) || (schema.type === 'integer' && !Number.isInteger(value))) return `${at} must be ${schema.type === 'integer' ? 'an integer' : 'a number'}`;
      if (schema.minimum !== undefined && value < schema.minimum) return `${at} must be at least ${schema.minimum}`;
      if (schema.maximum !== undefined && value > schema.maximum) return `${at} must be at most ${schema.maximum}`;
      return null;
    }
    case 'boolean':
      return typeof value === 'boolean' ? null : `${at} must be true or false`;
    case 'array': {
      if (!Array.isArray(value)) return `${at} must be a list`;
      if (schema.minItems !== undefined && value.length < schema.minItems) return `${at} must have at least ${schema.minItems} items`;
      if (schema.maxItems !== undefined && value.length > schema.maxItems) return `${at} must have at most ${schema.maxItems} items`;
      for (const [i, item] of value.entries()) {
        const wrong = check(schema.items, item, `${at}[${i}]`);
        if (wrong) return wrong;
      }
      return null;
    }
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return `${at} must be an object`;
      const o = value as Record<string, unknown>;
      const keys = Object.keys(o);
      if (schema.maxProperties !== undefined && keys.length > schema.maxProperties) return `${at} must have at most ${schema.maxProperties} properties`;
      for (const name of schema.required ?? []) if (!(name in o) || o[name] === undefined) return `${at}.${name} is required`;
      for (const key of keys) {
        const inner = Object.prototype.hasOwnProperty.call(schema.properties, key) ? schema.properties[key] : schema.additionalProperties || null;
        if (!inner) return `${at}.${key} is not known`;
        const wrong = check(inner, o[key], `${at}.${key}`);
        if (wrong) return wrong;
      }
      return null;
    }
  }
  return `${at} has a schema Jura does not know`;
}
