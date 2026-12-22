// mortarSite: a site with only its own files builds, the generated server
// functions stay on the server, and wrong setups say what to do.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBuilder } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';

import { createContent, createMemoryStore } from '@mortar-kit/core';
import { createContentServer } from '@mortar-kit/core/server';

import { SERVER_FUNCTIONS } from './site-plugin.ts';
import { mortarSite, type MortarSiteOptions } from './vite.ts';

// Inside the package, so the site finds the workspace's dependencies.
const here = fileURLToPath(new URL('..', import.meta.url));
const made: string[] = [];

const FILES: Record<string, string> = {
  'src/Document.tsx': `import { ClientScripts } from '@mortar-kit/core';
export default (props) => <html><head><ClientScripts /></head><body>{props.children}</body></html>;`,
  'src/App.tsx': `import { getUser } from 'virtual:mortar';
export default () => <button onClick={() => getUser()}>Hello</button>;`,
  'src/server/mortar.ts': `import { createContent, createMemoryStore } from '@mortar-kit/core';
import { createContentServer } from '@mortar-kit/core/server';
console.log('ONLY-ON-THE-SERVER');
export const server = createContentServer({ content: createContent({ store: createMemoryStore(), collections: [], bricks: [] }), auth: false });`,
};

function site(files: Record<string, string>): string {
  mkdirSync(join(here, 'node_modules/.cache'), { recursive: true });
  const root = mkdtempSync(join(here, 'node_modules/.cache/site-'));
  made.push(root);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

const builder = (root: string, options?: MortarSiteOptions) => createBuilder({ root, configFile: false, logLevel: 'silent', plugins: [mortarSite(options)] });
const read = (dir: string) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');

afterEach(() => {
  for (const root of made.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('mortarSite', () => {
  it('builds a site from its own files alone', { timeout: 60_000 }, async () => {
    const root = site(FILES);
    await (await builder(root)).buildApp();
    expect(existsSync(join(root, 'dist/server/node.js'))).toBe(true);
    const client = read(join(root, 'dist/client'));
    expect(client).toMatch(/getUser-[0-9a-f]+/);
    expect(client).not.toContain('ONLY-ON-THE-SERVER');
    expect(read(join(root, 'dist/server'))).toContain('ONLY-ON-THE-SERVER');
  });

  it('exports every function of the content server', () => {
    const server = createContentServer({ content: createContent({ store: createMemoryStore(), collections: [], bricks: [] }), auth: false });
    expect([...SERVER_FUNCTIONS].sort()).toEqual(Object.keys(server).sort());
  });

  it('says so when the server module is missing or the site has its own entries', async () => {
    const { 'src/server/mortar.ts': server, ...rest } = FILES;
    await expect(builder(site(rest))).rejects.toThrow("./src/server/mortar.ts doesn't exist");
    await expect(builder(site({ ...rest, 'src/server/mortar.ts': server!, 'src/entry-client.tsx': '' }))).rejects.toThrow('src/entry-client.tsx would be ignored');
  });
});
