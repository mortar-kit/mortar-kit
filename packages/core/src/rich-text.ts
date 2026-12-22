// Rich text values (`fields.richText`): a small document of paragraphs,
// headings, lists and quotes with bold, italic and links, stored as the
// JSON the admin's TipTap editor writes (ProseMirror's document shape).
// Everything that reaches a page passes `toRichText` first: it keeps only
// the nodes, marks and attributes Mortar renders, drops unsafe links, and
// turns a plain string (a field that used to be a textarea) into
// paragraphs. Rendering builds elements, never HTML strings, so stored
// text can't inject markup.
import { isLink } from './link.ts';

/** The formatting an editor can apply. Paragraphs and line breaks are always allowed. */
export type RichTextFormat = 'bold' | 'italic' | 'link' | 'heading' | 'list' | 'quote';

/** Every format, the default for `fields.richText`. */
export const RICH_TEXT_FORMATS: readonly RichTextFormat[] = ['bold', 'italic', 'link', 'heading', 'list', 'quote'];

/** A mark on a run of text. */
export type RichTextMark = { type: 'bold' } | { type: 'italic' } | { type: 'link'; attrs: { href: string } };

/** Inline content: text with its marks, or a line break. */
export type RichTextInline = { type: 'text'; text: string; marks?: RichTextMark[] } | { type: 'hardBreak' };

/** A block of a rich text document. */
export type RichTextBlock =
  | { type: 'paragraph'; content?: RichTextInline[] }
  | { type: 'heading'; attrs: { level: 2 | 3 }; content?: RichTextInline[] }
  | { type: 'bulletList'; content: RichTextListItem[] }
  | { type: 'orderedList'; attrs?: { start: number }; content: RichTextListItem[] }
  | { type: 'blockquote'; content: RichTextBlock[] };

/** One item of a list: its blocks (a paragraph, perhaps a nested list). */
export interface RichTextListItem {
  type: 'listItem';
  content: RichTextBlock[];
}

/** The value of a `fields.richText`: a document of blocks. `{ type: 'doc', content: [] }` is empty. */
export interface RichTextDoc {
  type: 'doc';
  content: RichTextBlock[];
}

/** An empty document. */
export function emptyRichText(): RichTextDoc {
  return { type: 'doc', content: [] };
}

type Allowed = ReadonlySet<RichTextFormat>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const childrenOf = (node: Record<string, unknown>): unknown[] => (Array.isArray(node.content) ? node.content : []);

const MARK_ORDER: readonly RichTextMark['type'][] = ['link', 'bold', 'italic'];

function cleanMarks(marks: unknown, allowed: Allowed): RichTextMark[] {
  if (!Array.isArray(marks)) return [];
  const out: RichTextMark[] = [];
  const seen = new Set<string>();
  for (const mark of marks) {
    if (!isRecord(mark) || typeof mark.type !== 'string' || seen.has(mark.type)) continue;
    if (mark.type === 'bold' && allowed.has('bold')) out.push({ type: 'bold' });
    else if (mark.type === 'italic' && allowed.has('italic')) out.push({ type: 'italic' });
    else if (mark.type === 'link' && allowed.has('link')) {
      const href = isRecord(mark.attrs) && typeof mark.attrs.href === 'string' ? mark.attrs.href.trim() : '';
      // An unsafe or empty link keeps its text, without the link.
      if (href !== '' && isLink(href)) out.push({ type: 'link', attrs: { href } });
      else continue;
    } else continue;
    seen.add(mark.type);
  }
  // One order for the same marks, links outermost.
  return out.sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type));
}

function cleanInline(nodes: unknown[], allowed: Allowed): RichTextInline[] {
  const out: RichTextInline[] = [];
  for (const node of nodes) {
    if (!isRecord(node)) continue;
    if (node.type === 'hardBreak') out.push({ type: 'hardBreak' });
    else if (node.type === 'text' && typeof node.text === 'string' && node.text !== '') {
      const marks = cleanMarks(node.marks, allowed);
      out.push(marks.length > 0 ? { type: 'text', text: node.text, marks } : { type: 'text', text: node.text });
    } else {
      // Inline nodes Mortar doesn't render keep their text.
      out.push(...cleanInline(childrenOf(node), allowed));
    }
  }
  return out;
}

const paragraph = (content: RichTextInline[]): RichTextBlock => (content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' });

function cleanListItems(nodes: unknown[], allowed: Allowed): RichTextListItem[] {
  return nodes.flatMap((node) => {
    if (!isRecord(node)) return [];
    const content = cleanBlocks(node.type === 'listItem' ? childrenOf(node) : [node], allowed);
    return content.length > 0 ? [{ type: 'listItem' as const, content }] : [];
  });
}

function cleanBlocks(nodes: unknown[], allowed: Allowed): RichTextBlock[] {
  const out: RichTextBlock[] = [];
  for (const node of nodes) {
    if (!isRecord(node)) continue;
    const children = childrenOf(node);
    switch (node.type) {
      case 'paragraph':
        out.push(paragraph(cleanInline(children, allowed)));
        break;
      case 'heading': {
        const content = cleanInline(children, allowed);
        if (!allowed.has('heading')) {
          out.push(paragraph(content));
          break;
        }
        const asked = isRecord(node.attrs) && typeof node.attrs.level === 'number' ? node.attrs.level : 2;
        // h1 belongs to the page; deeper levels fold into h3.
        const level = asked <= 2 ? 2 : 3;
        out.push(content.length > 0 ? { type: 'heading', attrs: { level }, content } : { type: 'heading', attrs: { level } });
        break;
      }
      case 'bulletList':
      case 'orderedList': {
        const items = cleanListItems(children, allowed);
        if (!allowed.has('list')) {
          out.push(...items.flatMap((item) => item.content));
        } else if (items.length > 0) {
          if (node.type === 'bulletList') out.push({ type: 'bulletList', content: items });
          else {
            const start = isRecord(node.attrs) && Number.isInteger(node.attrs.start) && (node.attrs.start as number) > 1 ? (node.attrs.start as number) : 1;
            out.push(start > 1 ? { type: 'orderedList', attrs: { start }, content: items } : { type: 'orderedList', content: items });
          }
        }
        break;
      }
      case 'blockquote': {
        const content = cleanBlocks(children, allowed);
        if (!allowed.has('quote')) out.push(...content);
        else if (content.length > 0) out.push({ type: 'blockquote', content });
        break;
      }
      case 'listItem':
        out.push(...cleanBlocks(children, allowed));
        break;
      case 'text':
      case 'hardBreak':
        out.push(paragraph(cleanInline([node], allowed)));
        break;
      default:
        // Blocks Mortar doesn't render (code blocks, rules, tables…) keep their text as paragraphs.
        out.push(...cleanBlocks(children, allowed));
    }
  }
  return out;
}

/** Plain text as paragraphs: blank lines separate them, single line breaks stay. */
function fromPlainText(text: string): RichTextDoc {
  const content = text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) =>
      paragraph(block.split('\n').flatMap((line, index): RichTextInline[] => (index === 0 ? [{ type: 'text', text: line }] : [{ type: 'hardBreak' }, { type: 'text', text: line }])).filter((n) => n.type !== 'text' || n.text !== '')),
    );
  return { type: 'doc', content };
}

/**
 * A clean rich text document from anything: a document (keeping only the
 * nodes, marks and attributes Mortar renders, and only `formats`), or a
 * plain string (paragraphs split at blank lines, so a field that was a
 * `textarea` keeps its text). Anything else is empty. Trailing empty
 * paragraphs are dropped.
 */
export function toRichText(value: unknown, formats: readonly RichTextFormat[] = RICH_TEXT_FORMATS): RichTextDoc {
  if (typeof value === 'string') return fromPlainText(value);
  if (!isRecord(value) || value.type !== 'doc') return emptyRichText();
  const content = cleanBlocks(childrenOf(value), new Set(formats));
  while (content.length > 0) {
    const last = content.at(-1)!;
    if (last.type === 'paragraph' && !last.content) content.pop();
    else break;
  }
  return { type: 'doc', content };
}

/** True for a string or a `{ type: 'doc' }` object: what `toRichText` can read. */
export function isRichTextInput(value: unknown): boolean {
  return typeof value === 'string' || (isRecord(value) && value.type === 'doc');
}

function inlineText(nodes: readonly RichTextInline[] | undefined): string {
  return (nodes ?? []).map((n) => (n.type === 'text' ? n.text : '\n')).join('');
}

function blockTexts(blocks: readonly RichTextBlock[]): string[] {
  return blocks.flatMap((block) => {
    switch (block.type) {
      case 'paragraph':
      case 'heading':
        return [inlineText(block.content)];
      case 'bulletList':
      case 'orderedList':
        return block.content.flatMap((item) => blockTexts(item.content));
      case 'blockquote':
        return blockTexts(block.content);
    }
  });
}

/**
 * The text of a rich text value, with blocks separated by a blank line and
 * no formatting: for meta descriptions, summaries, search and emails.
 * Pass `{ oneLine: true }` to collapse it into a single line.
 */
export function plainText(value: RichTextDoc | string | null | undefined, options: { oneLine?: boolean } = {}): string {
  const doc = typeof value === 'string' || !value ? toRichText(value ?? '') : value;
  const text = blockTexts(doc.content)
    .map((t) => t.trim())
    .filter(Boolean)
    .join('\n\n');
  return options.oneLine ? text.replace(/\s+/g, ' ').trim() : text;
}
