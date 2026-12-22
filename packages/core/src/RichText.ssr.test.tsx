// <RichText> on the server: elements for every block and mark, escaped text,
// and no unsafe links.
import { renderToString } from '@solidjs/web';
import { describe, expect, it } from 'vitest';

import { RichText } from './RichText.tsx';

const text = (t: string, marks?: unknown[]) => (marks ? { type: 'text', text: t, marks } : { type: 'text', text: t });

/** The HTML without Solid's hydration keys. */
const render = (value: unknown, cls?: string) => renderToString(() => <RichText value={value as never} class={cls} />).replace(/ data-hk="[^"]*"/g, '');

describe('<RichText> on the server', () => {
  it('renders blocks and marks as elements', () => {
    const html = render(
      {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 3 }, content: [text('Title')] },
          { type: 'paragraph', content: [text('a '), text('b', [{ type: 'bold' }, { type: 'link', attrs: { href: '/x' } }]), { type: 'hardBreak' }, text('c', [{ type: 'italic' }])] },
          { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [text('item')] }] }] },
          { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [text('third')] }] }] },
          { type: 'blockquote', content: [{ type: 'paragraph', content: [text('quoted')] }] },
        ],
      },
      'prose',
    );
    expect(html).toBe(
      '<div class="prose"><h3>Title</h3><p>a <a href="/x"><strong>b</strong></a><br><em>c</em></p>' +
        '<ul><li><p>item</p></li></ul><ol start="3"><li><p>third</p></li></ol><blockquote><p>quoted</p></blockquote></div>',
    );
  });

  it('escapes text and drops unsafe links', () => {
    const html = render({ type: 'doc', content: [{ type: 'paragraph', content: [text('<script>x</script>', [{ type: 'link', attrs: { href: 'javascript:x' } }])] }] });
    expect(html).toContain('&lt;script>x&lt;/script>');
    expect(html).not.toContain('<a');
    expect(html).not.toContain('<script');
  });

  it('renders a plain string as paragraphs', () => {
    expect(render('One\n\nTwo')).toBe('<div><p>One</p><p>Two</p></div>');
  });
});
