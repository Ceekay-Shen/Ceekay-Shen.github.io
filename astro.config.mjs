import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://ceekay-shen.github.io',
  trailingSlash: 'always',
  markdown: { syntaxHighlight: 'shiki' },
});
