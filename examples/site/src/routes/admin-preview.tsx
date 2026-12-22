// Preview route loaded in the admin's iframe: renders whatever document the
// editor posts, with the site's real bricks, layouts and styles. Bricks
// that load data read fresh (uncached) content. A collection without a
// layout previews as Mortar's default: its fields, then its body.
import { PreviewPage } from '@mortar-kit/admin/preview';
import { freshSource } from 'virtual:mortar';

import { bricks } from '../bricks/index.ts';
import { collections } from '../collections.ts';
import { layouts } from '../layouts/index.tsx';

export default function AdminPreview() {
  return <PreviewPage bricks={bricks} collections={collections} content={freshSource} layouts={layouts} />;
}
