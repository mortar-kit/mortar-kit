# Changelog

All `@mortar-kit` packages release together, at the same version. Each
release lists what it adds and, under **Upgrading**, anything that can stop
an existing site from building or starting.

## 0.5.0 (2026-12-22)

Less to write for each site: one Vite preset, layouts declared once for
routes and the preview, rich text, site settings, and hidden documents.
They come from reviewing the first real sites built with Mortar. Nothing
in this release breaks an existing site.

### Added

- `fields.richText({ label, formats?, required? })`: formatted text that
  editors write with a toolbar in the admin (a [TipTap](https://tiptap.dev)
  editor, loaded only when a form has a rich text field). Paragraphs and
  line breaks always; bold, italic, links, headings (h2, h3), lists and
  quotes as `formats` allow. It is stored as a small JSON document
  (`RichTextDoc`) holding only what Mortar renders, with unsafe links
  dropped. Render it with `<RichText value class>`, which builds elements
  rather than setting HTML, and get its text with `plainText(value)` (for
  meta descriptions and emails). A plain string reads as paragraphs, so a
  `fields.textarea` can become a `fields.richText` without migrating
  stored content.
- `defineCollection({ single: true })` for content that is one document,
  such as site settings: the admin opens its form straight from the rail
  (no list, slug, new or delete), its id and slug are the collection's
  name, and `useSingle(collection)` in layouts (or
  `content.single(collection)` in a brick's `load`) reads it, with the
  fields' defaults until it is first saved.
- `defineCollection({ publishable: true })`: editors take a document off
  the site without deleting it, with a **Published** switch in the admin's
  top bar; its lists mark hidden documents. `content.list`, `content.get`,
  the sitemap and brick forms leave hidden documents out, for signed-in
  editors on the site too. `list(collection, { hidden: true })` and
  `get(collection, { slug, hidden: true })` include them, which the content
  server allows editors only. Documents already stored stay published.
- `defineLayout(collection, component)`: how a collection's documents
  render as pages, declared once with typed fields. `docRoutes({ layouts,
  bricks, notFound })` (`@mortar-kit/core/site`) makes the routes of every
  collection with a `url`, with the `home` page at its prefix and a 404
  for missing or hidden documents, and `<PreviewPage layouts={layouts}>`
  previews with the same list. `<DocPage>` renders one document in its
  layout, for routes of your own. Routes and previews written by hand keep
  working.
- `mortarSite({ theme })` in `@mortar-kit/admin/vite`: the Vite setup of a
  whole site. It includes `@solidjs/vite-plugin`, writes the server and
  client entries (public pages without JavaScript, islands included), and
  turns the `server` your `src/server/mortar.ts` exports into server
  functions, which the app reaches through `virtual:mortar`. A site no
  longer needs its own entry files, `Root.tsx`, `ErrorPage.tsx`,
  `islands.ts`, `actions.ts`, `content.ts`, `server-functions-setup.ts` or
  `'use server'` content module. Optional: existing sites keep working as
  they are. See **Upgrading** to switch.
- `createContentServer` also returns `runAction` (brick forms, limited per
  client to 10 posts in 10 minutes; `actions: { context, rateLimit,
  clientKey }`), `getUser` and `getSignInMethods`.
- `<SignInRoute>` in `@mortar-kit/admin/router`: the sign-in page as a route.
- `@mortar-kit/core/site`: `siteClient(server)` and
  `routerBrickActions(run)`, the same wiring for sites that don't use
  `mortarSite`.
- `clientAddress` and `createLimiter` are exported from `@mortar-kit/core`
  (still from `@mortar-kit/auth` too).
- `isLink(value)`: the check `fields.url` uses (http(s) URLs and site
  paths), for sites that take links elsewhere.

### Upgrading

Nothing has to change. To move document routes to `docRoutes`: give each
layout component `LayoutProps<typeof collection>` (`props.doc` and
`props.children`), list them with `defineLayout`, pass the list to
`docRoutes` and `<PreviewPage layouts>`, and delete the route files that
only read a document and rendered its layout. `/home` then answers 404
where it used to repeat `/`.

To move an existing site to `mortarSite()`:

1. In `vite.config.ts`, replace `solid({...})` and `mortarKit({...})` with
   `mortarSite({ theme })`, and drop `ssr: { noExternal: true }`.
2. Export `server` from `src/server/mortar.ts`, and pass what brick actions
   need there: `createContentServer({ content, auth, actions: { context } })`.
   Your own form limit can go.
3. Delete `entry-server.tsx`, `entry-client.tsx`, `Root.tsx`,
   `ErrorPage.tsx`, `islands.ts`, `actions.ts` (move its `ActionContext`
   types beside the mailer), `content.ts`, `server-functions-setup.ts`,
   `server/content.ts` and `server/session.ts`. Import from `virtual:mortar`
   instead: `adminContent` is now `content`, `getMethods` is
   `getSignInMethods`.
4. Take `ContentContext` and `BrickActionsContext` out of `App.tsx`.
5. If interactive bricks aren't in `src/bricks/`, in files named after them,
   set `mortarSite({ bricks })`.
6. Add `/// <reference types="@mortar-kit/admin/virtual-modules" />` to a
   `.d.ts` file in `src`.

## 0.4.0 (2026-12-16)

This release fixes eight security issues found in a review of sign-in and
the content server. Upgrade every site.

> **Before you deploy:** production sites with email sign-in through
> `authFromEnv` must set `MORTAR_BASE_URL` (e.g. `https://example.com`),
> or the server refuses to start. See **Upgrading** below.

### Security

- The content server's `get` and `list` no longer hand private data to
  visitors. Fields marked `private: true` (on a collection or a brick)
  come back at their defaults unless an editor is signed in, and visitors
  can't filter or sort by them. Before, anyone could read them, such as a
  contact form's "Send to" address, with one request.
- `defineCollection({ private: true })` keeps a whole collection to
  editors: `list` answers `[]` and `get` null to everyone else. Mark the
  collection `allowMembers` reads (`members`) private, or visitors can
  list your editors' addresses and roles.
- Email sign-in counts tries one at a time per address, so guesses sent
  together can't get past the five allowed, and a sign-in that used up
  its tries stays locked (no new code is sent) until it expires. Before,
  a burst of guesses got about 30 tries per code and a fresh code could
  be asked for at once, so a 6-digit code could be brute forced. The
  sign-in page shows the new `locked` error.
- `authFromEnv` needs `MORTAR_BASE_URL` for email sign-in outside
  development. Without it, an emailed link took its host from the
  request's `Host` header, so anyone could have the real admin's sign-in
  email link to their own site.
- The sign-in rate limit keys clients by the last `X-Forwarded-For` entry
  (the one the proxy added), else `X-Real-IP`, as the new
  `clientAddress(request)` does. It took the first entry, which the client
  sets itself, so the limit could be dodged.
- Signing out ends every session of that person, a copied cookie too,
  when `createAuth` has a `sessions` store (`authFromEnv` uses its
  `store`). Before, sessions were only the signed cookie, so one copied
  before sign-out kept working for 14 days. Sessions now carry `iat`;
  older cookies stay valid until their person signs out.
- In development, `authFromEnv` without `MORTAR_AUTH_SECRET` signs with a
  random secret, not a published one, so a reachable dev server doesn't
  accept forged sessions. Restarting the dev server signs you out.
- The email method answers before the mailer does, so how long a request
  takes no longer tells which addresses may sign in. A failed email is
  logged and its sign-in dropped, and the page no longer shows `failed`
  for it.
- `returnTo` refuses whitespace and control characters: a tab made
  `/<tab>/evil.example` pass as a path, and browsers then followed it to
  another site after signing in.

### Upgrading

- Production sites with email sign-in through `authFromEnv` must set
  `MORTAR_BASE_URL` (e.g. `https://example.com`), or the server refuses to
  start. With `createAuth` directly, pass `baseUrl`.
- If a site signs in with `allowMembers`, add `private: true` to the
  collection it reads (e.g. `members`), or visitors can still list your
  editors' addresses and roles.
- If a proxy in front of your site sets only `X-Real-IP` and passes the
  client's own `X-Forwarded-For` through, pass `clientKey` to
  `createMiddleware`.

### Fixed

- In a build, `createRender` links the CSS of the app tree that the client
  entry loads with `import()` (an entry-client's `import('./Root.tsx')`),
  so a site's global stylesheet, imported by its App, is on every page.
  Before, public pages in production had none of it; the dev server was
  unaffected. `withShellCss(manifest)` (`@mortar-kit/core/render`) is the
  step on its own.

## 0.3.0 (2026-11-24)

These come from feedback on a site built with 0.2.0.

### Added

- `createContentServer({ canWrite })` decides each write per user and
  collection. `false` answers 403 "Not allowed". `allowMembers({ fields: ['role'] })`
  copies member fields onto the user. (#29)
- `useRenderedPage()` gives the app the page's CSP nonce and whether it
  hydrates, for its own scripts. (#32)
- `createMiddleware` takes `headers`, `sitemap`, `robots` and `dev`. The
  sign-in rate limit counts sending a code and trying one separately.
  `sitemap()` takes `lastmod`. (#33)

### Fixed

- The admin shows a thrown Response's text, not "[object Response]".
  Deletes that throw no longer fail silently. (#31)

### Upgrading

- **`MORTAR_ADMINS` with `authorize`.** `authFromEnv` used to ignore
  `MORTAR_ADMINS` when you passed `authorize`. Now it lets both in. If you
  set the variable and rely on `authorize` alone, unset the variable. (#30)
- **New default headers.** `createMiddleware` now sends
  `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff` and
  `Referrer-Policy: strict-origin-when-cross-origin`. If another site
  frames yours, pass `headers: { 'X-Frame-Options': null }`. The CSP is now
  off on the dev server by default (`csp: true` turns it back on). (#33)

## 0.2.0 (2026-11-23)

0.2 takes over most of the code a site used to write around Mortar: server
functions, middleware, auth setup, the server entry, the sitemap.

### Added

- **`createContentServer({ content, auth })`** (`@mortar-kit/core/server`)
  returns the content functions for your `'use server'` module, with every
  write behind `auth.require`. **`contentClient(server, …)`** (main entry)
  builds the cached `source`, `freshSource` and the admin's `content` from
  them. It also sets the server-function upload limit from
  `createContent`'s `assets.maxSize`.
- **`createMiddleware({ auth, blobs })`** (`@mortar-kit/auth`): one
  `start.middleware` that rate-limits sign-in, runs the auth routes and the
  `/admin` guard, serves uploads, and sends a nonce CSP.
- **`authFromEnv({ store })`**: `createAuth` built from environment
  variables (see Upgrading). Also **`resendMailer`**, and
  **`allowMembers({ content, collection })`**, which signs people in from
  a collection of your own.
- **`createRender({ manifest, app })`** (`@mortar-kit/core/render`) and
  **`<ClientScripts>`**: public pages ship no JavaScript, and only `hydrate`
  paths hydrate (`['/admin']` by default).
- **Brick actions**: `defineBrick({ action })`, `<ActionForm>`,
  `props.submission` and `Content.runAction`. A brick handles its own form,
  with or without JavaScript.
- **Islands**: `defineBrick({ interactive: true })` hydrates just that brick
  on a page that otherwise ships no JavaScript. Also `hydrateIslands`,
  `lazyBricks`, `islandActions`, and fields marked `private: true`.
- **Collection URLs**: `defineCollection({ url: '/posts/:slug', home? })`,
  `collection.urlOf(doc)`, `resolveUrl` (admin preview links), and
  `sitemap(content, collections, { origin })`.
- **`<AdminRoute>`** (`@mortar-kit/admin/router`) keeps the admin's location
  in the URL and adds the unsaved-changes leave guard.
- **`seed(content, docs)`** puts starter documents in empty collections.
- **Media library**: asset titles, alt text, folders and search.
- **Collection previews**: a collection without a preview layout previews
  as `DocPreview` (pass `collections` to `PreviewPage`).

### Fixed

- The admin preview's `list()` no longer crashes `createContent` when a GET
  sends its missing options as `null`.

### Upgrading from 0.1

The package APIs of 0.1 still work. What can break is the setup around them:

- **Environment variables.** If you move your auth setup to `authFromEnv`,
  it reads these names, all prefixed `MORTAR_` except the providers' own:

  | Variable | Use |
  | --- | --- |
  | `MORTAR_AUTH_SECRET` | Session signing key. Required in production. |
  | `MORTAR_ADMINS` | Addresses and `*@domain`s that may sign in, unless you pass `authorize`. |
  | `MORTAR_BASE_URL` | Public origin, behind a proxy. |
  | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in. Set both or neither. |
  | `RESEND_API_KEY`, `MORTAR_EMAIL_FROM` | Email sign-in through Resend. |

  If you set `RESEND_API_KEY` without `MORTAR_EMAIL_FROM`, **the server
  throws on startup**. A site that read its own `EMAIL_FROM` must rename
  it. Production also refuses to start without a secret, without someone
  who may sign in, or without any way to sign in. The dev fallbacks (a
  fixed secret, `admin@example.com`, emails printed to the console) apply
  only under Vite's dev server.
- **Hand-written glue you can delete.** Server functions that wrapped
  `content.list/get/save/…` become one-line re-exports of
  `createContentServer`. A custom middleware for auth, uploads and the CSP
  becomes `createMiddleware`. A custom entry-server with a styles-only
  manifest becomes `createRender`. A hand-made sitemap becomes `sitemap()`.
  Each replacement is in the docs (Storage, Sign-in, No JavaScript,
  Collections).
- **Upload limit.** `createContentServer` raises the server-function body
  limit itself. Import the module that calls it from the vite plugin's
  `serverFunctions.serverSetup`, and drop any limit you set by hand.
- **Installing.** pnpm can refuse a release in its first day (see
  "Installing new releases" below).

## 0.1.0 (2026-11-23)

The first release on npm: `@mortar-kit/core`, `@mortar-kit/admin`,
`@mortar-kit/auth` and the four admin themes.

## Installing new releases

Recent pnpm versions refuse packages published less than a day ago
(`minimumReleaseAge`). To install a Mortar release on the day it comes
out, exclude the packages in `pnpm-workspace.yaml`:

```yaml
minimumReleaseAgeExclude:
  - '@mortar-kit/*'
```
