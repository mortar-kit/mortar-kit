// <RichText>: renders a `fields.richText` value as elements (p, h2, h3,
// ul, ol, blockquote, strong, em, a, br), never through innerHTML, so the
// stored text can't add markup. The value is cleaned again on the way in
// (`toRichText`), so data that skipped the schema renders safely too.
import type { JSX } from '@solidjs/web';
import { createMemo, For, Match, Show, Switch } from 'solid-js';

import { toRichText, type RichTextBlock, type RichTextDoc, type RichTextInline, type RichTextMark } from './rich-text.ts';

/** Props of `<RichText>`. */
export interface RichTextProps {
  /** The field's value. A plain string renders as paragraphs. */
  value: RichTextDoc | string | null | undefined;
  /** Class of the wrapping `<div>`, e.g. your prose styles. */
  class?: string;
}

/**
 * A rich text value inside a `<div>`: `<RichText value={props.data.body} class={styles.prose} />`.
 * Nothing is styled: give the class rules for its paragraphs, headings and lists.
 */
export function RichText(props: RichTextProps): JSX.Element {
  const doc = createMemo(() => toRichText(props.value ?? ''));
  return (
    <div class={props.class}>
      <Blocks blocks={doc().content} />
    </div>
  );
}

function Blocks(props: { blocks: readonly RichTextBlock[] }) {
  return <For each={props.blocks}>{(block) => <Block block={block} />}</For>;
}

function Block(props: { block: RichTextBlock }) {
  // Each branch reads the block narrowed to its type.
  const as = <T extends RichTextBlock['type']>(type: T) => (props.block.type === type ? (props.block as Extract<RichTextBlock, { type: T }>) : undefined);
  return (
    <Switch>
      <Match when={as('paragraph')}>
        {(p) => (
          <p>
            <Inline nodes={p().content} />
          </p>
        )}
      </Match>
      <Match when={as('heading')}>
        {(h) => (
          <Show
            when={h().attrs.level === 3}
            fallback={
              <h2>
                <Inline nodes={h().content} />
              </h2>
            }
          >
            <h3>
              <Inline nodes={h().content} />
            </h3>
          </Show>
        )}
      </Match>
      <Match when={as('bulletList')}>
        {(list) => (
          <ul>
            <For each={list().content}>
              {(item) => (
                <li>
                  <Blocks blocks={item.content} />
                </li>
              )}
            </For>
          </ul>
        )}
      </Match>
      <Match when={as('orderedList')}>
        {(list) => (
          <ol start={list().attrs?.start}>
            <For each={list().content}>
              {(item) => (
                <li>
                  <Blocks blocks={item.content} />
                </li>
              )}
            </For>
          </ol>
        )}
      </Match>
      <Match when={as('blockquote')}>
        {(quote) => (
          <blockquote>
            <Blocks blocks={quote().content} />
          </blockquote>
        )}
      </Match>
    </Switch>
  );
}

function Inline(props: { nodes: readonly RichTextInline[] | undefined }) {
  return (
    <For each={props.nodes ?? []}>
      {(node) => (
        <Show when={node.type === 'text' ? node : undefined} fallback={<br />}>
          {(text) => <Marked text={text().text} marks={text().marks ?? []} />}
        </Show>
      )}
    </For>
  );
}

/** `text` wrapped in its marks, outermost first. */
function Marked(props: { text: string; marks: readonly RichTextMark[] }): JSX.Element {
  const inner = () => <Marked text={props.text} marks={props.marks.slice(1)} />;
  return (
    <Show when={props.marks[0]} fallback={props.text}>
      {(mark) => (
        <Switch>
          <Match when={mark().type === 'link' && (mark() as Extract<RichTextMark, { type: 'link' }>)}>{(link) => <a href={link().attrs.href}>{inner()}</a>}</Match>
          <Match when={mark().type === 'bold'}>
            <strong>{inner()}</strong>
          </Match>
          <Match when={mark().type === 'italic'}>
            <em>{inner()}</em>
          </Match>
        </Switch>
      )}
    </Show>
  );
}
