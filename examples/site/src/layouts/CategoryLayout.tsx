// How a category renders: its name and intro, then its products.
import { useContent, type LayoutProps } from '@mortar-kit/core';
import { createMemo, Loading } from 'solid-js';

import { products, type categories } from '../collections.ts';
import { Head } from './Head.tsx';
import styles from './layouts.module.css';
import { ProductCards } from './ProductCards.tsx';

export function CategoryLayout(props: LayoutProps<typeof categories>) {
  const content = useContent();
  const items = createMemo(() => content.list(products, { where: { category: props.doc.id } }));
  return (
    <main>
      <section class={styles.category}>
        <Head title={props.doc.fields.name} description={props.doc.fields.intro} />
        <header class={styles.header}>
          <h1>{props.doc.fields.name}</h1>
          <p>{props.doc.fields.intro}</p>
        </header>
        <Loading fallback={<p class={styles.muted}>Loading products…</p>}>
          <ProductCards products={items()} />
        </Loading>
      </section>
    </main>
  );
}
