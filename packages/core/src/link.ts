// Which links Mortar stores: values render into href and src, so only
// site-relative links and http(s) URLs are allowed. Shared by `fields.url`,
// image and file fields, and rich text links.

/** Site-relative paths, anchors, queries, mailto: and tel: links. */
const RELATIVE = /^(\/|#|\?|mailto:|tel:)/i;

/**
 * True for '', a site-relative link (`/about`, `#top`, `?page=2`,
 * `mailto:`, `tel:`) or an absolute http(s) URL. Other schemes
 * (`javascript:`, `data:`, …) are false.
 */
export function isLink(s: string): boolean {
  if (s === '' || RELATIVE.test(s)) return true;
  const parsed = URL.parse(s);
  return parsed !== null && (parsed.protocol === 'http:' || parsed.protocol === 'https:');
}
