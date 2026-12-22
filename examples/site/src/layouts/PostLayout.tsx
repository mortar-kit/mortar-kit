// How a post renders: title, date and cover above its body.
import type { LayoutProps } from '@mortar-kit/core';
import { Show } from 'solid-js';

import type { posts } from '../collections.ts';
import { formatDate } from '../format.ts';
import { Head } from './Head.tsx';
import styles from './layouts.module.css';

export function PostLayout(props: LayoutProps<typeof posts>) {
  return (
    <main>
      <article>
        <Head title={props.doc.fields.title} description={props.doc.fields.excerpt} />
        <header class={styles.header}>
          <a class={styles.back} href="/posts">
            ← All posts
          </a>
          <h1>{props.doc.fields.title}</h1>
          <time datetime={props.doc.fields.date}>{formatDate(props.doc.fields.date)}</time>
          <Show when={props.doc.fields.cover.src}>
            <img class={styles.cover} src={props.doc.fields.cover.src} alt={props.doc.fields.cover.alt} />
          </Show>
        </header>
        {props.children}
      </article>
    </main>
  );
}
