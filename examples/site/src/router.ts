// The app's routes. Documents get theirs from the layouts: each collection's
// `url`, the pattern the admin's preview links and the sitemap use too.
// Static segments win over /:slug, and the pages collection can't take them
// as slugs. Admin routes are lazy so editor code stays out of the public
// pages' bundle.
import { docRoutes } from '@mortar-kit/core/site';
import { createRouter } from '@solidjs/router';
import { lazy } from 'solid-js';

import { bricks } from './bricks/index.ts';
import { layouts } from './layouts/index.tsx';
import { NotFound } from './layouts/NotFound.tsx';
import Posts from './routes/posts.tsx';

export const Router = createRouter({
  routes: [
    ...docRoutes({ layouts, bricks, notFound: NotFound }),
    { path: '/posts', component: Posts },
    { path: '/admin', component: lazy(() => import('./routes/admin.tsx')) },
    { path: '/admin/preview', component: lazy(() => import('./routes/admin-preview.tsx')) },
    { path: '/admin/sign-in', component: lazy(() => import('./routes/sign-in.tsx')) },
  ],
});
