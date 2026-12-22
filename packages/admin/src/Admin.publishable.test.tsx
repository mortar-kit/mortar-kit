// <Admin> with a publishable collection: hidden documents stay listed (and
// marked), and the top bar's Published switch hides or publishes on save.
import { createContent, createMemoryStore, defineCollection, fields } from '@mortar-kit/core';
import { fireEvent, render, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { describe, expect, it } from 'vitest';

import { Admin } from './Admin.tsx';
import { bricks } from './test/bricks.tsx';

const make = (publishable: boolean, orderable = false) =>
  defineCollection({ name: 'products', label: 'Products', fields: { name: fields.text({ label: 'Name' }) }, publishable, orderable });

async function settle() {
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 30; i++) await Promise.resolve();
    flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  flush();
}

async function setup(products = make(true)) {
  const store = createMemoryStore({
    products: [
      { id: 'mug', slug: 'mug', fields: { name: 'Mug' } },
      { id: 'poster', slug: 'poster', fields: { name: 'Poster' }, hidden: true },
    ],
  });
  const content = createContent({ store, collections: [products], bricks });
  render(() => <Admin bricks={bricks} collections={[products]} content={content} previewUrl="/preview" />);
  await settle();
  return { content, store };
}
const rows = () => within(screen.getByRole('list', { name: 'Products documents' }));
const published = () => screen.getByRole('switch', { name: 'Published' }) as HTMLInputElement;
const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;

describe('<Admin> with a publishable collection', () => {
  it.each([false, true])('marks hidden documents in the list (orderable: %s)', async (orderable) => {
    await setup(make(true, orderable));
    expect(rows().getByRole('button', { name: 'Poster (hidden)' })).toBeInTheDocument();
    expect(rows().getByRole('button', { name: 'Mug' })).toBeInTheDocument();
  });

  it('hides a document with the switch, once saved', async () => {
    const { content } = await setup();
    fireEvent.click(rows().getByRole('button', { name: 'Mug' }));
    await settle();
    expect(published().checked).toBe(true);
    fireEvent.click(published());
    flush();
    expect(await content.get('products', { id: 'mug' })).not.toBeNull();
    fireEvent.click(save());
    await settle();
    expect(await content.get('products', { id: 'mug' })).toBeNull();
    expect(screen.getByRole('list', { name: 'Products documents', hidden: true })).toHaveTextContent('Mug (hidden)');
  });

  it('opens and publishes a hidden document; switching back is no change', async () => {
    const { store } = await setup();
    fireEvent.click(rows().getByRole('button', { name: 'Poster (hidden)' }));
    await settle();
    expect(published().checked).toBe(false);
    fireEvent.click(published());
    flush();
    expect(save().disabled).toBe(false);
    fireEvent.click(published());
    flush();
    expect(save().disabled).toBe(true);
    fireEvent.click(published());
    flush();
    fireEvent.click(save());
    await settle();
    expect(await store.get('products', 'poster')).not.toHaveProperty('hidden');
  });

  it('has no switch for other collections', async () => {
    await setup(make(false));
    fireEvent.click(rows().getByRole('button', { name: 'Mug' }));
    await settle();
    expect(screen.queryByRole('switch', { name: 'Published' })).not.toBeInTheDocument();
  });
});
