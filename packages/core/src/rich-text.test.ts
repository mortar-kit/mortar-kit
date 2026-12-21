// fields.richText and its value: cleaning TipTap's JSON, plain strings,
// formats, links, required, and plain text.
import { describe, expect, it } from 'vitest';

import { defineBrick } from './brick.ts';
import { defaultOf, fieldInfo, fields } from './fields.ts';
import { plainText, toRichText, type RichTextDoc } from './rich-text.ts';

const text = (t: string, marks?: unknown[]) => (marks ? { type: 'text', text: t, marks } : { type: 'text', text: t });

/** What the admin's TipTap editor writes, attributes and all. */
const fromEditor = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2, textAlign: null }, content: [text('Our trailers')] },
    {
      type: 'paragraph',
      content: [
        text('Built '),
        text('to last', [{ type: 'italic' }, { type: 'bold' }]),
        { type: 'hardBreak' },
        text('since 1990', [{ type: 'link', attrs: { href: '/about', target: '_blank', rel: 'noopener noreferrer nofollow', class: null } }]),
      ],
    },
    { type: 'orderedList', attrs: { start: 1, type: null }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [text('One')] }] }] },
    { type: 'paragraph' },
  ],
};

describe('toRichText', () => {
  it('keeps what Mortar renders and drops the rest of TipTap’s attributes', () => {
    expect(toRichText(fromEditor)).toEqual({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [text('Our trailers')] },
        {
          type: 'paragraph',
          content: [text('Built '), text('to last', [{ type: 'bold' }, { type: 'italic' }]), { type: 'hardBreak' }, text('since 1990', [{ type: 'link', attrs: { href: '/about' } }])],
        },
        { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [text('One')] }] }] },
      ],
    });
  });

  it('reads a plain string as paragraphs, so a textarea can become rich text', () => {
    expect(toRichText('First line\nsecond line\n\nNext paragraph\n')).toEqual({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [text('First line'), { type: 'hardBreak' }, text('second line')] },
        { type: 'paragraph', content: [text('Next paragraph')] },
      ],
    });
    expect(toRichText('')).toEqual({ type: 'doc', content: [] });
  });

  it('drops unsafe links but keeps their text', () => {
    const doc = toRichText({ type: 'doc', content: [{ type: 'paragraph', content: [text('click', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }])] }] });
    expect(doc.content).toEqual([{ type: 'paragraph', content: [text('click')] }]);
  });

  it('keeps the text of nodes it doesn’t render', () => {
    const doc = toRichText({
      type: 'doc',
      content: [
        { type: 'codeBlock', content: [text('npm i')] },
        { type: 'heading', attrs: { level: 1 }, content: [text('Big')] },
        { type: 'heading', attrs: { level: 5 }, content: [text('Small')] },
        { type: 'image', attrs: { src: 'x.png' } },
      ],
    });
    expect(doc.content).toEqual([
      { type: 'paragraph', content: [text('npm i')] },
      { type: 'heading', attrs: { level: 2 }, content: [text('Big')] },
      { type: 'heading', attrs: { level: 3 }, content: [text('Small')] },
    ]);
  });

  it('keeps only the given formats', () => {
    const doc = toRichText(fromEditor, ['bold']);
    expect(doc.content[0]).toEqual({ type: 'paragraph', content: [text('Our trailers')] });
    expect(doc.content[1]).toMatchObject({ content: [text('Built '), text('to last', [{ type: 'bold' }]), { type: 'hardBreak' }, text('since 1990')] });
    expect(doc.content[2]).toEqual({ type: 'paragraph', content: [text('One')] });
  });

  it('is empty for anything else', () => {
    expect(toRichText(42)).toEqual({ type: 'doc', content: [] });
    expect(toRichText({ type: 'paragraph' })).toEqual({ type: 'doc', content: [] });
  });
});

describe('plainText', () => {
  it('joins blocks with blank lines, or into one line', () => {
    expect(plainText(toRichText(fromEditor))).toBe('Our trailers\n\nBuilt to last\nsince 1990\n\nOne');
    expect(plainText(toRichText(fromEditor), { oneLine: true })).toBe('Our trailers Built to last since 1990 One');
    expect(plainText(undefined)).toBe('');
  });
});

describe('fields.richText', () => {
  const brick = defineBrick({
    name: 'story',
    schema: {
      body: fields.richText({ label: 'Body', required: true }),
      note: fields.richText({ label: 'Note', default: 'Hello', formats: ['bold', 'link'] }),
    },
    component: () => null,
  });

  it('describes itself to the admin', () => {
    expect(fieldInfo(brick.schema.note)).toMatchObject({ kind: 'richText', label: 'Note', formats: ['bold', 'link'] });
    expect(fieldInfo(brick.schema.body)?.formats).toEqual(['bold', 'italic', 'link', 'heading', 'list', 'quote']);
  });

  it('defaults to an empty document, or its default as rich text', () => {
    expect(defaultOf(brick.schema.body)).toEqual({ type: 'doc', content: [] });
    expect(defaultOf(brick.schema.note)).toEqual({ type: 'doc', content: [{ type: 'paragraph', content: [text('Hello')] }] });
    // Fresh each time.
    expect(defaultOf(brick.schema.note)).not.toBe(defaultOf(brick.schema.note));
  });

  it('validates to the cleaned document', () => {
    const result = brick.validate({ body: fromEditor, note: 'Plain' });
    expect(result.success).toBe(true);
    if (result.success) {
      expect((result.data.body as RichTextDoc).content).toHaveLength(3);
      expect(result.data.note).toEqual({ type: 'doc', content: [{ type: 'paragraph', content: [text('Plain')] }] });
    }
  });

  it('requires some text when required', () => {
    const result = brick.validate({ body: { type: 'doc', content: [{ type: 'paragraph' }] } });
    expect(result).toMatchObject({ success: false, issues: [{ path: ['body'], message: 'Body is required' }] });
  });

  it('rejects other values, and normalize replaces them with the default', () => {
    expect(brick.validate({ body: 3 }).success).toBe(false);
    expect(brick.normalize({ body: 3 }).body).toEqual({ type: 'doc', content: [] });
    // An empty required value is kept for the preview.
    expect(brick.normalize({ body: '' }).body).toEqual({ type: 'doc', content: [] });
    expect(brick.normalize({ body: 'Typed' }).body).toEqual({ type: 'doc', content: [{ type: 'paragraph', content: [text('Typed')] }] });
  });
});
