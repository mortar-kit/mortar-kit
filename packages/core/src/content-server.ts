// createContentServer: the server side of an app's content, as plain
// functions for its "use server" module to export: reads open to all,
// writes behind `auth.require` (each checks for itself, since middleware
// can't tell the admin's server-function calls apart), and every write
// answered without revalidating, so a save never refetches into the open
// editor. contentClient (content-client.ts) is the browser side.
import { getRequestEvent, respond } from '@solidjs/web';
import { configureServerFunctionsServer } from '@solidjs/web/server-functions/server';

import type { EntryRef } from './actions.tsx';
import type { Asset, AssetDetails, AssetFolder } from './assets.ts';
import type { ActionContext } from './brick.ts';
import type { AnyCollection } from './collection.ts';
import type { Doc, DocRef, DocSummary } from './doc.ts';
import type { Fields } from './fields.ts';
import { isPrivateField, listsByPrivateField, publicDoc } from './private.ts';
import { clientAddress, createLimiter } from './rate-limit.ts';
import type { Content, FolderResult, ListOptions, RemoveResult, SaveResult, UpdateAssetResult, UploadResult } from './store.ts';

/** The content functions an app's "use server" module exports, by these names, for `contentClient`. */
export interface ContentServer {
  /** Documents of a collection, without their bodies. Private fields are at their defaults (private collections empty) unless an editor is signed in. */
  list(collection: string, options?: ListOptions): Promise<DocSummary[]>;
  /** One document, or null. Private fields are at their defaults (private collections: null) unless an editor is signed in. */
  get(collection: string, ref: DocRef): Promise<Doc | null>;
  /** Validates and stores a document (signed-in only). */
  save(collection: string, doc: Doc): Promise<SaveResult>;
  /** Deletes a document, unless others reference it (signed-in only). */
  remove(collection: string, id: string): Promise<RemoveResult>;
  /** Moves a document of an orderable collection (signed-in only). */
  move(collection: string, id: string, index: number): Promise<void>;
  /** Every uploaded file, newest first ([] without a blob store). */
  listAssets(): Promise<Asset[]>;
  /** Stores a file sent as form data: `file`, plus optional `folder`, `title` and `alt` (signed-in only). */
  uploadAsset(form: FormData): Promise<UploadResult>;
  /** Deletes a file, unless documents use it (signed-in only). */
  removeAsset(key: string): Promise<RemoveResult>;
  /** Sets a file's default title, alt text or folder (signed-in only). */
  updateAsset(key: string, details: AssetDetails): Promise<UpdateAssetResult>;
  /** Every asset folder. */
  listAssetFolders(): Promise<AssetFolder[]>;
  /** Creates or renames an asset folder (signed-in only). */
  saveAssetFolder(folder: { id?: string; name: string }): Promise<FolderResult>;
  /** Deletes an asset folder; its files stay (signed-in only). */
  removeAssetFolder(id: string): Promise<void>;
}

/** A way to sign in, as the sign-in page shows it (`auth.methods` of `@mortar-kit/auth`). */
export interface SiteSignInMethod {
  id: string;
  label: string;
  input: 'button' | 'email';
  action: string;
  callback: string;
}

/**
 * Everything a site's server functions do: the content functions, brick
 * forms and the admin's sign-in reads. What `createContentServer` returns,
 * and what `mortarSite` (`@mortar-kit/admin/vite`) turns into server functions.
 */
export interface SiteServer<User = unknown> extends ContentServer {
  /** Runs a brick's `action` with its posted form (`Content.runAction`). Open to all, limited per client. */
  runAction(ref: EntryRef, form: FormData | URLSearchParams): Promise<unknown>;
  /** The signed-in editor, or null (also with `auth: false`). */
  getUser(): Promise<User | null>;
  /** The ways to sign in, for the sign-in page ([] when the auth lists none). */
  getSignInMethods(): Promise<SiteSignInMethod[]>;
}

/** Brick forms on the server: `createContentServer({ actions })`. */
export interface ActionServerOptions {
  /** The site's server-side services, passed to every brick action (`ActionContext`). */
  context?: ActionContext;
  /**
   * Limits form posts per client, across all brick forms: `max` in each
   * `window` of seconds, then the form shows an error. Default
   * `{ max: 10, window: 600 }`; `false` turns it off. Kept in memory, per
   * server process.
   */
  rateLimit?: { max: number; window: number } | false;
  /** Who a post is from, for the limit; undefined means not limited. Default `clientAddress` (what the proxy in front reports). */
  clientKey?: (request: Request) => string | undefined;
}

/** The writing functions of a `ContentServer`, by name. */
export type ContentWriteAction =
  | 'save'
  | 'remove'
  | 'move'
  | 'uploadAsset'
  | 'removeAsset'
  | 'updateAsset'
  | 'saveAssetFolder'
  | 'removeAssetFolder';

/** One write, as `canWrite` sees it. */
export interface ContentWrite<User> {
  /** Who is writing: what `auth.require` returned (undefined with `auth: false`). */
  user: User;
  /** The function called. */
  action: ContentWriteAction;
  /** The collection a document write touches; undefined for asset writes. */
  collection?: string;
  /** The document's id (save, remove, move), the asset's key (removeAsset, updateAsset) or the folder's id (folders; undefined for a new one). */
  id?: string;
  /** The document being saved (save only). */
  doc?: Doc;
  /** The document as stored now (document writes; null when a save creates it). */
  stored?: Doc | null;
}

/** Options for `createContentServer`. */
export interface ContentServerOptions<User = unknown> {
  /** The app's `createContent(...)`. */
  content: Content;
  /**
   * Who may write: `auth.require(request)` resolves for a signed-in editor
   * and throws a Response otherwise (`createAuth` from `@mortar-kit/auth`).
   * Reads use it too: only a signed-in editor (`auth.user`, else
   * `require`) gets private fields and private collections. `false` leaves
   * writes and private data open to anyone: only for local experiments.
   */
  auth: { require(request: Request): Promise<User>; user?(request: Request): Promise<User | null>; readonly methods?: readonly SiteSignInMethod[] } | false;
  /** Brick forms: what their actions get, and how often a client may post. */
  actions?: ActionServerOptions;
  /**
   * Which writes a signed-in editor may make, after `auth` let them in:
   * false refuses the write with a 403 ("Not allowed"), which the admin
   * shows. Default: every editor may write everything. A collection's own
   * `canWrite` (`defineCollection`) is checked after this one, and both
   * must allow.
   *
   * @example
   * ```ts
   * // Only owners change who may sign in.
   * canWrite: ({ user, collection }) => collection !== 'members' || user.role === 'owner',
   * ```
   */
  canWrite?: (write: ContentWrite<User>) => boolean | Promise<boolean>;
}

/** Room for the form encoding around an upload, on top of the file itself. */
const FORM_OVERHEAD = 1024 * 1024;

/**
 * The server side of the app's content, for its "use server" module to
 * export. It also raises the server-function request body limit to fit
 * the content's largest upload, so import the module that calls it from
 * the plugin's `serverFunctions.serverSetup`. With `mortarSite`
 * (`@mortar-kit/admin/vite`) exporting `server` is all there is to do; the
 * rest of the example is for sites that wire it themselves.
 *
 * @example
 * ```ts
 * // src/server/mortar.ts
 * export const server = createContentServer({ content, auth, actions: { context: { mailer } } });
 *
 * // Without mortarSite:
 * // src/server/content.ts
 * 'use server';
 * import { server } from './mortar.ts';
 * export const list = server.list;
 * export const get = server.get;
 * export const save = server.save;
 * // …and the same for remove, move, listAssets, uploadAsset, removeAsset,
 * // updateAsset, listAssetFolders, saveAssetFolder, removeAssetFolder,
 * // runAction, getUser and getSignInMethods
 * ```
 */
export function createContentServer<User = unknown>(options: ContentServerOptions<User>): SiteServer<User> {
  const { content } = options;
  const assets = content.assets;
  if (assets?.maxSize) configureServerFunctionsServer({ bodySizeLimit: assets.maxSize + FORM_OVERHEAD });

  const signedIn = async (): Promise<User> => {
    if (options.auth === false) return undefined as User;
    const event = getRequestEvent();
    if (!event) throw new Response('Sign in required', { status: 401 });
    return options.auth.require(event.request);
  };
  /**
   * A write: signed-in only, allowed by `canWrite`, and answered without
   * revalidating anything. `describe` names what the call touches.
   */
  const write =
    <A extends unknown[], R>(action: ContentWriteAction, describe: (args: NoInfer<A>) => Omit<ContentWrite<User>, 'user' | 'action'>, fn: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const user = await signedIn();
      const target = describe(args);
      const collection = target.collection === undefined ? undefined : content.collections?.find((c) => c.name === target.collection);
      const scoped = collection?.canWrite;
      if (options.canWrite || scoped) {
        const write: ContentWrite<User> = { user, action, ...target };
        // A document write: both rules see the document as stored, to scope by it.
        if (target.collection !== undefined && target.id !== undefined) {
          write.stored = await content.get(target.collection, { id: target.id, hidden: true });
        }
        const allowed =
          (!options.canWrite || (await options.canWrite(write))) &&
          (!scoped || (await scoped({ user, action: action as 'save' | 'remove' | 'move', id: target.id!, doc: target.doc, stored: write.stored ?? null })));
        if (!allowed) throw new Response('Not allowed', { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      }
      return respond(await fn(...args), { revalidate: '' }) as R;
    };
  /** Whether this request is a signed-in editor's: they read private data, everyone else doesn't. */
  const isEditor = async (): Promise<boolean> => {
    const auth = options.auth;
    if (auth === false) return true;
    const event = getRequestEvent();
    if (!event) return false;
    if (auth.user) return (await auth.user(event.request)) !== null;
    try {
      await auth.require(event.request);
      return true;
    } catch {
      return false;
    }
  };
  /** Whether a collection holds anything private: the collection itself, or a private field of it or of a brick its body may use. */
  const holdsPrivate = new Map<string, boolean>();
  const hasPrivate = (c: AnyCollection) => {
    let found = holdsPrivate.get(c.name);
    if (found === undefined) {
      const anyPrivate = (schema: Fields) => Object.keys(schema).some((key) => isPrivateField(schema, key));
      found = c.private || anyPrivate(c.fields) || (c.body && (content.bricks ?? []).some((b) => anyPrivate(b.schema as Fields)));
      holdsPrivate.set(c.name, found);
    }
    return found;
  };
  const collectionNamed = (name: string) => content.collections?.find((c) => c.name === name);
  const none = () => ({});

  const needAssets = () => {
    if (!assets) throw new Error('Mortar: this content has no blob store (createContent({ blobs }))');
    return assets;
  };
  const needs = <K extends keyof NonNullable<Content['assets']>>(name: K) => {
    const fn = needAssets()[name];
    if (typeof fn !== 'function') throw new Error(`Mortar: this content's assets have no ${String(name)}`);
    return fn.bind(assets) as NonNullable<NonNullable<Content['assets']>[K]>;
  };

  const { context, rateLimit = { max: 10, window: 600 }, clientKey = clientAddress } = options.actions ?? {};
  const postsBy = rateLimit ? createLimiter(rateLimit.max, rateLimit.window * 1000) : undefined;

  return {
    runAction: async (ref, form) => {
      if (!content.runAction) throw new Error('Mortar: this content runs no brick actions');
      const request = getRequestEvent()?.request;
      const client = postsBy && request && clientKey(request);
      if (postsBy && client && postsBy(client) > 0) throw new Error('Too many form posts. Try again in a few minutes.');
      try {
        // Nothing to revalidate: the brick shows the result.
        return respond(await content.runAction(ref, form, { request, context }), { revalidate: '' });
      } catch (error) {
        console.error('Mortar: a brick action failed:', error);
        throw error;
      }
    },
    getUser: async () => {
      const event = getRequestEvent();
      return event && options.auth !== false && options.auth.user ? options.auth.user(event.request) : null;
    },
    getSignInMethods: async () => (options.auth === false ? [] : [...(options.auth.methods ?? [])]),
    list: async (collection, listOptions) => {
      const c = collectionNamed(collection);
      const editor = c && hasPrivate(c) ? await isEditor() : true;
      if (c && !editor) {
        if (c.private) return [];
        // Filtering or sorting by a private field would tell its values.
        if (listsByPrivateField(c, listOptions)) throw new Error(`Mortar: ${c.label} can't be listed by a private field`);
      }
      // Hidden documents are for the admin: anyone else asking gets the published ones.
      if (listOptions?.hidden && !(await isEditor())) listOptions = { ...listOptions, hidden: false };
      const docs = await (listOptions === undefined || listOptions === null ? content.list(collection) : content.list(collection, listOptions));
      return editor || !c ? docs : docs.map((doc) => publicDoc(c, content.bricks ?? [], doc));
    },
    get: async (collection, ref) => {
      const c = collectionNamed(collection);
      const editor = c && hasPrivate(c) ? await isEditor() : true;
      if (c?.private && !editor) return null;
      if (ref?.hidden && !(await isEditor())) ref = { ...ref, hidden: false };
      const doc = await content.get(collection, ref);
      return editor || !c || !doc ? doc : publicDoc(c, content.bricks ?? [], doc);
    },
    save: write(
      'save',
      ([collection, doc]) => ({ collection, id: doc?.id, doc }),
      (collection: string, doc: Doc) => content.save(collection, doc),
    ),
    remove: write(
      'remove',
      ([collection, id]) => ({ collection, id }),
      (collection: string, id: string) => content.remove(collection, id),
    ),
    move: write('move', ([collection, id]) => ({ collection, id }), async (collection: string, id: string, index: number) => {
      if (!content.move) throw new Error('Mortar: this content cannot reorder documents');
      return content.move(collection, id, index);
    }),
    listAssets: async () => (assets ? assets.list() : []),
    uploadAsset: write('uploadAsset', none, async (form: FormData) => {
      const file = form instanceof FormData ? form.get('file') : null;
      if (!(file instanceof File)) return { ok: false, message: 'Not a file' } satisfies UploadResult;
      const details: AssetDetails = {};
      for (const part of ['folder', 'title', 'alt'] as const) {
        const value = form.get(part);
        if (typeof value === 'string') details[part] = value;
      }
      return needAssets().upload(file, details);
    }),
    removeAsset: write('removeAsset', ([id]) => ({ id }), (key: string) => needAssets().remove(key)),
    updateAsset: write('updateAsset', ([id]) => ({ id }), (key: string, details: AssetDetails) => needs('update')(key, details)),
    listAssetFolders: async () => (assets?.folders ? assets.folders() : []),
    saveAssetFolder: write(
      'saveAssetFolder',
      ([folder]) => ({ id: folder?.id }),
      (folder: { id?: string; name: string }) => needs('saveFolder')(folder),
    ),
    removeAssetFolder: write('removeAssetFolder', ([id]) => ({ id }), (id: string) => needs('removeFolder')(id)),
  };
}
