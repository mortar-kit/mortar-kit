// The example's content on the server: the JSON-file store and the uploads
// folder behind Mortar's rules (createContent), and createContentServer,
// whose functions mortarSite (vite.config.ts) turns into server functions.
// Writes need a signed-in admin (auth.require). Server only.
import { createContent } from '@mortar-kit/core';
import { createContentServer, createFileBlobStore, createJsonFileStore } from '@mortar-kit/core/server';

import { bricks } from '../bricks/index.ts';
import { collections } from '../collections.ts';
import { auth } from './auth.ts';
import { actionContext } from './mail.ts';

// Both folders are resolved against the working directory: run the server
// from examples/site. src/middleware.ts serves the uploads. Asset details
// and folders are kept in `content/mortar-assets/library.json`.
export const blobs = createFileBlobStore({ dir: 'uploads', baseUrl: '/uploads/' });

export const content = createContent({ store: createJsonFileStore({ dir: 'content' }), blobs, collections, bricks });

export const server = createContentServer({ content, auth, actions: { context: actionContext } });
