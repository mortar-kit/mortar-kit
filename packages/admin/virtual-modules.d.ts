// Types for the module `mortarSite` (@mortar-kit/admin/vite) provides. Add
// `/// <reference types="@mortar-kit/admin/virtual-modules" />` to one file
// of the site (vite-env.d.ts, say).

/** The site's client, over the server functions Mortar generates from `src/server/mortar.ts`. */
declare module 'virtual:mortar' {
  import type { SiteClient } from '@mortar-kit/core/site';

  type Client = SiteClient<import('@mortar-kit/admin').AdminUser>;

  /** Saved content for routes, layouts and bricks, read once per request. Already provided to `useContent()`. */
  export const source: Client['source'];
  /** Saved content read afresh each time, for the admin's preview. */
  export const freshSource: Client['freshSource'];
  /** Reads and writes for the admin (`<AdminRoute content>`). */
  export const content: Client['content'];
  /** Where brick forms post. Already provided to every `<PageView>`. */
  export const brickActions: Client['brickActions'];
  /** The signed-in editor, or null. */
  export const getUser: Client['getUser'];
  /** The ways to sign in (`<SignInRoute getMethods>`). */
  export const getSignInMethods: Client['getSignInMethods'];
}
