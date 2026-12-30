import { cpSync, existsSync, mkdirSync } from 'node:fs';

const source = new URL('../img/', import.meta.url);
const publicDirectory = new URL('../public/', import.meta.url);

if (existsSync(source)) {
  mkdirSync(publicDirectory, { recursive: true });
  cpSync(source, new URL('img/', publicDirectory), { recursive: true });
}
