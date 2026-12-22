// Layouts: how a collection's documents render as pages. A site declares
// each once with `defineLayout`, and both places that show a document use
// it: its route (`docRoutes` in core/site, or a <DocPage> in a route of the
// site's own) and the admin's preview (<PreviewPage layouts>).
import { httpStatus, type JSX } from '@solidjs/web';
import { createMemo, Show, type Component } from 'solid-js';

import type { AnyBrick } from './brick.ts';
import type { AnyCollection, DocOf } from './collection.ts';
import { useContent } from './content.ts';
import { PageView } from './PageView.tsx';

/** Props of a collection's layout component. */
export interface LayoutProps<C extends AnyCollection = AnyCollection> {
  /** The document. In the admin's preview it changes as the editor types, so read it in JSX. */
  doc: DocOf<C>;
  /** The document's rendered body; nothing for a collection without one. */
  children: JSX.Element;
}

/** A collection and the component its documents render with (see `defineLayout`). */
export interface Layout<C extends AnyCollection = AnyCollection> {
  readonly collection: C;
  readonly component: Component<LayoutProps<C>>;
}

/** A layout of any collection, e.g. in a list of layouts. */
// oxlint-disable-next-line typescript/no-explicit-any -- variance: any layout fits.
export type AnyLayout = Layout<any>;

/**
 * Pairs a collection with the component that renders one of its documents:
 * everything on the page around its body, the site's header and footer
 * included. The component gets the document with typed fields. List the
 * layouts once, and pass the list to `docRoutes` and to the preview route's
 * `<PreviewPage>`, so what editors see is what the site renders.
 *
 * @example
 * ```tsx
 * // src/layouts/index.tsx
 * export const layouts = [
 *   defineLayout(posts, (props) => (
 *     <article>
 *       <h1>{props.doc.fields.title}</h1>
 *       {props.children}
 *     </article>
 *   )),
 *   defineLayout(products, ProductLayout), // (props: LayoutProps<typeof products>) => …
 * ];
 * ```
 */
export function defineLayout<C extends AnyCollection>(collection: C, component: Component<LayoutProps<C>>): Layout<C> {
  return { collection, component };
}

/** Props for `<DocPage>`. */
export interface DocPageProps {
  /** The collection's layout. */
  layout: AnyLayout;
  /** Which document: its slug. */
  slug: string;
  /** The bricks its body uses. */
  bricks: readonly AnyBrick[];
  /** Shown when there is no such document (or it is hidden); the server answers 404. Default: a plain "Not found". */
  notFound?: Component<{ collection: AnyCollection }>;
}

/**
 * One document as a page: reads it through `ContentContext` and renders it
 * in its layout, with its body. `docRoutes` makes these for every collection
 * with a `url`; use it yourself for a page at an address of its own. It
 * suspends while reading, so keep a `<Loading>` around the routes.
 *
 * @example
 * ```tsx
 * { path: '/docs', component: () => <DocPage layout={guides} slug="introduction" bricks={bricks} /> }
 * ```
 */
export function DocPage(props: DocPageProps) {
  const content = useContent();
  const doc = createMemo(() => content.get(props.layout.collection, { slug: props.slug }));
  return (
    <Show when={props.layout} keyed>
      {(layout) => (
        <Show when={doc()} fallback={<Missing collection={layout.collection} view={props.notFound} />}>
          {(d) => (
            <layout.component doc={d()}>
              <PageView bricks={props.bricks} entries={layout.collection.body ? (d().entries ?? []) : []} doc={{ collection: layout.collection.name, id: d().id }} />
            </layout.component>
          )}
        </Show>
      )}
    </Show>
  );
}

function Missing(props: { collection: AnyCollection; view?: Component<{ collection: AnyCollection }> }) {
  httpStatus(404);
  return (
    <Show when={props.view} keyed fallback={<h1>Not found</h1>}>
      {(View) => <View collection={props.collection} />}
    </Show>
  );
}
