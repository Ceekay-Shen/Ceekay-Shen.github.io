import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';

const source = new URL('../img/', import.meta.url);
const publicDirectory = new URL('../public/', import.meta.url);

if (existsSync(source)) {
  mkdirSync(publicDirectory, { recursive: true });
  cpSync(source, new URL('img/', publicDirectory), { recursive: true });
}

const posts = new URL('../_posts/', import.meta.url);
const normalized = new URL('../src/generated-posts/', import.meta.url);
mkdirSync(normalized, { recursive: true });

for (const entry of readdirSync(posts, { withFileTypes: true })) {
  if (!entry.isFile() || !/\.(md|markdown)$/i.test(entry.name)) continue;
  const destination = new URL(entry.name.replace(/\.markdown$/i, '.md'), normalized);
  cpSync(new URL(entry.name, posts), destination);
}
