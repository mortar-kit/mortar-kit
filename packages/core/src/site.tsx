// @mortar-kit/core/site: a site's wiring to @solidjs/router and its server
// functions, which `mortarSite` (@mortar-kit/admin/vite) puts together:
// the content client with router-cached reads, brick forms as router form
// actions, the routes of its documents, and the whole rendered tree. A separate entry, so the main one
// stays router-free. Public pages load it: no admin code here.
import { formAction, query, useSubmissions, type RouteDefinition, type RouteSectionProps } from '@solidjs/router';
import { httpStatus, isServer } from '@solidjs/web';
import { GET } from '@solidjs/web/server-functions';
import { Errored, type Component, type ParentProps } from 'solid-js';

import { BrickActionsContext, sameEntry, type BrickActions, type EntryRef } from './actions.tsx';
import { contentClient, type ContentClient } from './content-client.ts';
import { ContentContext } from './content.ts';
import type { SiteServer } from './content-server.ts';
import { DocPage, type AnyLayout, type DocPageProps } from './layouts.tsx';
import type { ContentSource } from './store.ts';
import { urlFor } from './urls.ts';

/**
 * Brick forms through the router: every form posts to one server function
 * with its entry's reference bound in. Without JavaScript that is a plain
 * post (the result comes back with the page, in a one-time cookie); on a
 * page with scripts it's a fetch that updates only that brick.
 *
 * @example
 * ```ts
 * // `runAction` is a "use server" export of createContentServer's.
 * export const brickActions = routerBrickActions(runAction);
 * ```
 */
export function routerBrickActions(run: (ref: EntryRef, form: FormData | URLSearchParams) => Promise<unknown>): BrickActions {
  const post = formAction(run, 'mortar-brick-action');
  return {
    action: (ref) => post.with(ref),
    useSubmission: (ref) => {
      const all = useSubmissions(post, (input) => sameEntry(input[0], ref()));
      return () => {
        const last = all.at(-1);
        // The router's submission has no pending flag: it's in flight until it has a result or an error.
        return last && { pending: last.result === undefined && last.error === undefined, result: last.result, error: last.error };
      };
    },
  };
}

/** What `siteClient` builds: `contentClient`'s, brick forms, and the sign-in reads. */
export interface SiteClient<User = unknown> extends ContentClient {
  /** Where brick forms post, and their results (`BrickActionsContext`). */
  brickActions: BrickActions;
  /** The signed-in editor, or null. Never cached: the admin shows who is signed in now. */
  getUser: SiteServer<User>['getUser'];
  /** The ways to sign in, for the sign-in page (cached per request). */
  getSignInMethods: SiteServer<User>['getSignInMethods'];
}

/**
 * The site's client over its server functions, with `@solidjs/router`:
 * reads are GETs, routes and bricks read through router queries (once per
 * request while rendering, reused on hydration), the admin reads fresh, and
 * a write drops every cached read. `mortarSite` exports the result as
 * `virtual:mortar`.
 *
 * @example
 * ```ts
 * import * as server from './server/content.ts'; // the "use server" module
 * export const { source, content, brickActions, getUser } = siteClient(server);
 * ```
 */
export function siteClient<User = unknown>(server: SiteServer<User>): SiteClient<User> {
  return {
    // Dropped, not revalidated: a refetch would land in the open editor.
    ...contentClient(server, { read: GET as never, cache: query as never, onWrite: () => query.clear() }),
    brickActions: routerBrickActions(server.runAction),
    getUser: GET(server.getUser),
    getSignInMethods: query(GET(server.getSignInMethods), 'mortar-sign-in-methods'),
  };
}

/** Options for `docRoutes`. */
export interface DocRoutesOptions extends Pick<DocPageProps, 'bricks' | 'notFound'> {
  /** The site's layouts (`defineLayout`). One whose collection has no `url` gets no route: it's for the preview. */
  layouts: readonly AnyLayout[];
}

/**
 * The routes of every document with an address: for each layout whose
 * collection has a `url`, that pattern, and with `home` its prefix too
 * (`/` for the page stored as `home`). Each reads the document and renders
 * it in its layout; one that doesn't exist, or is hidden, answers 404 with
 * `notFound`. The `home` document is only at the prefix: `/home` is a 404,
 * so it has one address. Spread them among the site's own routes, in any
 * order: the router puts static segments before `:slug`.
 *
 * @example
 * ```tsx
 * export const Router = createRouter({
 *   routes: [
 *     ...docRoutes({ layouts, bricks, notFound: NotFound }),
 *     { path: '/posts', component: Posts },
 *     { path: '/admin', component: lazy(() => import('./routes/admin.tsx')) },
 *   ],
 * });
 * ```
 */
export function docRoutes(options: DocRoutesOptions): RouteDefinition<string>[] {
  const routes: RouteDefinition<string>[] = [];
  for (const layout of options.layouts) {
    const { url, home } = layout.collection;
    if (url === undefined) continue;
    const Page = (props: { slug: string }) => <DocPage layout={layout} slug={props.slug} bricks={options.bricks} notFound={options.notFound} />;
    if (home !== undefined) routes.push({ path: urlFor(layout.collection, { slug: home })!, component: () => <Page slug={home} /> });
    // An empty slug names no document.
    const BySlug = (props: RouteSectionProps) => <Page slug={props.params.slug === home ? '' : (props.params.slug ?? '')} />;
    routes.push({ path: url, component: BySlug });
  }
  return routes;
}

/** Props for `<SiteRoot>`. */
export interface SiteRootProps {
  /** The document shell, with `<ClientScripts />` in its head. */
  document: Component<ParentProps>;
  /** The app inside it (the router). */
  app: Component;
  /** Saved content for layouts and bricks. */
  source: ContentSource;
  /** Where brick forms post. */
  brickActions: BrickActions;
}

/**
 * The whole rendered tree, the same on the server and in the browser
 * (hydration needs that): the document, and the app with its content and
 * brick forms provided. One error boundary goes around the document and one
 * around the app, so a page error keeps the head and styles.
 */
export function SiteRoot(props: SiteRootProps) {
  return (
    <ErrorPage>
      <props.document>
        <ErrorPage>
          <ContentContext value={props.source}>
            <BrickActionsContext value={props.brickActions}>
              <props.app />
            </BrickActionsContext>
          </ContentContext>
        </ErrorPage>
      </props.document>
    </ErrorPage>
  );
}

function Boundary(props: ParentProps) {
  return (
    <Errored
      fallback={(error) => {
        console.error(error());
        httpStatus(500);
        return <p>{isServer ? '500 | Internal Server Error' : 'Error | Uncaught Client Exception'}</p>;
      }}
    >
      {props.children}
    </Errored>
  );
}

function Passthrough(props: ParentProps) {
  return <>{props.children}</>;
}

// Vite replaces `import.meta.env`; typed in the workspace, not in the package build.
// @ts-ignore
const DEV: boolean = import.meta.env?.DEV === true;

/** Turns an error nothing else caught into a 500 message. Not in dev, where errors reach Vite with their stack. */
const ErrorPage = DEV ? Passthrough : Boundary;
