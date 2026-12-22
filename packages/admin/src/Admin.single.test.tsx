// <Admin> with a single collection: its rail button opens the form straight
// away (no list, slug, back link or Delete), the first save stores it under
// the collection's name, and later visits edit the stored document.
import { createContent, createMemoryStore, defineCollection, fields } from '@mortar-kit/core';
import { fireEvent, render, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { describe, expect, it } from 'vitest';

import { Admin } from './Admin.tsx';
import { bricks, doc, pages } from './test/bricks.tsx';

const settings = defineCollection({
  name: 'settings',
  label: 'Site settings',
  single: true,
  fields: { name: fields.text({ label: 'Site name', default: 'My site' }), phone: fields.text({ label: 'Phone' }) },
});

async function settle() {
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 30; i++) await Promise.resolve();
    flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  flush();
}

function setup(stored: Record<string, unknown> | undefined) {
  const store = createMemoryStore({ pages: [doc()], ...(stored ? { settings: [{ id: 'settings', slug: 'settings', fields: stored }] } : {}) });
  const content = createContent({ store, collections: [pages, settings], bricks });
  render(() => <Admin bricks={bricks} collections={[pages, settings]} content={content} previewUrl="/preview" />);
  return { content };
}

const openSettings = async () => {
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Content' })).getByRole('button', { name: 'Site settings' }));
  await settle();
};
const input = (label: string) => screen.getByLabelText(label, { exact: false }) as HTMLInputElement;

describe('<Admin> with a single collection', () => {
  it('opens its form with the defaults before the first save, then saves it under its name', async () => {
    const { content } = setup(undefined);
    await openSettings();
    expect(input('Site name').value).toBe('My site');
    expect(screen.queryByRole('list', { name: 'Site settings documents' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Slug')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /All site settings/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();

    fireEvent.input(input('Phone'), { target: { value: '8552 1010' } });
    flush();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await settle();
    expect(await content.get('settings', { id: 'settings' })).toMatchObject({ slug: 'settings', fields: { name: 'My site', phone: '8552 1010' } });
  });

  it('edits the stored document, and its rail button keeps the form open', async () => {
    setup({ name: 'Hot Chilli Trailers', phone: '1' });
    await openSettings();
    expect(input('Site name').value).toBe('Hot Chilli Trailers');
    await openSettings();
    expect(input('Site name').value).toBe('Hot Chilli Trailers');
    expect(screen.queryByRole('list', { name: 'Site settings documents' })).not.toBeInTheDocument();
  });
});
