// How a product renders: name, price, image and description, with a link
// to its category (read through the reference; nothing if it's missing).
import { plainText, RichText, useContent, type LayoutProps } from '@mortar-kit/core';
import { createMemo, Loading, Show } from 'solid-js';

import { categories, type products } from '../collections.ts';
import { formatPrice } from '../format.ts';
import { Head } from './Head.tsx';
import styles from './layouts.module.css';

export function ProductLayout(props: LayoutProps<typeof products>) {
  const content = useContent();
  const category = createMemo(() => (props.doc.fields.category ? content.get(categories, { id: props.doc.fields.category }) : null));
  return (
    <main>
      <article class={styles.product}>
        <Head title={props.doc.fields.name} description={plainText(props.doc.fields.description, { oneLine: true })} />
        <Show when={props.doc.fields.image.src}>
          <img class={styles.cover} src={props.doc.fields.image.src} alt={props.doc.fields.image.alt} />
        </Show>
        <div>
          <Loading>
            <Show when={category()}>
              {(c) => (
                <a class={styles.back} href={categories.urlOf(c())}>
                  {c().fields.name}
                </a>
              )}
            </Show>
          </Loading>
          <h1>{props.doc.fields.name}</h1>
          <p class={styles.price}>{formatPrice(props.doc.fields.price)}</p>
          <RichText value={props.doc.fields.description} class={styles.prose} />
        </div>
      </article>
    </main>
  );
}
