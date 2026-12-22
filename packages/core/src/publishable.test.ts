// Collections with `publishable: true`: hidden documents are stored with a
// flag, and lists, reads, the sitemap and brick forms leave them out unless
// asked for them, which the content server allows editors only.
import { provideRequestEvent } from '@solidjs/web/storage';
import { describe, expect, it } from 'vitest';

import { defineBrick } from './brick.ts';
import { defineCollection } from './collection.ts';
import { createContentServer } from './content-server.ts';
import { contentReader } from './content.ts';
import type { Doc } from './doc.ts';
import { fields } from './fields.ts';
import { seed } from './seed.ts';
import { createContent, createMemoryStore, type SaveResult } from './store.ts';
import { sitemap } from './urls.ts';

const products = defineCollection({
  name: 'products',
  fields: { name: fields.text({ label: 'Name' }) },
  body: true,
  orderable: true,
  url: '/products/:slug',
  publishable: true,
});
const plain = defineCollection({ name: 'plain', fields: { name: fields.text({ label: 'Name' }) } });

const form = defineBrick({
  name: 'form',
  schema: { label: fields.text({ label: 'Label' }) },
  component: () => null,
  action: async () => 'sent',
});

const product = (slug: string, position: number, hidden?: true): Doc => ({
  id: `id-${slug}`,
  slug,
  position,
  fields: { name: slug },
  entries: [{ brick: 'form', id: `form-${slug}`, data: { label: '' } }],
  ...(hidden && { hidden }),
});

function setup() {
  const store = createMemoryStore({
    products: [product('a', 1, true), product('b', 2), product('c', 3)],
    plain: [{ id: 'p', slug: 'p', fields: { name: 'p' }, hidden: true }],
  });
  const content = createContent({ store, collections: [products, plain], bricks: [form] });
  return { store, content };
}
const slugs = (docs: { slug: string }[]) => docs.map((d) => d.slug);

describe('publishable collections', () => {
  it('leave hidden documents out of lists (before the limit) and reads, unless asked', async () => {
    const { content } = setup();
    expect(slugs(await content.list('products'))).toEqual(['b', 'c']);
    expect(slugs(await content.list('products', { limit: 1 }))).toEqual(['b']);
    expect(slugs(await content.list('products', { hidden: true }))).toEqual(['a', 'b', 'c']);
    expect((await content.list('products', { hidden: true }))[0]).toMatchObject({ hidden: true });
    for (const ref of [{ id: 'id-a' }, { slug: 'a' }]) {
      expect(await content.get('products', ref)).toBeNull();
      expect(await content.get('products', { ...ref, hidden: true })).toMatchObject({ slug: 'a', hidden: true });
    }
    expect(slugs(await contentReader(content).list(products, { hidden: true }))).toEqual(['a', 'b', 'c']);
  });

  it('store the flag only while hidden, and keep it when documents move', async () => {
    const { store, content } = setup();
    expect(await content.save('products', product('b', 2, true))).toEqual({ ok: true });
    await content.move('products', 'id-b', 0);
    expect(await store.get('products', 'b')).toMatchObject({ hidden: true, position: 1 });
    expect(await content.save('products', { ...product('b', 1), hidden: false })).toEqual({ ok: true });
    expect(await store.get('products', 'b')).not.toHaveProperty('hidden');
    expect(await content.save('products', { ...product('b', 1), hidden: 'yes' })).toMatchObject({ ok: false, issues: [{ path: ['hidden'] }] });
  });

  it('still hold a hidden document\'s slug, and count as having documents when seeding', async () => {
    const store = createMemoryStore({ products: [product('a', 1, true)] });
    const content = createContent({ store, collections: [products], bricks: [form] });
    expect(await content.save('products', { ...product('a', 1), id: 'other' })).toMatchObject({ ok: false, issues: [{ path: ['slug'] }] });
    expect(await seed(content, { products: [{ slug: 'z', fields: { name: 'z' } }] })).toEqual({ seeded: [], skipped: ['products'] });
  });

  it('leave hidden documents out of the sitemap and refuse their forms', async () => {
    const { content } = setup();
    const xml = await sitemap(content, [products], { origin: 'https://example.com' });
    expect(xml).toContain('/products/b<');
    expect(xml).not.toContain('/products/a<');
    const post = (slug: string) => content.runAction({ collection: 'products', doc: `id-${slug}`, entry: `form-${slug}` }, new FormData());
    expect(await post('b')).toBe('sent');
    await expect(post('a')).rejects.toThrow('names no entry');
  });

  it('ignore the flag in a collection that is not publishable, which a single one cannot be', async () => {
    const { content } = setup();
    expect(await content.get('plain', { id: 'p' })).toEqual({ id: 'p', slug: 'p', fields: { name: 'p' } });
    expect(() => defineCollection({ name: 'settings', fields: {}, single: true, publishable: true })).toThrow("can't be publishable");
  });

  it('are listed whole by the content server for editors who ask, never for visitors', async () => {
    const { content } = setup();
    const seen: unknown[] = [];
    const server = createContentServer({
      content,
      auth: {
        require: async () => ({ email: 'a@example.com' }),
        user: async (request) => (request.headers.has('cookie') ? { email: 'a@example.com' } : null),
      },
      canWrite: ({ stored }) => {
        seen.push(stored);
        return true;
      },
    });
    const as = <T>(cookie: boolean, fn: () => Promise<T>) =>
      provideRequestEvent({ request: new Request('https://example.com/', { headers: cookie ? { cookie: 'x=1' } : {} }), locals: {} } as never, fn);
    const ref = { id: 'id-a', hidden: true };
    expect(slugs(await as(false, () => server.list('products', { hidden: true })))).toEqual(['b', 'c']);
    expect(await as(false, () => server.get('products', ref))).toBeNull();
    expect(slugs(await as(true, () => server.list('products', { hidden: true })))).toEqual(['a', 'b', 'c']);
    expect(await as(true, () => server.get('products', ref))).toMatchObject({ slug: 'a' });
    // On the site an editor sees what visitors see.
    expect(slugs(await as(true, () => server.list('products')))).toEqual(['b', 'c']);
    // canWrite sees a hidden document as stored, not as a new one.
    await as(true, () => server.save('products', product('a', 1)) as Promise<SaveResult>);
    expect(seen).toMatchObject([{ id: 'id-a', hidden: true }]);
  });
});
