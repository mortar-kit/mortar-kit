// How a page renders: its head tags, then its body.
import type { LayoutProps } from '@mortar-kit/core';

import type { pages } from '../collections.ts';
import { Head } from './Head.tsx';

export function PageLayout(props: LayoutProps<typeof pages>) {
  return (
    <main>
      <Head title={props.doc.fields.title} description={props.doc.fields.description} />
      {props.children}
    </main>
  );
}
