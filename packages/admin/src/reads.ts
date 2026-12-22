// The admin's reads. Unlike the site's, they include the hidden documents
// of `publishable` collections, which editors need to find and publish.
import type { AnyCollection, Content, Doc, DocSummary } from '@mortar-kit/core';

type Readable = Pick<AnyCollection, 'name'> & { publishable?: boolean };

/** Every document of a collection, hidden ones too. */
export function listAll(content: Content, collection: Readable): Promise<DocSummary[]> {
  return collection.publishable ? content.list(collection.name, { hidden: true }) : content.list(collection.name);
}

/** A document, hidden or not, or null if there is none. */
export function getAny(content: Content, collection: Readable, ref: { id: string } | { slug: string }): Promise<Doc | null> {
  return content.get(collection.name, collection.publishable ? { ...ref, hidden: true } : ref);
}
