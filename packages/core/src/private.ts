// Private data: fields marked `private: true` and collections marked
// `private`, which only editors read. The content server's public reads
// pass documents through here for anyone not signed in; islands use the
// same rule for the data they send to the browser.
import type { AnyBrick } from './brick.ts';
import type { AnyCollection } from './collection.ts';
import type { DocSummary } from './doc.ts';
import { defaultOf, fieldInfo, type Fields } from './fields.ts';
import type { ListOptions } from './store.ts';

/** Whether `key` is a `private: true` field of `schema`. */
export function isPrivateField(schema: Fields, key: string): boolean {
  const field = Object.hasOwn(schema, key) ? schema[key] : undefined;
  return field !== undefined && fieldInfo(field)?.private === true;
}

/** `data` with each private field of `schema` reset to its default (a copy; other keys are kept as they are). */
export function withoutPrivateFields(schema: Fields, data: Record<string, unknown>): Record<string, unknown> {
  const out = { ...data };
  for (const [key, field] of Object.entries(schema)) {
    if (fieldInfo(field)?.private) out[key] = defaultOf(field);
  }
  return out;
}

/** A document as the public may read it: private fields of the collection and of each entry's brick at their defaults. */
export function publicDoc<D extends DocSummary & { entries?: { brick: string; data: unknown }[] }>(
  collection: AnyCollection,
  bricks: readonly AnyBrick[],
  doc: D,
): D {
  const out: D = { ...doc, fields: withoutPrivateFields(collection.fields, doc.fields) };
  if (doc.entries) {
    out.entries = doc.entries.map((entry) => {
      const brick = bricks.find((b) => b.name === entry.brick);
      return brick && entry.data && typeof entry.data === 'object' ? { ...entry, data: withoutPrivateFields(brick.schema, entry.data as Record<string, unknown>) } : entry;
    });
  }
  return out;
}

/** Whether list options filter or sort by a private field, which would reveal its values. */
export function listsByPrivateField(collection: AnyCollection, options: ListOptions | null | undefined): boolean {
  if (!options) return false;
  const keys = [...Object.keys(options.where ?? {}), ...(options.sort ? [options.sort.field] : [])];
  return keys.some((key) => isPrivateField(collection.fields, key));
}
