import fs from 'node:fs';
import path from 'node:path';

const LINK = /<link\b[^>]*>/gi;
/** The stylesheets the legacy index.html links from its own public folder, in order. */
export const linkedStylesheets = (source) => {
  const indexFile = path.join(source, 'index.html');
  if (!fs.existsSync(indexFile)) return [];
  return [...fs.readFileSync(indexFile, 'utf8').matchAll(LINK)]
    .map((match) => match[0])
    .filter((tag) => /rel=["']stylesheet["']/i.test(tag))
    .map((tag) => /href=["']([^"']+)["']/i.exec(tag)?.[1])
    .filter((href) => href && href.startsWith('/') && !href.startsWith('//') && href.endsWith('.css'))
    .filter((href) => fs.existsSync(path.join(source, 'public', href)));
};
