// `mortarSite()`: everything a Mortar site needs in vite.config. It sets up
// `@solidjs/vite-plugin` (start mode, server functions) the way Mortar
// expects, picks the admin's theme, and provides the files every site would
// otherwise copy:
// - `virtual:mortar`, the site's client (`siteClient`), over a generated
//   "use server" module that exports the functions of the site's
//   `createContentServer`;
// - the server and client entries, so public pages ship no JavaScript.
//
// The generated modules have ids that look like files in `src/@mortar/`,
// though nothing is on disk there: the Solid plugin compiles "use server"
// only in `src/**`, and names each function after its module's path, which
// keeps the names the same in every build. The entries have to be real files
// inside the Vite root (the Solid plugin checks), so those are written to
// `node_modules/.mortar/`.
//
// Node-only: it runs in vite.config, never in a bundle.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import solid, { type Options as SolidOptions } from '@solidjs/vite-plugin';
import { normalizePath, type Plugin, type PluginOption } from 'vite';

import { mortarKit, type MortarKitOptions } from './vite.ts';

/** Options for `mortarSite`. Paths are relative to the Vite root. */
export interface MortarSiteOptions extends MortarKitOptions {
  /**
   * The server module that exports `server`, the site's
   * `createContentServer(...)`. Default `./src/server/mortar.ts`. It loads
   * before the first server-function call, so its upload limit applies.
   */
  server?: string;
  /** The request middleware (`createMiddleware`). Default `./src/middleware.ts` when it exists; `false` for none. */
  middleware?: string | false;
  /**
   * Where the bricks are, for the ones that hydrate on public pages
   * (`interactive: true`): a glob of files named after their brick, so a
   * page downloads only the bricks it shows, or a module that exports
   * `bricks`, as a list or as loaders by name. Default `./src/bricks/*.tsx`.
   */
  bricks?: string;
  /** Which pages load JavaScript and hydrate whole: all, none, or these path prefixes. Default `['/admin']`. */
  hydrate?: boolean | readonly string[];
  /** More options for `@solidjs/vite-plugin`; `start` and `serverFunctions` are merged with Mortar's. */
  solid?: Partial<SolidOptions>;
}

const PUBLIC_ID = 'virtual:mortar';
/** The generated modules, by id, and the file each pretends to be in `src/@mortar/`. */
const MODULES: Readonly<Record<string, string>> = {
  [PUBLIC_ID]: 'client.ts',
  'virtual:mortar/server': 'server.ts',
  'virtual:mortar/root': 'root.tsx',
  'virtual:mortar/islands': 'islands.ts',
};
const ENTRIES = 'node_modules/.mortar';

/** The functions of a `SiteServer`, each exported by the generated "use server" module. */
export const SERVER_FUNCTIONS = [
  'list',
  'get',
  'save',
  'remove',
  'move',
  'listAssets',
  'uploadAsset',
  'removeAsset',
  'updateAsset',
  'listAssetFolders',
  'saveAssetFolder',
  'removeAssetFolder',
  'runAction',
  'getUser',
  'getSignInMethods',
] as const;

/**
 * The Vite setup of a Mortar site, with nothing else to wire: it includes
 * `@solidjs/vite-plugin` and the admin's theme. The site keeps
 * `src/Document.tsx`, `src/App.tsx` (its router), `src/server/mortar.ts`
 * (exporting `server`), and its bricks, collections and routes, and imports
 * its content from `virtual:mortar`.
 *
 * Each page is sent as one settled document (`renderMode: 'async'`), and
 * `vite build` writes a server that runs on its own: `node
 * dist/server/node.js`, with no node_modules beside it.
 *
 * @example
 * ```ts
 * // vite.config.ts
 * import { mortarSite } from '@mortar-kit/admin/vite';
 * import midnight from '@mortar-kit/theme-midnight';
 *
 * export default defineConfig({ plugins: [mortarSite({ theme: midnight })] });
 * ```
 */
export function mortarSite(options: MortarSiteOptions = {}): PluginOption[] {
  const server = options.server ?? './src/server/mortar.ts';
  const { start, serverFunctions, css, ...rest } = options.solid ?? {};
  const middleware = options.middleware;
  // The Solid plugin reads this once Vite has a root, after the hook below has filled it in.
  const startOptions: Exclude<SolidOptions['start'], boolean | undefined> = {
    renderMode: 'async',
    nodeServer: true,
    entries: { server: `${ENTRIES}/entry-server.ts`, client: `${ENTRIES}/entry-client.ts` },
    ...(typeof start === 'object' ? start : {}),
  };
  if (middleware) startOptions.middleware = middleware;
  const include = css?.devInline?.include;

  return [
    siteModules({ server, bricks: options.bricks ?? './src/bricks/*.tsx', hydrate: options.hydrate ?? ['/admin'] }, (root) => {
      if (middleware === undefined && !startOptions.middleware && existsSync(resolve(root, 'src/middleware.ts'))) startOptions.middleware = './src/middleware.ts';
    }),
    solid({
      ssr: true,
      ...rest,
      start: startOptions,
      serverFunctions: { serverSetup: server, ...(typeof serverFunctions === 'object' ? serverFunctions : {}) },
      // Dev finds a page's styles by following imports from the entry, and skips node_modules: not ours.
      css: { ...css, devInline: { ...css?.devInline, include: [/node_modules\/\.mortar\//, ...(include ? [include].flat() : [])] as RegExp[] } },
    }),
    mortarKit({ theme: options.theme }),
  ];
}

interface SiteModulesOptions {
  server: string;
  bricks: string;
  hydrate: boolean | readonly string[];
}

/** The plugin behind `virtual:mortar` and the entries. `onRoot` runs as soon as the Vite root is known. */
function siteModules(options: SiteModulesOptions, onRoot: (root: string) => void): Plugin {
  let root = '';
  const inRoot = (path: string) => normalizePath(resolve(root, path));
  const fileOf = (id: string) => inRoot(`src/@mortar/${MODULES[id]}`);
  const code: Record<string, () => string> = {
    [PUBLIC_ID]: () =>
      lines(
        `import { siteClient } from '@mortar-kit/core/site';`,
        `import * as server from 'virtual:mortar/server';`,
        `export const { source, freshSource, content, brickActions, getUser, getSignInMethods } = siteClient(server);`,
      ),
    'virtual:mortar/server': () =>
      lines(
        `'use server';`,
        `import { server } from ${JSON.stringify(inRoot(options.server))};`,
        ...SERVER_FUNCTIONS.map((name) => `export const ${name} = server.${name};`),
      ),
    'virtual:mortar/root': () =>
      lines(
        `import { SiteRoot } from '@mortar-kit/core/site';`,
        `import { brickActions, source } from 'virtual:mortar';`,
        `import App from ${JSON.stringify(inRoot('src/App.tsx'))};`,
        `import Document from ${JSON.stringify(inRoot('src/Document.tsx'))};`,
        `export const Root = () => <SiteRoot document={Document} app={App} source={source} brickActions={brickActions} />;`,
      ),
    'virtual:mortar/islands': () =>
      lines(
        `import { hydrateIslands, islandActions${options.bricks.includes('*') ? ', lazyBricks' : ''} } from '@mortar-kit/core';`,
        `import { brickActions } from 'virtual:mortar';`,
        `import { runAction } from 'virtual:mortar/server';`,
        options.bricks.includes('*')
          ? // Relative to this module: a glob may point outside the root (bricks shared by several sites).
            `const bricks = lazyBricks(import.meta.glob([${JSON.stringify(posix.relative(inRoot('src/@mortar'), inRoot(options.bricks)))}, '!**/*.test.*']));`
          : `import { bricks } from ${JSON.stringify(inRoot(options.bricks))};`,
        `export const start = () => hydrateIslands({ bricks, actions: islandActions({ action: brickActions.action, run: runAction }) });`,
      ),
  };

  return {
    name: 'mortar-site',
    enforce: 'pre',
    config: {
      order: 'pre',
      handler(config, env) {
        root = resolve(config.root ?? '.');
        for (const name of ['src/entry-server.tsx', 'src/entry-client.tsx']) {
          if (existsSync(resolve(root, name))) {
            throw new Error(`mortarSite provides the entries, so ${name} would be ignored: delete it, or set up @solidjs/vite-plugin yourself with mortarKit() instead.`);
          }
        }
        if (!existsSync(resolve(root, options.server))) {
          throw new Error(`mortarSite: ${options.server} doesn't exist. It must export \`server\`, your createContentServer(...); set the \`server\` option if it's elsewhere.`);
        }
        onRoot(root);
        writeEntries(resolve(root, ENTRIES), options.hydrate);
        return {
          // The entries are in node_modules, where Vite's dependency scan doesn't look: start from the app.
          optimizeDeps: { entries: ['src/App.tsx', 'src/Document.tsx'] },
          // A build runs on its own, without node_modules.
          ...(env.command === 'build' ? { ssr: { noExternal: true as const } } : {}),
        };
      },
    },
    resolveId(id, _importer, resolveOptions) {
      if (Object.hasOwn(MODULES, id)) {
        // The dependency scan reads files from disk; an unchanged id tells it to move on.
        return (resolveOptions as { scan?: boolean }).scan ? id : fileOf(id);
      }
      // The server build imports the "use server" module by its resolved id.
      return Object.keys(MODULES).some((name) => fileOf(name) === id) ? id : null;
    },
    load(id) {
      const name = Object.keys(MODULES).find((key) => fileOf(key) === id);
      return name === undefined ? null : code[name]!();
    },
  };
}

/** Writes the two entries, leaving them alone when they're already right (another Vite process may be reading them). */
function writeEntries(dir: string, hydrate: boolean | readonly string[]): void {
  const entries = {
    'entry-server.ts': lines(
      `// Generated by mortarSite (@mortar-kit/admin/vite).`,
      `import { createRender } from '@mortar-kit/core/render';`,
      `import manifest from 'virtual:solid-manifest';`,
      `import { Root } from 'virtual:mortar/root';`,
      `export const render = createRender({ manifest, app: Root, hydrate: ${JSON.stringify(hydrate)} });`,
    ),
    // Two chunks, so a public page with an island doesn't download the admin's router.
    'entry-client.ts': lines(
      `// Generated by mortarSite (@mortar-kit/admin/vite).`,
      `import { hasIslands } from '@mortar-kit/core';`,
      `import { hydrate } from '@solidjs/web';`,
      `if (hasIslands()) void import('virtual:mortar/islands').then((islands) => islands.start());`,
      `else void import('virtual:mortar/root').then(({ Root }) => hydrate(Root, document));`,
    ),
  };
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(entries)) {
    const file = resolve(dir, name);
    if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text);
  }
}

function lines(...text: string[]): string {
  return `${text.join('\n')}\n`;
}
