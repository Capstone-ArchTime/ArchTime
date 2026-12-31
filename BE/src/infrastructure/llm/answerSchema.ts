/** Limits on size and value that some providers refuse in a schema. Without them it still fixes the keys, types and allowed words. */
const LIMITS = new Set(['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'pattern']);

export function withoutLimits(schema: Record<string, unknown>): Record<string, unknown> {
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(strip);
    if (!node || typeof node !== 'object') return node;
    return Object.fromEntries(Object.entries(node).flatMap(([key, value]) => {
      // Under `properties` the keys are the answer's own names, not keywords.
      if (key === 'properties' && value && typeof value === 'object') return [[key, Object.fromEntries(Object.entries(value).map(([name, s]) => [name, strip(s)]))]];
      return LIMITS.has(key) ? [] : [[key, strip(value)]];
    }));
  };
  return strip(schema) as Record<string, unknown>;
}
