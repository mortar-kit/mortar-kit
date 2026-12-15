// createRender and stylesOnly: pages that don't hydrate keep their
// stylesheets but get no JavaScript, checked against Solid's real renderer
// (it reads the manifest); hydrating pages keep their scripts and nonce.
import type { DevAssetResolver, ViteManifest } from '@solidjs/vite-plugin';
import { createRequestEvent, renderToStream } from '@solidjs/web';
import { provideRequestEvent } from '@solidjs/web/storage';
import { describe, expect, it } from 'vitest';

import { ClientScripts, useRenderedPage } from './ClientScripts.tsx';
import { createRender, hydrateTest, stylesOnly, withShellCss } from './render.tsx';

const manifest = {
  _base: '/',
  'src/entry-client.tsx': { file: 'assets/entry.js', isEntry: true, css: ['assets/entry.css'], imports: ['_bricks.js'] },
  '_bricks.js': { file: 'assets/bricks.js', css: ['assets/bricks.css'], imports: ['_shared.js'] },
  '_shared.js': { file: 'assets/shared.js', imports: ['_bricks.js'] },
  'src/routes/admin.tsx': { file: 'assets/admin.js', isDynamicEntry: true, css: ['assets/admin.css'], imports: ['_shared.js'] },
} as unknown as ViteManifest; // the plugin's type rejects its own _base key

// An entry-client that loads the app tree with import(), as Mortar's sites
// do: the site's global CSS lives in the Root chunk, not in the entry.
const lazyRootManifest = {
  _base: '/',
  'src/entry-client.tsx': { file: 'assets/entry.js', isEntry: true, dynamicImports: ['src/Root.tsx', 'src/islands.ts'] },
  'src/Root.tsx': { file: 'assets/Root.js', isDynamicEntry: true, css: ['assets/Root.css'], imports: ['_bricks.js'], dynamicImports: ['src/routes/admin.tsx'] },
  'src/islands.ts': { file: 'assets/islands.js', isDynamicEntry: true, imports: ['_bricks.js'] },
  '_bricks.js': { file: 'assets/bricks.js', css: ['assets/bricks.css'] },
  'src/routes/admin.tsx': { file: 'assets/admin.js', isDynamicEntry: true, css: ['assets/admin.css'] },
} as unknown as ViteManifest;

function Page() {
  return (
    <html>
      <head>
        <title>Test</title>
      </head>
      <body>
        <p>Hello</p>
      </body>
    </html>
  );
}

/** Prints what useRenderedPage says, as an app's own script tag would read it. */
function Probe() {
  const page = useRenderedPage();
  return <meta name="probe" content={`hydrate=${page.hydrate} nonce=${page.nonce ?? ''}`} />;
}

/** A document with the client scripts in its head, as an app's would be. */
function Doc() {
  return (
    <html>
      <head>
        <ClientScripts />
        <Probe />
      </head>
      <body>
        <p>Hello</p>
      </body>
    </html>
  );
}

describe('stylesOnly', () => {
  it('folds the CSS of every import into each module and drops the imports', () => {
    const out = stylesOnly(manifest) as ViteManifest;
    expect(out._base).toBe('/');
    expect(out['src/entry-client.tsx']).toEqual({ file: 'assets/entry.js', isEntry: true, css: ['assets/entry.css', 'assets/bricks.css'] });
    expect(out['src/routes/admin.tsx']).toEqual({ file: 'assets/admin.js', isEntry: undefined, css: ['assets/admin.css', 'assets/bricks.css'] });
    expect(manifest['_bricks.js']?.imports).toEqual(['_shared.js']);
  });

  it('renders stylesheets without preloads or scripts', async () => {
    const full = await renderToStream(() => <Page />, { manifest });
    expect(full).toContain('rel="modulepreload"');

    const html = await renderToStream(() => <Page />, { manifest: stylesOnly(manifest), noScripts: true });
    expect(html).toContain('<link rel="stylesheet" href="/assets/entry.css">');
    expect(html).toContain('<link rel="stylesheet" href="/assets/bricks.css">');
    expect(html).not.toContain('modulepreload');
    expect(html).not.toContain('<script');
  });

  it('strips JS from a dev resolver, sync or async', async () => {
    const assets = { js: ['/src/a.tsx'], css: ['/src/a.css'] };
    const sync = stylesOnly({ resolve: () => assets, resolveSync: () => assets }) as DevAssetResolver;
    expect(sync.resolve('a')).toEqual({ js: [], css: ['/src/a.css'] });
    expect(sync.resolveSync('a')).toEqual({ js: [], css: ['/src/a.css'] });
    const async = stylesOnly({ resolve: async () => assets, resolveSync: () => assets }) as DevAssetResolver;
    expect(await async.resolve('a')).toEqual({ js: [], css: ['/src/a.css'] });
    const missing = stylesOnly({ resolve: () => null, resolveSync: () => assets }) as DevAssetResolver;
    expect(missing.resolve('a')).toBeNull();
  });
});

describe('withShellCss', () => {
  it("adds the CSS of the entry's dynamic imports to the entry, not lazy routes'", () => {
    const out = withShellCss(lazyRootManifest) as ViteManifest;
    expect(out['src/entry-client.tsx']?.css).toEqual(['assets/Root.css', 'assets/bricks.css']);
    expect(out['src/Root.tsx']).toBe(lazyRootManifest['src/Root.tsx']);
    expect(lazyRootManifest['src/entry-client.tsx']?.css).toBeUndefined();
    expect(withShellCss(manifest)).toBe(manifest);
  });
});

describe('createRender', () => {
  const createdRender = createRender({ manifest, app: () => <Doc /> });
  const context = { nonce: 'n0nce' } as Parameters<typeof createdRender>[1];
  // The plugin runs each render in the request's event scope.
  const render = (request: Request, ctx: typeof context) => provideRequestEvent(createRequestEvent(request), () => createdRender(request, ctx));

  it('sends public pages as plain HTML: stylesheets, no scripts', async () => {
    const html = await render(new Request('http://site.test/about'), context);
    expect(html).toContain('href="/assets/entry.css"');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('modulepreload');
    expect(html).not.toContain('_hk=');
  });

  it('tells the app how the page renders, with the nonce on static pages too', async () => {
    expect(await render(new Request('http://site.test/about'), context)).toContain('content="hydrate=false nonce=n0nce"');
    expect(await render(new Request('http://site.test/admin'), context)).toContain('content="hydrate=true nonce=n0nce"');
    const outside = await provideRequestEvent(Object.assign(createRequestEvent(new Request('http://site.test/')), { nonce: 'ev' }), () =>
      renderToStream(() => <Probe />),
    );
    expect(outside).toContain('content="hydrate=true nonce=ev"');
  });

  it("links the app tree's CSS when the entry loads it with import()", async () => {
    const lazyRender = createRender({ manifest: lazyRootManifest, app: () => <Doc /> });
    for (const path of ['/about', '/admin']) {
      const request = new Request(`http://site.test${path}`);
      const html = await provideRequestEvent(createRequestEvent(request), () => lazyRender(request, context));
      expect(html).toContain('href="/assets/Root.css"');
      expect(html).toContain('href="/assets/bricks.css"');
      expect(html).not.toContain('href="/assets/admin.css"');
    }
  });

  it('hydrates the admin, with the client entry and the nonce', async () => {
    const html = await render(new Request('http://site.test/admin/preview'), context);
    expect(html).toContain('src="/src/entry-client.tsx"');
    expect(html).toContain('nonce="n0nce"');
    expect(html).toContain('modulepreload');
  });
});

describe('hydrateTest', () => {
  it('matches prefixes by whole segments, in any case, with or without a trailing slash', () => {
    const test = hydrateTest(['/admin']);
    for (const path of ['/admin', '/admin/', '/admin/preview', '/Admin', '/ADMIN/Preview']) expect(test(path)).toBe(true);
    for (const path of ['/', '/about', '/administrator', '/x/admin']) expect(test(path)).toBe(false);
  });

  it('takes true, false or a function', () => {
    expect(hydrateTest(true)('/x')).toBe(true);
    expect(hydrateTest(false)('/admin')).toBe(false);
    expect(hydrateTest((p) => p === '/x')('/x')).toBe(true);
  });
});
