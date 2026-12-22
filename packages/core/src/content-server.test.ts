// createContentServer and contentClient: reads open, writes behind auth
// (checked against the request in flight), uploads as form data, list
// options that arrive as null (a GET sends a trailing undefined as null),
// and the client dropping cached reads only after writes that went through.
import { createRequestEvent, isResponseEnvelope } from '@solidjs/web';
import { provideRequestEvent } from '@solidjs/web/storage';
import { describe, expect, it, vi } from 'vitest';

import { createMemoryBlobStore } from './assets.ts';
import { defineBrick, type ActionContext } from './brick.ts';
import { defineCollection } from './collection.ts';
import { contentClient } from './content-client.ts';
import { createContentServer, type ActionServerOptions, type ContentServer, type SiteServer } from './content-server.ts';
import { fields } from './fields.ts';
import { createContent, createMemoryStore, type ListOptions } from './store.ts';

const posts = defineCollection({ name: 'posts', label: 'Posts', fields: { title: fields.text({ label: 'Title' }) }, sort: { field: 'title' } });

function setup() {
  const content = createContent({ store: createMemoryStore(), blobs: createMemoryBlobStore(), collections: [posts], bricks: [] });
  const auth = {
    async require(request: Request) {
      if (request.headers.get('cookie') !== 'session=ok') throw new Response('Sign in required', { status: 401 });
      return { email: 'admin@example.com' };
    },
  };
  return { content, server: createContentServer({ content, auth }) };
}

/**
 * Runs `fn` as if handling a request, signed in or not, and unwraps the
 * value a write answers with (`respond` wraps it with its headers).
 */
const as = async <T>(signedIn: boolean, fn: () => Promise<T>): Promise<T> => {
  const request = new Request('http://site.test/_server', { headers: signedIn ? { cookie: 'session=ok' } : {} });
  const result: unknown = await provideRequestEvent(createRequestEvent(request), fn);
  return (isResponseEnvelope(result) ? result.value : result) as T;
};

const doc = (title: string, slug = title.toLowerCase()) => ({ id: `p-${title.toLowerCase()}`, slug, fields: { title } });

describe('createContentServer', () => {
  it('saves for a signed-in editor and refuses anyone else', async () => {
    const { server } = setup();
    await expect(as(false, () => server.save('posts', doc('Hello')))).rejects.toMatchObject({ status: 401 });
    await expect(server.save('posts', doc('Hello'))).rejects.toMatchObject({ status: 401 }); // no request at all
    expect(await server.list('posts')).toEqual([]);
    const saved = await as(true, () => server.save('posts', doc('Hello')));
    expect(saved.ok).toBe(true);
    expect((await server.list('posts')).map((d) => d.slug)).toEqual(['hello']);
  });

  it('reads without signing in, and takes null list options', async () => {
    const { server } = setup();
    await as(true, () => server.save('posts', doc('B')));
    await as(true, () => server.save('posts', doc('A')));
    expect((await server.list('posts', null as unknown as ListOptions)).map((d) => d.slug)).toEqual(['a', 'b']);
    expect((await server.list('posts', { limit: 1 })).map((d) => d.slug)).toEqual(['a']);
    expect((await server.get('posts', { slug: 'b' }))?.fields.title).toBe('B');
  });

  it('uploads a file sent as form data, with its details', async () => {
    const { server } = setup();
    const form = new FormData();
    form.set('file', new File([new Uint8Array(4)], 'Photo.png', { type: 'image/png' }));
    form.set('alt', 'A photo');
    await expect(as(false, () => server.uploadAsset(form))).rejects.toMatchObject({ status: 401 });
    const result = await as(true, () => server.uploadAsset(form));
    expect(result.ok).toBe(true);
    const [asset] = await server.listAssets();
    expect(asset?.alt).toBe('A photo');
    expect(await as(true, () => server.uploadAsset(new FormData()))).toEqual({ ok: false, message: 'Not a file' });
  });

  it('asks canWrite about each write, with the user and what it touches', async () => {
    const content = createContent({ store: createMemoryStore(), blobs: createMemoryBlobStore(), collections: [posts], bricks: [] });
    const seen: unknown[] = [];
    const server = createContentServer({
      content,
      auth: { require: async () => ({ email: 'ed@example.com', role: 'editor' }) },
      canWrite: ({ user, ...write }) => {
        seen.push(write);
        return user.role === 'owner' || write.collection !== 'posts';
      },
    });
    await expect(as(true, () => server.save('posts', doc('Hello')))).rejects.toMatchObject({ status: 403 });
    expect(await server.list('posts')).toEqual([]);
    await expect(as(true, () => server.remove('posts', 'p-x'))).rejects.toMatchObject({ status: 403 });
    await expect(as(true, () => server.removeAssetFolder('f1'))).resolves.toBeUndefined();
    expect(seen).toEqual([
      { action: 'save', collection: 'posts', id: 'p-hello', doc: doc('Hello'), stored: null },
      { action: 'remove', collection: 'posts', id: 'p-x', stored: null },
      { action: 'removeAssetFolder', id: 'f1' },
    ]);
    const refused = await as(true, () => server.save('posts', doc('Hello'))).catch((error: Response) => error.text());
    expect(refused).toBe('Not allowed');
  });

  it("checks the collection's own canWrite too, with the stored document", async () => {
    const projects = defineCollection({
      name: 'projects',
      fields: { title: fields.text({ label: 'Title' }), members: fields.text({ label: 'Members' }) },
      canWrite: ({ user, stored, doc: sent }) => {
        const mine = (fields: Record<string, unknown>) => String(fields.members).split(',').includes(user.email);
        return (!stored || mine(stored.fields)) && (!sent || mine(sent.fields));
      },
    });
    const content = createContent({ store: createMemoryStore(), collections: [projects, posts], bricks: [] });
    let serverAllows = true;
    const server = createContentServer({
      content,
      auth: { require: async () => ({ email: 'ada' }) },
      canWrite: () => serverAllows,
    });
    const project = (members: string) => ({ id: 'pr1', slug: 'roof', fields: { title: 'Roof', members } });
    expect((await as(true, () => server.save('projects', project('ada,bo')))).ok).toBe(true);
    // Someone else's project, or taking ada out of hers, is refused.
    await expect(as(true, () => server.save('projects', { ...project('bo'), id: 'pr2', slug: 'shed' }))).rejects.toMatchObject({ status: 403 });
    await expect(as(true, () => server.save('projects', project('bo')))).rejects.toMatchObject({ status: 403 });
    expect((await as(true, () => server.save('projects', project('ada,cy')))).ok).toBe(true);
    // Both must allow: the server's rule refuses even her own project.
    serverAllows = false;
    await expect(as(true, () => server.remove('projects', 'pr1'))).rejects.toMatchObject({ status: 403 });
    serverAllows = true;
    expect((await as(true, () => server.remove('projects', 'pr1'))).ok).toBe(true);
    // Collections without a rule follow the server's alone.
    expect((await as(true, () => server.save('posts', doc('Hi')))).ok).toBe(true);
  });

  it('leaves writes open with auth: false', async () => {
    const content = createContent({ store: createMemoryStore(), collections: [posts], bricks: [] });
    const server = createContentServer({ content, auth: false });
    expect((await server.save('posts', doc('Open'))).ok).toBe(true);
    expect(await server.listAssets()).toEqual([]);
    expect(await server.listAssetFolders()).toEqual([]);
  });
});

describe('contentClient', () => {
  it('wraps reads, caches the source and drops the cache after writes that went through', async () => {
    const { server } = setup();
    const signedInServer = Object.fromEntries(
      Object.entries(server).map(([name, fn]) => [name, (...args: never[]) => as(true, () => (fn as (...a: never[]) => Promise<unknown>)(...args))]),
    ) as unknown as ContentServer;
    const read = vi.fn((fn: unknown) => fn);
    const cache = vi.fn((fn: unknown, _key: string) => fn);
    const onWrite = vi.fn();
    const client = contentClient(signedInServer, { read, cache, onWrite });
    expect(read).toHaveBeenCalledTimes(4); // list, get, listAssets, listAssetFolders
    expect(cache.mock.calls.map((call) => call[1])).toEqual(['mortar-docs', 'mortar-doc']);

    expect((await client.content.save('posts', doc('Hi'))).ok).toBe(true);
    expect(onWrite).toHaveBeenCalledTimes(1);
    expect((await client.content.save('posts', doc('Again', 'hi'))).ok).toBe(false); // slug taken
    expect(onWrite).toHaveBeenCalledTimes(1);
    expect((await client.source.list('posts')).map((d) => d.slug)).toEqual(['hi']);

    const upload = await client.content.assets?.upload(new File([new Uint8Array(4)], 'a.png', { type: 'image/png' }), { title: 'A' });
    expect(upload?.ok).toBe(true);
    expect(onWrite).toHaveBeenCalledTimes(2);
    expect((await client.freshSource.list('posts', { limit: 1 })).length).toBe(1);
  });
});

describe('createContentServer private data', () => {
  const form = defineBrick({
    name: 'form',
    label: 'Form',
    schema: { heading: fields.text({ label: 'Heading' }), to: fields.text({ label: 'Send to', default: '', private: true }) },
    component: () => null,
  });
  const pages = defineCollection({
    name: 'pages',
    label: 'Pages',
    body: true,
    fields: { title: fields.text({ label: 'Title' }), notes: fields.text({ label: 'Notes', private: true }) },
  });
  const members = defineCollection({ name: 'members', label: 'Members', private: true, fields: { email: fields.text({ label: 'Email' }) } });

  async function privateSetup() {
    const content = createContent({ store: createMemoryStore(), collections: [pages, members, posts], bricks: [form] });
    const auth = {
      async require(request: Request) {
        if (request.headers.get('cookie') !== 'session=ok') throw new Response('Sign in required', { status: 401 });
        return { email: 'admin@example.com' };
      },
    };
    const server = createContentServer({ content, auth });
    const page = { id: 'contact', slug: 'contact', fields: { title: 'Contact', notes: 'internal' }, entries: [{ brick: 'form', id: 'f1', data: { heading: 'Hi', to: 'inbox@example.com' } }] };
    expect((await content.save('pages', page)).ok).toBe(true);
    expect((await content.save('members', { id: 'm1', slug: 'ada', fields: { email: 'ada@example.com' } })).ok).toBe(true);
    return { content, server };
  }

  it('resets private fields for visitors and keeps them for editors', async () => {
    const { server } = await privateSetup();
    const visitor = await as(false, () => server.get('pages', { slug: 'contact' }));
    expect(visitor?.fields).toEqual({ title: 'Contact', notes: '' });
    expect(visitor?.entries?.[0]?.data).toEqual({ heading: 'Hi', to: '' });
    expect((await as(false, () => server.list('pages')))[0]?.fields.notes).toBe('');
    const editor = await as(true, () => server.get('pages', { slug: 'contact' }));
    expect(editor?.fields.notes).toBe('internal');
    expect(editor?.entries?.[0]?.data).toMatchObject({ to: 'inbox@example.com' });
  });

  it('hides private collections from visitors', async () => {
    const { server } = await privateSetup();
    expect(await as(false, () => server.list('members'))).toEqual([]);
    expect(await as(false, () => server.get('members', { slug: 'ada' }))).toBeNull();
    expect((await as(true, () => server.list('members'))).map((d) => d.slug)).toEqual(['ada']);
  });

  it("doesn't let visitors filter or sort by a private field", async () => {
    const { server } = await privateSetup();
    await expect(as(false, () => server.list('pages', { where: { notes: 'internal' } }))).rejects.toThrow(/private field/);
    await expect(as(false, () => server.list('pages', { sort: { field: 'notes' } }))).rejects.toThrow(/private field/);
    expect(await as(true, () => server.list('pages', { where: { notes: 'internal' } }))).toHaveLength(1);
  });

  it('prefers auth.user, and gives everything with auth: false', async () => {
    const content = createContent({ store: createMemoryStore(), collections: [members], bricks: [] });
    await content.save('members', { id: 'm1', slug: 'ada', fields: { email: 'ada@example.com' } });
    const user = vi.fn(async (request: Request) => (request.headers.get('cookie') === 'session=ok' ? { email: 'a' } : null));
    const require = vi.fn(async () => ({ email: 'a' }));
    const server = createContentServer({ content, auth: { require, user } });
    expect(await as(false, () => server.list('members'))).toEqual([]);
    expect(await as(true, () => server.list('members'))).toHaveLength(1);
    expect(require).not.toHaveBeenCalled();
    expect(await createContentServer({ content, auth: false }).list('members')).toHaveLength(1);
  });
});

describe('createContentServer for a whole site', () => {
  const echo = defineBrick({
    name: 'echo',
    label: 'Echo',
    schema: { to: fields.text({ label: 'To' }) },
    action: ({ form, data, context }) => ({ said: form.get('said'), to: data.to, via: (context as { via?: string }).via }),
    component: () => null,
  });
  const pages = defineCollection({ name: 'pages', label: 'Pages', fields: {}, body: true });
  const ref = { collection: 'pages', doc: 'p1', entry: 'e1' };
  const page = { id: 'p1', slug: 'home', fields: {}, entries: [{ brick: 'echo', id: 'e1', data: { to: 'inbox' } }] };
  const site = (actions?: ActionServerOptions, auth: Parameters<typeof createContentServer>[0]['auth'] = false) =>
    createContentServer({ content: createContent({ store: createMemoryStore({ pages: [page] }), collections: [pages], bricks: [echo] }), auth, actions });
  const post = async (server: SiteServer, headers: Record<string, string> = {}) => {
    const request = new Request('http://site.test/_server', { method: 'POST', headers });
    const result: unknown = await provideRequestEvent(createRequestEvent(request), () => server.runAction(ref, new URLSearchParams({ said: 'hi' })));
    return isResponseEnvelope(result) ? result.value : result;
  };

  it("runs a brick's action with the stored data and the site's context", async () => {
    expect(await post(site({ context: { via: 'mailer' } as ActionContext }))).toEqual({ said: 'hi', to: 'inbox', via: 'mailer' });
  });

  it('limits form posts per client, by the address the proxy reports', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const server = site({ rateLimit: { max: 2, window: 60 } });
    const from = (address: string) => post(server, { 'x-forwarded-for': address });
    await from('6.6.6.1, 1.1.1.1');
    await from('6.6.6.2, 1.1.1.1');
    await expect(from('6.6.6.3, 1.1.1.1')).rejects.toThrow('Too many form posts');
    await expect(from('2.2.2.2')).resolves.toBeTruthy();
    for (let i = 0; i < 3; i++) await expect(post(server)).resolves.toBeTruthy(); // no proxy: not limited
    const open = site({ rateLimit: false });
    for (let i = 0; i < 12; i++) await expect(post(open, { 'x-forwarded-for': '1.1.1.1' })).resolves.toBeTruthy();
    quiet.mockRestore();
  });

  it('tells who is signed in and how to sign in', async () => {
    const google = { id: 'google', label: 'Continue with Google', input: 'button' as const, action: '/a', callback: '/a/callback' };
    const user = async (request: Request) => (request.headers.get('cookie') === 'session=ok' ? { email: 'a@example.com' } : null);
    const server = site(undefined, { require: async () => ({ email: 'a@example.com' }), user, methods: [google] });
    expect(await as(true, () => server.getUser())).toEqual({ email: 'a@example.com' });
    expect(await as(false, () => server.getUser())).toBeNull();
    expect(await server.getSignInMethods()).toEqual([google]);
    expect(await as(true, () => site().getUser())).toBeNull();
    expect(await site().getSignInMethods()).toEqual([]);
  });
});
