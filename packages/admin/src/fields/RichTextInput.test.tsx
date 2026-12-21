// The rich text input in <Editor>: TipTap loads with the stored value
// (a plain string included), toolbar buttons follow the field's formats,
// formatting writes the cleaned document, and links are checked.
import { defineCollection, fields, type Doc } from '@mortar-kit/core';
import { fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library';
import type { Editor as TipTap } from '@tiptap/core';
import { flush } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';

import { Editor } from '../Editor.tsx';

const created = vi.hoisted(() => [] as TipTap[]);

// The real editor, kept so a test can type through its commands (jsdom has no text input for contenteditable).
vi.mock('./rich-text-editor.ts', async (load) => {
  const real = await load<typeof import('./rich-text-editor.ts')>();
  return {
    createRichTextEditor: (options: Parameters<typeof real.createRichTextEditor>[0]) => {
      const editor = real.createRichTextEditor(options);
      created.push(editor);
      return editor;
    },
  };
});

const notes = defineCollection({
  name: 'notes',
  label: 'Notes',
  fields: {
    title: fields.text({ label: 'Title', default: 'Note' }),
    body: fields.richText({ label: 'Body', help: 'What happened.' }),
    summary: fields.richText({ label: 'Summary', formats: ['bold'] }),
  },
});

async function setup(stored: Record<string, unknown>) {
  created.length = 0;
  const onChange = vi.fn<(doc: Doc) => void>();
  const doc: Doc = { id: 'n1', slug: 'n1', fields: { title: 'Note', ...stored } };
  render(() => <Editor bricks={[]} collection={notes} doc={doc} previewUrl="/preview" onChange={onChange} />);
  await waitFor(() => expect(created).toHaveLength(2));
  flush();
  const body = created[0]!;
  return { onChange, body, last: () => onChange.mock.lastCall?.[0]?.fields };
}

const toolbar = (label: string) => screen.getByRole('toolbar', { name: `${label} formatting` });

describe('fields.richText in the admin', () => {
  it('shows the stored text, a plain string as paragraphs', async () => {
    const { body } = await setup({ body: 'First\n\nSecond' });
    const editable = screen.getByRole('textbox', { name: 'Body' });
    expect(editable.querySelectorAll('p')).toHaveLength(2);
    expect(editable).toHaveTextContent('FirstSecond');
    expect(body.getJSON().content).toHaveLength(2);
  });

  it('offers only the formats the field allows', async () => {
    await setup({});
    const names = (label: string) => within(toolbar(label)).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(names('Body')).toEqual(['Bold', 'Italic', 'Heading', 'Subheading', 'Bulleted list', 'Numbered list', 'Quote', 'Link']);
    expect(names('Summary')).toEqual(['Bold']);
  });

  it('writes the cleaned document as the editor changes', async () => {
    const { body, last } = await setup({ body: 'Hello' });
    body.commands.selectAll();
    fireEvent.click(within(toolbar('Body')).getByRole('button', { name: 'Bold' }));
    flush();
    expect(last()?.body).toEqual({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello', marks: [{ type: 'bold' }] }] }] });
    expect(within(toolbar('Body')).getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(toolbar('Body')).getByRole('button', { name: 'Numbered list' }));
    flush();
    expect(last()?.body).toEqual({
      type: 'doc',
      content: [{ type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello', marks: [{ type: 'bold' }] }] }] }] }],
    });
  });

  it('adds a link, refusing unsafe addresses', async () => {
    const { body, last } = await setup({ body: 'Read more' });
    body.commands.selectAll();
    fireEvent.click(within(toolbar('Body')).getByRole('button', { name: 'Link' }));
    flush();
    const address = screen.getByRole('textbox', { name: 'Link address' });
    fireEvent.input(address, { target: { value: 'javascript:alert(1)' } });
    fireEvent.keyDown(address, { key: 'Enter' });
    flush();
    expect(screen.getByText(/Use an http\(s\) address/)).toBeInTheDocument();
    expect(last()).toBeUndefined();

    fireEvent.input(address, { target: { value: '/about' } });
    fireEvent.keyDown(address, { key: 'Enter' });
    flush();
    expect(screen.queryByRole('textbox', { name: 'Link address' })).not.toBeInTheDocument();
    expect(last()?.body).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Read more', marks: [{ type: 'link', attrs: { href: '/about' } }] }] }],
    });
  });

  it('keeps formatting out that the field doesn’t allow', async () => {
    await setup({});
    const summary = created[1]!;
    summary.commands.setContent('<h2>Big</h2><p><em>soft</em></p>', { emitUpdate: true });
    flush();
    const json = summary.getJSON();
    expect(JSON.stringify(json)).not.toContain('heading');
    expect(JSON.stringify(json)).not.toContain('italic');
  });
});
