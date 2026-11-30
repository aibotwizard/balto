// A closed-schema check that walks the schemas generated from api/openapi.yaml. The extension
// cannot compile a schema with eval, so this covers what the guard needs: types, enums,
// required fields, lengths and, above all, no field the contract does not name (article 12).
import { schemas } from '../../api/schemas.js';
const named = schemas.components.schemas;
function resolve(schema) {
    if (schema.$ref) {
        const name = schema.$ref.replace('#/components/schemas/', '');
        const target = named[name];
        if (!target)
            throw new Error(`Unknown schema ${schema.$ref}`);
        return resolve(target);
    }
    if (schema.allOf && schema.allOf.length === 1 && schema.allOf[0])
        return resolve(schema.allOf[0]);
    return schema;
}
/** The first problem with `value`, as "path: what is wrong", or null when it fits the schema. */
function check(value, raw, path) {
    const schema = resolve(raw);
    const at = path || 'the observation';
    if (value === null)
        return schema.nullable ? null : `${at}: must not be empty`;
    if (schema.enum && !schema.enum.includes(value))
        return `${at}: not an allowed value`;
    switch (schema.type) {
        case 'string':
            if (typeof value !== 'string')
                return `${at}: must be text`;
            if (schema.maxLength !== undefined && value.length > schema.maxLength)
                return `${at}: too long`;
            if (schema.minLength !== undefined && value.length < schema.minLength)
                return `${at}: too short`;
            if (schema.format === 'date-time' && Number.isNaN(Date.parse(value)))
                return `${at}: not a time`;
            return null;
        case 'integer':
            if (typeof value !== 'number' || !Number.isInteger(value))
                return `${at}: must be a whole number`;
            if (schema.minimum !== undefined && value < schema.minimum)
                return `${at}: too small`;
            return null;
        case 'number':
            return typeof value === 'number' ? null : `${at}: must be a number`;
        case 'boolean':
            return typeof value === 'boolean' ? null : `${at}: must be true or false`;
        case 'array': {
            if (!Array.isArray(value))
                return `${at}: must be a list`;
            if (schema.maxItems !== undefined && value.length > schema.maxItems)
                return `${at}: too many items`;
            for (let i = 0; i < value.length; i += 1) {
                const problem = schema.items ? check(value[i], schema.items, `${path}[${i}]`) : null;
                if (problem)
                    return problem;
            }
            return null;
        }
        case 'object': {
            if (typeof value !== 'object' || Array.isArray(value))
                return `${at}: must be an object`;
            const record = value;
            const properties = schema.properties ?? {};
            for (const key of Object.keys(record)) {
                const child = properties[key];
                if (!child) {
                    if (schema.additionalProperties === false || schema.additionalProperties === undefined) {
                        return `${path ? `${path}.` : ''}${key}: not part of the API`;
                    }
                    continue;
                }
                const problem = check(record[key], child, path ? `${path}.${key}` : key);
                if (problem)
                    return problem;
            }
            for (const key of schema.required ?? []) {
                if (!(key in record))
                    return `${path ? `${path}.` : ''}${key}: missing`;
            }
            return null;
        }
        default:
            return null;
    }
}
export function checkAgainstSchema(name, value) {
    const schema = named[name];
    if (!schema)
        throw new Error(`Unknown schema ${name}`);
    return check(value, schema, '');
}
