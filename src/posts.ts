import type { MarkdownInstance } from 'astro';

interface PostFrontmatter {
  title: string;
  subtitle?: string;
  description?: string;
  categories?: string | string[];
  tags?: string | string[];
  date?: string | Date;
  published?: boolean;
  permalink?: string;
}

export const posts = Object.entries(
  import.meta.glob<MarkdownInstance<PostFrontmatter>>('./generated-posts/*.md', { eager: true }),
).flatMap(([file, markdown]) => {
  const match = file.match(/\/(\d{4})-(\d{1,2})-(\d{1,2})-(.+)\.(?:md|markdown)$/);
  const data = markdown.frontmatter;
  if (!match || data.published === false) return [];

  const [, year, month, day, slug] = match;
  const date = data.date instanceof Date ? data.date.toISOString() : data.date;
  const published = date?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-');
  const categories = Array.isArray(data.categories) ? data.categories : (data.categories ?? '').split(/\s+/);
  const tags = Array.isArray(data.tags) ? data.tags : (data.tags ?? '').split(/\s+/);
  const path = data.permalink || [...categories.filter(Boolean), published.replaceAll('-', '/'), slug].join('/');
  return [{
    title: data.title || slug,
    description: data.description || data.subtitle || '',
    published,
    tags: tags.filter(Boolean),
    path: path.replace(/^\/+|\/+$/g, ''),
    Content: markdown.Content,
  }];
}).sort((a, b) => b.published.localeCompare(a.published));
