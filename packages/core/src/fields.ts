// Field helpers for brick and collection schemas. Each helper returns a Valibot schema that
// (1) validates the value, (2) fills in a default when the value is missing,
// and (3) carries a `FieldInfo` in its metadata so the admin panel can render
// a form widget for it. The set of kinds is deliberately closed and small.
import * as v from 'valibot';

import { assetInfo, type AssetKind } from './assets.ts';
import { isLink } from './link.ts';
import { isRichTextInput, plainText, RICH_TEXT_FORMATS, toRichText, type RichTextDoc, type RichTextFormat } from './rich-text.ts';

/** The form widget a field is edited with. */
export type FieldKind =
  | 'text'
  | 'textarea'
  | 'richText'
  | 'number'
  | 'boolean'
  | 'select'
  | 'url'
  | 'image'
  | 'file'
  | 'list'
  | 'object'
  | 'date'
  | 'reference';

/** UI description of a field, stored in its Valibot metadata under `mortar`. */
export interface FieldInfo {
  readonly kind: FieldKind;
  readonly label: string;
  readonly help?: string;
  readonly placeholder?: string;
  /** Text-like fields: the value must not be empty. */
  readonly required?: boolean;
  /** Text-like fields: maximum length. */
  readonly maxLength?: number;
  /** `select`: option value → option label. */
  readonly options?: Readonly<Record<string, string>>;
  /** `number`: input constraints. */
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  /** `list`: the field each item is edited with. */
  readonly item?: AnyField;
  /** `object`: the nested fields. */
  readonly fields?: Fields;
  /** `reference`: the name of the collection whose documents it points to. */
  readonly collection?: string;
  /** `richText`: the formatting editors can apply. */
  readonly formats?: readonly RichTextFormat[];
  /** `image` and `file`: the kinds of uploaded file it accepts. */
  readonly accept?: readonly AssetKind[];
  /** Kept out of the browser on public pages (see `Common.private`). */
  readonly private?: boolean;
}

/**
 * A Mortar field: a Valibot schema whose output is `T`. The input may be
 * missing (`undefined`), in which case the field's default is used.
 */
export type Field<T> = v.GenericSchema<T | undefined, T>;
// oxlint-disable-next-line typescript/no-explicit-any -- variance: any field fits.
export type AnyField = v.GenericSchema<any, any>;
/** A record of named fields: the `schema` of a brick or an `object` field. */
export type Fields = Readonly<Record<string, AnyField>>;
/** The data type described by a record of fields. */
export type InferFields<F extends Fields> = { -readonly [K in keyof F]: v.InferOutput<F[K]> };

interface Common<T> {
  /** Shown next to the input in the admin panel. */
  label: string;
  /** Optional help text shown under the input. */
  help?: string;
  /** Value used when the data has none (e.g. when a brick is added). */
  default?: T;
  /**
   * A brick field only the server reads, such as where a form's messages
   * go: an interactive brick's island (sent to the browser on a public
   * page) leaves it out, so its component sees the default there. The
   * admin and the brick's `action` still get the stored value.
   */
  private?: boolean;
}

/** Wraps `schema` with a default and attaches its UI description. */
function field<T>(schema: v.GenericSchema<T>, fallback: T | (() => T), info: FieldInfo, o: { private?: boolean }): Field<T> {
  const mortar = o.private ? { ...info, private: true } : info;
  return v.pipe(v.optional(schema, fallback as never), v.metadata({ mortar })) as unknown as Field<T>;
}

/** Copies plain data so mutable defaults (arrays, objects) are never shared. */
function fresh<T>(value: T): () => T {
  return () => structuredClone(value);
}

/** Reads the UI description from a field, or `undefined` for a non-Mortar schema. */
export function fieldInfo(schema: AnyField): FieldInfo | undefined {
  const meta = v.getMetadata(schema as never) as { mortar?: FieldInfo } | undefined;
  return meta?.mortar;
}

function stringSchema(o: { label: string; required?: boolean; maxLength?: number }): v.GenericSchema<string> {
  let s: v.GenericSchema<string> = v.string();
  if (o.required) s = v.pipe(s, v.nonEmpty(`${o.label} is required`));
  if (o.maxLength !== undefined) {
    s = v.pipe(s, v.maxLength(o.maxLength, `${o.label} must be at most ${o.maxLength} characters`));
  }
  return s;
}

interface TextOptions extends Common<string> {
  placeholder?: string;
  /** The value must not be empty. New entries start empty unless `default` is set. */
  required?: boolean;
  maxLength?: number;
}

function textInfo(kind: 'text' | 'textarea', o: TextOptions): FieldInfo {
  return { kind, label: o.label, help: o.help, placeholder: o.placeholder, required: o.required, maxLength: o.maxLength };
}

/** A single-line string. */
function text(o: TextOptions): Field<string> {
  return field(stringSchema(o), o.default ?? '', textInfo('text', o), o);
}

/** A multi-line plain-text string. */
function textarea(o: TextOptions): Field<string> {
  return field(stringSchema(o), o.default ?? '', textInfo('textarea', o), o);
}

/**
 * Formatted text: paragraphs, and as `formats` allow (all by default) bold,
 * italic, links, headings (h2, h3), bulleted and numbered lists, and
 * quotes. The admin edits it with a TipTap editor; it is stored as a small
 * JSON document (`RichTextDoc`) and rendered with `<RichText>`, which
 * builds elements, so stored text can't inject markup. A plain string
 * reads as paragraphs, so a `textarea` can become a `richText` with no
 * migration. Formatting outside `formats` and unsafe links are dropped.
 */
function richText(o: Common<RichTextDoc | string> & { required?: boolean; formats?: readonly RichTextFormat[] }): Field<RichTextDoc> {
  const formats = o.formats ?? RICH_TEXT_FORMATS;
  let s: v.GenericSchema<unknown, RichTextDoc> = v.pipe(
    v.custom<RichTextDoc | string>(isRichTextInput, `${o.label} must be rich text`),
    v.transform((value) => toRichText(value, formats)),
  );
  if (o.required) s = v.pipe(s, v.check((doc) => plainText(doc) !== '', `${o.label} is required`));
  const fallback = toRichText(o.default ?? '', formats);
  return field(s as v.GenericSchema<RichTextDoc>, fresh(fallback), { kind: 'richText', label: o.label, help: o.help, required: o.required, formats }, o);
}

/** A number, optionally bounded. Defaults to 0 clamped into [min, max]. */
function number(o: Common<number> & { min?: number; max?: number; step?: number }): Field<number> {
  let s: v.GenericSchema<number> = v.pipe(v.number(), v.finite(`${o.label} must be a number`));
  if (o.min !== undefined) s = v.pipe(s, v.minValue(o.min, `${o.label} must be at least ${o.min}`));
  if (o.max !== undefined) s = v.pipe(s, v.maxValue(o.max, `${o.label} must be at most ${o.max}`));
  const fallback = o.default ?? Math.min(Math.max(0, o.min ?? -Infinity), o.max ?? Infinity);
  return field(s, fallback, { kind: 'number', label: o.label, help: o.help, min: o.min, max: o.max, step: o.step }, o);
}

/** A true/false toggle. */
function boolean(o: Common<boolean>): Field<boolean> {
  return field(v.boolean(), o.default ?? false, { kind: 'boolean', label: o.label, help: o.help }, o);
}

const INTEGER_KEY = /^(0|[1-9]\d*)$/;

/**
 * One of a fixed set of values. `options` maps each value to its label, e.g.
 * `{ left: 'Left', center: 'Centre' }`; the first option is the default.
 * Values must not be integer-like ('1', '2'): JS reorders such keys.
 */
function select<const O extends Readonly<Record<string, string>>>(
  o: Common<keyof O & string> & { options: O },
): Field<keyof O & string> {
  const values = Object.keys(o.options) as (keyof O & string)[];
  const first = values[0];
  if (first === undefined) throw new Error(`fields.select(${o.label}): options must not be empty`);
  const numeric = values.find((value) => INTEGER_KEY.test(value));
  if (numeric !== undefined) {
    throw new Error(`fields.select(${o.label}): option "${numeric}" is integer-like; JS would reorder it (use e.g. "c${numeric}")`);
  }
  return field(v.picklist(values, `${o.label} must be one of: ${values.join(', ')}`), o.default ?? first, {
    kind: 'select',
    label: o.label,
    help: o.help,
    options: o.options,
  }, o);
}

const linkMessage = (label: string) => `${label} must be an http(s) URL or a path starting with /`;

/** A link: an absolute http(s) URL or a site-relative path such as `/about`. */
function url(o: Common<string> & { placeholder?: string; required?: boolean }): Field<string> {
  const s = v.pipe(stringSchema(o), v.check(isLink, linkMessage(o.label)));
  return field(s, o.default ?? '', { kind: 'url', label: o.label, help: o.help, placeholder: o.placeholder, required: o.required }, o);
}

/** An image: an uploaded asset (`asset` holds its key) or a URL, plus alt text and a title. */
export interface Image {
  /**
   * The URL to load. For an uploaded asset it is filled in when content is
   * read (from the blob store), so render `src` and never build URLs from `asset`.
   */
  src: string;
  alt: string;
  /** A title, e.g. for a caption or tooltip; '' if none. Picking an asset fills in its default. */
  title: string;
  /** The uploaded asset's key, or '' for a plain URL. */
  asset: string;
}

/** A file (video, audio, PDF…): an uploaded asset or a URL. */
export interface FileValue {
  /** The URL to load; for an uploaded asset, filled in when content is read. */
  src: string;
  /** A title, e.g. a download link's text; '' if none. Picking an asset fills in its default. */
  title: string;
  /** The uploaded asset's key, or '' for a plain URL. */
  asset: string;
}

/** '' or the key of an uploaded asset of one of `kinds`. */
function assetKey(label: string, kinds: readonly AssetKind[]): v.GenericSchema<string> {
  const names = kinds.map((k) => (k === 'image' ? 'an image' : k === 'audio' ? 'audio' : `a ${k}`)).join(' or ');
  return v.pipe(
    v.string(),
    v.check((key) => {
      if (key === '') return true;
      const info = assetInfo(key);
      return info !== undefined && kinds.includes(info.kind);
    }, `${label} must be ${names}`),
  );
}

/**
 * An asset-or-URL value's schema. With an asset, `src` is only a cached URL
 * (`createContent` stores it empty and fills it on read); it may then be a
 * `blob:` URL, which a browser-only blob store hands out.
 */
function assetValue<T extends { src: string; asset: string }>(
  o: { label: string; required?: boolean },
  kinds: readonly AssetKind[],
  extra: v.ObjectEntries,
): v.GenericSchema<T> {
  return v.pipe(
    v.object({ src: v.optional(v.string(), ''), asset: v.optional(assetKey(o.label, kinds), ''), ...extra }),
    v.forward(
      v.check((x) => isLink(x.src) || (x.asset !== '' && x.src.startsWith('blob:')), linkMessage(o.label)),
      ['src'],
    ),
    v.forward(
      v.check((x) => !o.required || x.src !== '' || x.asset !== '', `${o.label} is required`),
      ['src'],
    ),
  ) as unknown as v.GenericSchema<T>;
}

/** An image: an uploaded image or a URL, plus alt text and a title. Missing parts default to ''. */
function image(o: Common<Partial<Image>> & { required?: boolean }): Field<Image> {
  const s = assetValue<Image>(o, ['image'], { alt: v.optional(v.string(), ''), title: v.optional(v.string(), '') });
  return field(s, fresh({ src: '', alt: '', title: '', asset: '', ...o.default }), {
    kind: 'image',
    label: o.label,
    help: o.help,
    required: o.required,
    accept: ['image'],
  }, o);
}

/**
 * A file: an uploaded asset of one of the `accept` kinds (all of them by
 * default), or a URL. E.g. `fields.file({ label: 'Video', accept: ['video'] })`.
 */
function file(o: Common<Partial<FileValue>> & { accept?: readonly AssetKind[]; required?: boolean }): Field<FileValue> {
  const accept = o.accept ?? (['image', 'video', 'audio', 'document'] as const);
  if (accept.length === 0) throw new Error(`fields.file(${o.label}): accept must not be empty`);
  const s = assetValue<FileValue>(o, accept, { title: v.optional(v.string(), '') });
  return field(s, fresh({ src: '', title: '', asset: '', ...o.default }), {
    kind: 'file',
    label: o.label,
    help: o.help,
    required: o.required,
    accept,
  }, o);
}

/**
 * An ordered list of items, each edited with the `of` field. Without a
 * `default`, a new list holds `min` default items (none if `min` is unset).
 */
function list<T>(o: Common<T[]> & { of: Field<T>; min?: number; max?: number }): Field<T[]> {
  let s: v.GenericSchema<T[]> = v.array(o.of as v.GenericSchema<T>);
  if (o.min !== undefined) s = v.pipe(s, v.minLength(o.min, `${o.label} needs at least ${o.min} items`));
  if (o.max !== undefined) s = v.pipe(s, v.maxLength(o.max, `${o.label} allows at most ${o.max} items`));
  const fallback = o.default === undefined ? () => Array.from({ length: o.min ?? 0 }, () => defaultOf(o.of)) : fresh(o.default);
  return field(s, fallback, { kind: 'list', label: o.label, help: o.help, item: o.of, min: o.min, max: o.max }, o);
}

/** A group of named fields, e.g. the shape of one item in a `list`. */
function object<const F extends Fields>(o: Common<InferFields<F>> & { fields: F }): Field<InferFields<F>> {
  const s = v.object(o.fields) as unknown as v.GenericSchema<InferFields<F>>;
  const fallback = o.default === undefined ? () => defaultsOf(o.fields) : fresh(o.default);
  return field(s, fallback, { kind: 'object', label: o.label, help: o.help, fields: o.fields }, o);
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for '' or a real calendar date written YYYY-MM-DD. */
function isDate(s: string): boolean {
  const match = DATE.exec(s);
  if (!match) return s === '';
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** A calendar date, stored as `YYYY-MM-DD` (so dates sort as strings), or '' for none. */
function date(o: Common<string> & { required?: boolean }): Field<string> {
  const s = v.pipe(stringSchema(o), v.check(isDate, `${o.label} must be a date (YYYY-MM-DD)`));
  return field(s, o.default ?? '', { kind: 'date', label: o.label, help: o.help, required: o.required }, o);
}

/**
 * A link to a document of another collection, by its stable id (renaming
 * the document's slug keeps the link). '' means none. Whether the id still
 * exists isn't checked here: a deleted target reads as missing.
 */
function reference(o: Common<string> & { collection: string; required?: boolean }): Field<string> {
  return field(stringSchema(o), o.default ?? '', {
    kind: 'reference',
    label: o.label,
    help: o.help,
    required: o.required,
    collection: o.collection,
  }, o);
}

/** A reference found in some data: where it is, which collection, and the id it holds. */
export interface FoundReference {
  path: (string | number)[];
  collection: string;
  id: string;
}

/** An uploaded asset used in some data: where, and its key. */
export interface FoundAsset {
  path: (string | number)[];
  key: string;
}

type Visit = (info: FieldInfo, value: unknown, path: (string | number)[]) => void;

/** Calls `visit` for every Mortar field in `data` (following objects and lists) with its value. */
function walkData(schema: Fields, data: unknown, visit: Visit): void {
  const walk = (f: AnyField, value: unknown, path: (string | number)[]) => {
    const info = fieldInfo(f);
    if (!info) return;
    visit(info, value, path);
    if (info.kind === 'object' && info.fields) {
      walkFields(info.fields, value, path);
    } else if (info.kind === 'list' && info.item && Array.isArray(value)) {
      const item = info.item;
      value.forEach((each, index) => walk(item, each, [...path, index]));
    }
  };
  const walkFields = (fs: Fields, value: unknown, path: (string | number)[]) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return;
    for (const [key, f] of Object.entries(fs)) walk(f, (value as Record<string, unknown>)[key], [...path, key]);
  };
  walkFields(schema, data, []);
}

/** Calls `visit` for every field info in `schema` (following objects and lists), without data. */
function walkSchema(schema: Fields, visit: (info: FieldInfo) => void): void {
  const walk = (f: AnyField) => {
    const info = fieldInfo(f);
    if (!info) return;
    visit(info);
    if (info.kind === 'object' && info.fields) Object.values(info.fields).forEach(walk);
    if (info.kind === 'list' && info.item) walk(info.item);
  };
  Object.values(schema).forEach(walk);
}

/**
 * Every non-empty reference in `data`, following `object` and `list` fields,
 * so a list of references (`fields.list({ of: fields.reference(...) })`) is
 * found item by item.
 */
export function referencesIn(schema: Fields, data: unknown): FoundReference[] {
  const found: FoundReference[] = [];
  walkData(schema, data, (info, value, path) => {
    if (info.kind === 'reference' && info.collection && typeof value === 'string' && value !== '') {
      found.push({ path, collection: info.collection, id: value });
    }
  });
  return found;
}

/** The collections that references in `schema` point to (following objects and lists). */
export function referencedCollections(schema: Fields): Set<string> {
  const names = new Set<string>();
  walkSchema(schema, (info) => {
    if (info.kind === 'reference' && info.collection) names.add(info.collection);
  });
  return names;
}

/** The image and file values in `data` (following objects and lists), each the object itself, with its path. */
export function assetValuesIn(schema: Fields, data: unknown): { path: (string | number)[]; value: { src: string; asset: string } }[] {
  const found: { path: (string | number)[]; value: { src: string; asset: string } }[] = [];
  walkData(schema, data, (info, value, path) => {
    if ((info.kind === 'image' || info.kind === 'file') && typeof value === 'object' && value !== null) {
      const v = value as { src?: unknown; asset?: unknown };
      if (typeof v.src === 'string' && typeof v.asset === 'string') found.push({ path, value: value as { src: string; asset: string } });
    }
  });
  return found;
}

/** Every uploaded asset `data` uses (image and file fields with an `asset`), following objects and lists. */
export function assetsIn(schema: Fields, data: unknown): FoundAsset[] {
  return assetValuesIn(schema, data)
    .filter(({ value }) => value.asset !== '')
    .map(({ path, value }) => ({ path, key: value.asset }));
}

/** Whether `schema` has an image or file field anywhere (following objects and lists). */
export function hasAssetFields(schema: Fields): boolean {
  let found = false;
  walkSchema(schema, (info) => {
    if (info.kind === 'image' || info.kind === 'file') found = true;
  });
  return found;
}

/** A fresh default value for one field. */
export function defaultOf<T>(f: Field<T>): T {
  return v.getDefault(f as never) as T;
}

/** The default data for a record of fields (each field's own default). */
export function defaultsOf<F extends Fields>(f: F): InferFields<F> {
  return v.getDefaults(v.object(f)) as InferFields<F>;
}

/** Field helpers used to declare the schema of a brick or a collection. */
export const fields = { text, textarea, richText, number, boolean, select, url, image, file, list, object, date, reference };
