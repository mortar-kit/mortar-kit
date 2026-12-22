// Each collection's layout, once: the site's routes (src/router.ts) and the
// admin's preview both render documents with these. Settings have none, so
// they preview as Mortar's default.
import { defineLayout, type AnyLayout } from '@mortar-kit/core';

import { categories, pages, posts, products } from '../collections.ts';
import { CategoryLayout } from './CategoryLayout.tsx';
import { PageLayout } from './PageLayout.tsx';
import { PostLayout } from './PostLayout.tsx';
import { ProductLayout } from './ProductLayout.tsx';

export const layouts: readonly AnyLayout[] = [
  defineLayout(pages, PageLayout),
  defineLayout(posts, PostLayout),
  defineLayout(products, ProductLayout),
  defineLayout(categories, CategoryLayout),
];
