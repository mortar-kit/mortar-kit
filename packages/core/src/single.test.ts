// Single collections: one document whose id and slug are the collection's
// name, read with its defaults before it is first saved.
import { describe, expect, it } from 'vitest';

import { defineCollection } from './collection.ts';
import { contentReader } from './content.ts';
import { fields } from './fields.ts';
import { createContent, createMemoryStore } from './store.ts';

const settings = defineCollection({
  name: 'settings',
  label: 'Site settings',
  single: true,
  fields: {
    name: fields.text({ label: 'Site name', default: 'My site' }),
    phone: fields.text({ label: 'Phone' }),
  },
});

const posts = defineCollection({ name: 'posts', fields: { title: fields.text({ label: 'Title' }) } });

describe('defineCollection({ single: true })', () => {
  it('creates its one document with the collection’s name as id and slug', () => {
    expect(settings.single).toBe(true);
    expect(posts.single).toBe(false);
    expect(settings.create('anything')).toEqual({ id: 'settings', slug: 'settings', fields: { name: 'My site', phone: '' } });
  });

  it('refuses a url, orderable, or a name that isn’t a slug', () => {
    const base = { fields: {}, single: true } as const;
    expect(() => defineCollection({ ...base, name: 'settings', url: '/:slug' })).toThrow(/no url/);
    expect(() => defineCollection({ ...base, name: 'settings', orderable: true })).toThrow(/orderable/);
    expect(() => defineCollection({ ...base, name: 'site--settings' })).toThrow(/valid slug/);
  });
});

describe('a single collection in createContent', () => {
  const setup = () => {
    const content = createContent({ store: createMemoryStore(), collections: [settings, posts], bricks: [] });
    return { content, reader: contentReader(content) };
  };

  it('reads the defaults until the document is saved, then the stored one', async () => {
    const { content, reader } = setup();
    expect(await reader.single(settings)).toEqual({ id: 'settings', slug: 'settings', fields: { name: 'My site', phone: '' } });
    expect(await content.save('settings', { ...settings.create(''), fields: { name: 'Hot Chilli', phone: '8552 1010' } })).toEqual({ ok: true });
    expect((await reader.single(settings)).fields).toEqual({ name: 'Hot Chilli', phone: '8552 1010' });
  });

  it('refuses a second document, or one under another id or slug', async () => {
    const { content } = setup();
    const other = await content.save('settings', { id: 'other', slug: 'other', fields: {} });
    expect(other).toMatchObject({ ok: false, issues: [{ path: ['slug'] }] });
    const moved = await content.save('settings', { id: 'settings', slug: 'elsewhere', fields: {} });
    expect(moved.ok).toBe(false);
    expect(await content.list('settings')).toEqual([]);
  });

  it('is only for single collections', async () => {
    const { reader } = setup();
    await expect(reader.single(posts)).rejects.toThrow(/isn't a single collection/);
  });
});
