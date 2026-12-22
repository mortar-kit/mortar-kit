// The site's collections. Pages are documents too (a title and description
// for the head, plus a brick body); posts have a body as well; categories
// and products are plain data, with each product referencing its category.
// Products are orderable: editors drag them into the order the site shows.
// Each `url` is where a document lives: the router, the admin's preview
// links and the sitemap all read it.
import { defineCollection, fields } from '@mortar-kit/core';

export const pages = defineCollection({
  name: 'pages',
  label: 'Pages',
  fields: {
    title: fields.text({ label: 'Title', required: true, maxLength: 70, default: 'Untitled page' }),
    description: fields.textarea({ label: 'Description', help: 'Shown in search results and link previews.', maxLength: 160 }),
  },
  body: true,
  url: '/:slug',
  home: 'home',
  // The app's own route segments a page at /:slug would clash with, besides
  // the other collections' (posts, products, categories), which the url
  // patterns reserve on their own.
  reservedSlugs: ['admin'],
});

export const posts = defineCollection({
  name: 'posts',
  label: 'Posts',
  fields: {
    title: fields.text({ label: 'Title', required: true, maxLength: 120, default: 'Untitled post' }),
    date: fields.date({ label: 'Published', required: true, default: '2026-01-01' }),
    excerpt: fields.textarea({ label: 'Excerpt', help: 'Shown in post lists.', maxLength: 200 }),
    cover: fields.image({ label: 'Cover image' }),
  },
  body: true,
  sort: { field: 'date', order: 'desc' },
  url: '/posts/:slug',
  // Editors can take a post off the site without deleting it.
  publishable: true,
});

export const categories = defineCollection({
  name: 'categories',
  label: 'Categories',
  fields: {
    name: fields.text({ label: 'Name', required: true, default: 'New category' }),
    intro: fields.textarea({ label: 'Intro' }),
  },
  url: '/categories/:slug',
});

export const products = defineCollection({
  name: 'products',
  label: 'Products',
  fields: {
    name: fields.text({ label: 'Name', required: true, default: 'New product' }),
    price: fields.number({ label: 'Price', min: 0, step: 0.01 }),
    category: fields.reference({ label: 'Category', collection: 'categories', required: true }),
    image: fields.image({ label: 'Image' }),
    // Rich text: stored as a small JSON document; the plain strings saved
    // when this was a textarea still read as paragraphs.
    description: fields.richText({ label: 'Description', formats: ['bold', 'italic', 'link', 'list'] }),
  },
  // Put in order by hand in the admin; the product grid lists them in that order.
  orderable: true,
  url: '/products/:slug',
  publishable: true,
});

/**
 * The site's own details, one document (`single`): the admin opens its form
 * straight from the rail, and layouts read it with `useSingle(settings)`.
 */
export const settings = defineCollection({
  name: 'settings',
  label: 'Site settings',
  single: true,
  fields: {
    name: fields.text({ label: 'Site name', required: true, default: 'Mortar example', help: 'Added after each page title.' }),
  },
});

/** Every collection, in the order the admin lists them. */
export const collections = [pages, posts, products, categories, settings] as const;
