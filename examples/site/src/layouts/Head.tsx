// A document's title and description as head tags (@solidjs/meta), the
// title followed by the site's name (Site settings). The Document's own
// <title> is the fallback.
import { useSingle } from '@mortar-kit/core';
import { Meta, Title } from '@solidjs/meta';
import { Show } from 'solid-js';

import { settings } from '../collections.ts';

export function Head(props: { title: string; description?: string }) {
  const site = useSingle(settings);
  return (
    <>
      <Title>{`${props.title} · ${site().name}`}</Title>
      <Show when={props.description}>{(description) => <Meta name="description" content={description()} />}</Show>
    </>
  );
}
