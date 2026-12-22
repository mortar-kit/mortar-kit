// docRoutes in the browser: each layout's documents at their collection's
// url, following the address from one document to another.
import { createRouter, memoryHistory } from '@solidjs/router';
import { render } from '@solidjs/testing-library';
import { flush, Loading } from 'solid-js';
import { describe, expect, it } from 'vitest';

import { defineBrick } from './brick.ts';
import { defineCollection } from './collection.ts';
import { ContentContext } from './content.ts';
import { fields } from './fields.ts';
import { defineLayout } from './layouts.tsx';
import { docRoutes } from './site.tsx';
import { createContent, createMemoryStore } from './store.ts';

const title = { title: fields.text({ label: 'Title' }) };
const pages = defineCollection({ name: 'pages', fields: title, body: true, url: '/:slug', home: 'home' });
const posts = defineCollection({ name: 'posts', fields: { ...title, stars: fields.number({ label: 'Stars' }) }, url: '/posts/:slug', publishable: true });
const settings = defineCollection({ name: 'settings', fields: title });
const text = defineBrick({ name: 'text', schema: title, component: (props) => <p>{props.data.title}</p> });

const layouts = [
  defineLayout(pages, (props) => (
    <main>
      <h1>{props.doc.fields.title}</h1>
      {props.children}
    </main>
  )),
  // Fields are typed: `stars` is a number.
  defineLayout(posts, (props) => <article>{`${props.doc.fields.title} ${props.doc.fields.stars.toFixed(1)}`}</article>),
  defineLayout(settings, () => <p>never routed</p>),
];

const page = (slug: string) => ({ id: slug, slug, fields: { title: slug.toUpperCase() }, entries: [{ brick: 'text', id: `t-${slug}`, data: { title: `body of ${slug}` } }] });
const post = (slug: string) => ({ id: slug, slug, fields: { title: slug, stars: 4 } });

async function settle() {
  for (let i = 0; i < 40; i++) await Promise.resolve();
  flush();
  await new Promise((resolve) => setTimeout(resolve, 0));
  flush();
}

function setup(start: string) {
  const content = createContent({
    store: createMemoryStore({ pages: [page('home'), page('about')], posts: [post('one'), { ...post('two'), hidden: true }] }),
    collections: [pages, posts, settings],
    bricks: [text],
  });
  const history = memoryHistory(start);
  const Router = createRouter({
    history,
    routes: [
      ...docRoutes({ layouts, bricks: [text], notFound: (props) => <p>{`no ${props.collection.name}`}</p> }),
      { path: '/posts', component: () => <p>all posts</p> },
    ],
  });
  const { container } = render(() => (
    <ContentContext value={content}>
      <Router>{(props) => <Loading>{props.children}</Loading>}</Router>
    </ContentContext>
  ));
  return { container, go: (value: string) => history.set({ value }) };
}

describe('docRoutes', () => {
  it('makes routes only for collections with a url, and the home page at its prefix', () => {
    expect(docRoutes({ layouts, bricks: [] }).map((r) => r.path)).toEqual(['/', '/:slug', '/posts/:slug']);
  });

  it.each([
    ['/', 'HOMEbody of home'],
    ['/about', 'ABOUTbody of about'],
    ['/posts/one', 'one 4.0'],
    ['/posts', 'all posts'],
    ['/home', 'no pages'],
    ['/nope', 'no pages'],
    ['/posts/two', 'no posts'],
  ])('%s shows %s', async (path, shown) => {
    const { container } = setup(path);
    await settle();
    expect(container).toHaveTextContent(shown);
  });

  it('follows the address between documents, found or not', async () => {
    const { container, go } = setup('/about');
    await settle();
    for (const [path, shown] of [['/nope', 'no pages'], ['/', 'HOMEbody of home'], ['/about', 'ABOUTbody of about'], ['/posts/one', 'one 4.0']] as const) {
      go(path);
      await settle();
      expect(container.textContent).toBe(shown);
    }
  });
});
