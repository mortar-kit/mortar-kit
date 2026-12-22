// Reading content from components: the app provides a `ContentSource`
// (usually its server functions) through `ContentContext`; bricks with a
// `load` function and the app's own layouts read it as a typed
// `ContentReader`, which takes collection objects instead of names.
import { createContext, createMemo, useContext } from 'solid-js';

import type { Collection } from './collection.ts';
import type { Doc, DocRef, DocSummary } from './doc.ts';
import type { Fields, InferFields } from './fields.ts';
import type { ContentSource, ListOptions } from './store.ts';

/** Typed reads: pass a collection, get its documents with typed fields. */
export interface ContentReader {
  /** Documents of the collection, without their bodies. */
  list<F extends Fields>(collection: Collection<F>, options?: ListOptions): Promise<DocSummary<InferFields<F>>[]>;
  /** One document of the collection, or null. */
  get<F extends Fields>(collection: Collection<F>, ref: DocRef): Promise<Doc<InferFields<F>> | null>;
  /**
   * The document of a `single` collection: as stored, or a new one with
   * the fields' defaults when it hasn't been saved yet (or the reader may
   * not see it, as with a private collection). Never null.
   */
  single<F extends Fields>(collection: Collection<F>): Promise<Doc<InferFields<F>>>;
}

/**
 * Where bricks and layouts read content from. Provide it around the app,
 * e.g. `<ContentContext value={source}>`. The admin preview provides its own.
 */
export const ContentContext = createContext<ContentSource | null>(null);

/**
 * A typed reader over a source. No caching of its own: the source decides.
 * Options left undefined (`{ where: undefined }`) are dropped, so they can
 * cross a server function, whose arguments must be plain JSON.
 */
export function contentReader(source: ContentSource): ContentReader {
  return {
    list: (collection, options) => (options === undefined ? source.list(collection.name) : source.list(collection.name, plain(options))) as never,
    get: (collection, ref) => source.get(collection.name, ref) as never,
    async single(collection) {
      if (!collection.single) throw new Error(`Mortar: ${collection.name} isn't a single collection (defineCollection({ single: true }))`);
      const stored = await source.get(collection.name, { id: collection.name });
      return (stored ?? collection.create(collection.name)) as never;
    },
  };
}

/**
 * The content reader for the current component, from `ContentContext`.
 * Call it in a component body; read with it in a memo (under `<Loading>`).
 * Throws if no source is provided.
 */
export function useContent(): ContentReader {
  const source = useContext(ContentContext);
  if (!source) throw new Error('Mortar: no ContentContext; provide one around the app (<ContentContext value={source}>)');
  return contentReader(source);
}

/**
 * The fields of a `single` collection's document, such as the site's
 * settings, for layouts and components: an accessor to read in JSX or a
 * memo (under `<Loading>`, like any content read). They are the fields'
 * defaults until the document is first saved.
 *
 * @example
 * ```tsx
 * const site = useSingle(settings);
 * return <footer>{site().phone}</footer>;
 * ```
 */
export function useSingle<F extends Fields>(collection: Collection<F>): () => InferFields<F> {
  const content = useContent();
  const doc = createMemo(() => content.single(collection));
  return () => doc().fields;
}

/** `options` without undefined values (top level and in `where`). */
function plain(options: ListOptions): ListOptions {
  const out: ListOptions = {};
  if (options.where !== undefined) {
    out.where = Object.fromEntries(Object.entries(options.where).filter(([, value]) => value !== undefined));
  }
  if (options.sort !== undefined) out.sort = options.sort.order === undefined ? { field: options.sort.field } : options.sort;
  if (options.limit !== undefined) out.limit = options.limit;
  if (options.hidden !== undefined) out.hidden = options.hidden;
  return out;
}
