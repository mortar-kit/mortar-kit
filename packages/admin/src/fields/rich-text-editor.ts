// The TipTap editor behind `fields.richText` inputs, set up for the
// formats the field allows. Loaded on demand (RichTextInput imports it
// dynamically), so TipTap and ProseMirror load only when a form has a rich
// text field. TipTap's own stylesheet isn't injected (a CSP may refuse
// inline styles); RichTextInput.module.css carries the rules it needs.
import { isLink, type RichTextFormat } from '@mortar-kit/core';
import { Editor, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';

/** Options of `createRichTextEditor`. */
export interface RichTextEditorOptions {
  /** Where the editable element goes. */
  element: HTMLElement;
  formats: readonly RichTextFormat[];
  /** Attributes of the editable element (aria-labelledby, class). */
  attributes: Record<string, string>;
  /** After each change to the document, with TipTap's JSON. */
  onChange(json: JSONContent): void;
  /** After every transaction, selection moves included (the toolbar's state). */
  onTransaction(): void;
  /** Ctrl/Cmd+K: open the link form. */
  onLinkShortcut(): void;
}

/** A TipTap editor for one rich text field. */
export function createRichTextEditor(o: RichTextEditorOptions): Editor {
  const has = (format: RichTextFormat) => o.formats.includes(format);
  return new Editor({
    element: o.element,
    injectCSS: false,
    extensions: [
      StarterKit.configure({
        bold: has('bold') ? {} : false,
        italic: has('italic') ? {} : false,
        heading: has('heading') ? { levels: [2, 3] } : false,
        bulletList: has('list') ? {} : false,
        orderedList: has('list') ? {} : false,
        listItem: has('list') ? {} : false,
        listKeymap: has('list') ? {} : false,
        blockquote: has('quote') ? {} : false,
        link: has('link')
          ? {
              openOnClick: false,
              autolink: true,
              defaultProtocol: 'https',
              // Mortar stores only http(s) and site-relative links.
              isAllowedUri: (url) => isLink(url),
              HTMLAttributes: { target: null, rel: null },
            }
          : false,
        // Not stored by Mortar.
        code: false,
        codeBlock: false,
        strike: false,
        underline: false,
        horizontalRule: false,
      }),
    ],
    editorProps: {
      attributes: o.attributes,
      handleKeyDown(_view, event) {
        if (has('link') && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
          o.onLinkShortcut();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => o.onChange(editor.getJSON()),
    onTransaction: () => o.onTransaction(),
  });
}
