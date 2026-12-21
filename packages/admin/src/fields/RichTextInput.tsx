// The input of a `fields.richText`: a toolbar (bold, italic, headings,
// lists, quote, link) over a TipTap editor. TipTap loads when the first
// such input shows (rich-text-editor.ts). Each change writes the cleaned
// document (`toRichText`) to the form, so the preview and the saved value
// hold only what Mortar renders; a value that changes from outside (undo,
// another entry) is loaded into the editor without writing it back.
import { isLink, RICH_TEXT_FORMATS, toRichText, type FieldInfo, type RichTextFormat } from '@mortar-kit/core';
import type { Editor } from '@tiptap/core';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, For, Show } from 'solid-js';

import common from '../common.module.css';
import { LinkIcon, ListIcon, NumberedListIcon, QuoteIcon } from '../icons.tsx';
import type { Path } from '../state.ts';
import fieldStyles from './FieldInput.module.css';
import styles from './RichTextInput.module.css';
import { useForm } from './context.ts';

export interface RichTextInputProps {
  info: FieldInfo;
  path: Path;
  value: unknown;
}

/** A toolbar button: what it shows, when it's pressed, and what it does. */
interface Tool {
  format: RichTextFormat;
  label: string;
  shortcut?: string;
  icon: () => JSX.Element;
  active: (editor: Editor) => boolean;
  run: (editor: Editor) => void;
}

const TOOLS: readonly Tool[] = [
  {
    format: 'bold',
    label: 'Bold',
    shortcut: 'Ctrl+B',
    icon: () => <b>B</b>,
    active: (e) => e.isActive('bold'),
    run: (e) => e.chain().focus().toggleBold().run(),
  },
  {
    format: 'italic',
    label: 'Italic',
    shortcut: 'Ctrl+I',
    icon: () => <i>I</i>,
    active: (e) => e.isActive('italic'),
    run: (e) => e.chain().focus().toggleItalic().run(),
  },
  {
    format: 'heading',
    label: 'Heading',
    icon: () => <span>H2</span>,
    active: (e) => e.isActive('heading', { level: 2 }),
    run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    format: 'heading',
    label: 'Subheading',
    icon: () => <span>H3</span>,
    active: (e) => e.isActive('heading', { level: 3 }),
    run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(),
  },
  {
    format: 'list',
    label: 'Bulleted list',
    icon: ListIcon,
    active: (e) => e.isActive('bulletList'),
    run: (e) => e.chain().focus().toggleBulletList().run(),
  },
  {
    format: 'list',
    label: 'Numbered list',
    icon: NumberedListIcon,
    active: (e) => e.isActive('orderedList'),
    run: (e) => e.chain().focus().toggleOrderedList().run(),
  },
  {
    format: 'quote',
    label: 'Quote',
    icon: QuoteIcon,
    active: (e) => e.isActive('blockquote'),
    run: (e) => e.chain().focus().toggleBlockquote().run(),
  },
];

/** A rich text field: label, toolbar, editor, help and validation message. */
export function RichTextInput(props: RichTextInputProps) {
  const form = useForm();
  const id = () => `mortar-rich-${props.path.join('-')}`;
  const formats = (): readonly RichTextFormat[] => props.info.formats ?? RICH_TEXT_FORMATS;
  const [editor, setEditor] = createSignal<Editor | undefined>(undefined);
  // Bumped on every editor transaction, so the toolbar re-reads its state.
  const [tick, setTick] = createSignal(0);
  const [linking, setLinking] = createSignal(false);
  const [href, setHref] = createSignal('');
  const [linkIssue, setLinkIssue] = createSignal<string | undefined>(undefined);
  let host: HTMLDivElement | undefined;
  let addressInput: HTMLInputElement | undefined;
  /** The value this input last wrote (JSON), to tell its own writes from outside changes. */
  let written = '';

  const openLink = () => {
    const e = editor();
    if (!e) return;
    setHref(String(e.getAttributes('link').href ?? ''));
    setLinkIssue(undefined);
    setLinking(true);
  };

  // Creates the editor once the host element exists, again if the formats change.
  createEffect(
    () => ({ formats: formats(), labelId: `${id()}-label`, editorClass: styles.content ?? '' }),
    (config) => {
      let disposed = false;
      let created: Editor | undefined;
      void import('./rich-text-editor.ts').then(({ createRichTextEditor }) => {
        if (disposed || !host) return;
        created = createRichTextEditor({
          element: host,
          formats: config.formats,
          attributes: { 'aria-labelledby': config.labelId, 'aria-multiline': 'true', role: 'textbox', class: config.editorClass },
          onChange: (json) => {
            const doc = toRichText(json, config.formats);
            written = JSON.stringify(doc);
            form.setValue(props.path, doc);
          },
          onTransaction: () => setTick((n) => n + 1),
          onLinkShortcut: openLink,
        });
        setEditor(created);
      });
      return () => {
        disposed = true;
        created?.destroy();
        setEditor(undefined);
      };
    },
  );

  // Loads the field's value into the editor when it changes from outside.
  createEffect(
    () => ({ editor: editor(), doc: toRichText(props.value, formats()) }),
    ({ editor: e, doc }) => {
      if (!e) return;
      const json = JSON.stringify(doc);
      if (json === written) return;
      written = json;
      if (json !== JSON.stringify(toRichText(e.getJSON(), formats()))) e.commands.setContent(doc, { emitUpdate: false });
    },
  );

  const isActive = (tool: Tool) => {
    tick();
    const e = editor();
    return e ? tool.active(e) : false;
  };
  const linkActive = () => {
    tick();
    return editor()?.isActive('link') ?? false;
  };

  const applyLink = () => {
    const e = editor();
    if (!e) return;
    // The input itself: a signal read could still hold the text from before the last keystroke.
    const value = (addressInput?.value ?? href()).trim();
    if (value === '') {
      e.chain().focus().extendMarkRange('link').unsetLink().run();
    } else if (!isLink(value)) {
      setLinkIssue('Use an http(s) address, or a path on this site starting with /.');
      return;
    } else if (e.state.selection.empty && !e.isActive('link')) {
      // Nothing selected: insert the address itself as the link's text.
      e.chain().focus().insertContent({ type: 'text', text: value, marks: [{ type: 'link', attrs: { href: value } }] }).run();
    } else {
      e.chain().focus().extendMarkRange('link').setLink({ href: value }).run();
    }
    setLinking(false);
  };

  const removeLink = () => {
    editor()?.chain().focus().extendMarkRange('link').unsetLink().run();
    setLinking(false);
  };

  return (
    <div class={fieldStyles.field} role="group" aria-labelledby={`${id()}-label`}>
      <span class={fieldStyles.label} id={`${id()}-label`}>
        {props.info.label}
        <Show when={props.info.required}>
          <span class={fieldStyles.required} aria-hidden="true">
            {' '}
            *
          </span>
        </Show>
      </span>
      <div class={styles.box} aria-invalid={form.issue(props.path) ? 'true' : undefined}>
        <div class={styles.toolbar} role="toolbar" aria-label={`${props.info.label} formatting`}>
          <For each={TOOLS.filter((tool) => formats().includes(tool.format))}>
            {(tool) => (
              <button
                type="button"
                class={styles.tool}
                aria-label={tool.label}
                title={tool.shortcut ? `${tool.label} (${tool.shortcut})` : tool.label}
                aria-pressed={isActive(tool) ? 'true' : 'false'}
                disabled={!editor()}
                onClick={() => {
                  const e = editor();
                  if (e) tool.run(e);
                }}
              >
                {tool.icon()}
              </button>
            )}
          </For>
          <Show when={formats().includes('link')}>
            <button
              type="button"
              class={styles.tool}
              aria-label="Link"
              title="Link (Ctrl+K)"
              aria-pressed={linkActive() ? 'true' : 'false'}
              aria-expanded={linking() ? 'true' : 'false'}
              disabled={!editor()}
              onClick={() => (linking() ? setLinking(false) : openLink())}
            >
              <LinkIcon />
            </button>
          </Show>
        </div>
        <Show when={linking()}>
          {/* Not a <form>: the inspector may already be one. Enter applies. */}
          <div class={styles.linkForm}>
            <input
              type="text"
              class={fieldStyles.input}
              inputmode="url"
              aria-label="Link address"
              placeholder="https://… or /page"
              value={href()}
              aria-invalid={linkIssue() ? 'true' : undefined}
              ref={(el) => {
                addressInput = el;
                queueMicrotask(() => el.focus());
              }}
              onInput={(e) => {
                setHref(e.currentTarget.value);
                setLinkIssue(undefined);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyLink();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setLinking(false);
                  editor()?.commands.focus();
                }
              }}
            />
            <button type="button" class={common.button} onClick={applyLink}>
              Apply
            </button>
            <Show when={linkActive()}>
              <button type="button" class={common.button} onClick={removeLink}>
                Remove
              </button>
            </Show>
          </div>
          <Show when={linkIssue()}>{(message) => <small class={common.issue}>{message()}</small>}</Show>
        </Show>
        <div class={styles.editor} ref={(el) => (host = el)} data-loading={editor() ? undefined : ''} />
      </div>
      <Show when={props.info.help}>
        <small class={fieldStyles.help}>{props.info.help}</small>
      </Show>
      <Show when={form.issue(props.path)}>{(message) => <small class={common.issue}>{message()}</small>}</Show>
    </div>
  );
}
