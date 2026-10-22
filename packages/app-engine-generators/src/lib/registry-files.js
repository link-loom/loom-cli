// Ported from stoneos/tools/lib/registry-files.mjs: keep both in step until new-app.mjs runs on this collection.
/**
 * The registry edits shared by new-app.mjs (on the working tree) and
 * commit-app.mjs (on the HEAD version): pure edit, then the repository's
 * prettier when it is installed, then a syntax check.
 */
import path from 'node:path';
import { formatForRepo, readPrettierStyle } from './prettier.js';
import { removeNamespace, removeOfficialApp, upsertNamespace, upsertOfficialApp } from './registry.js';
import { assertCommonJsSyntax } from './template.js';

async function finish(repoRoot, filePath, result) {
  if (!result.changed) {
    return result;
  }

  const formatted = await formatForRepo(repoRoot, filePath, result.content);
  assertCommonJsSyntax(formatted, path.relative(repoRoot, filePath));
  return { ...result, content: formatted };
}

export async function addOfficialAppEntry({ repoRoot, filePath, content, category, slug, header }) {
  const style = readPrettierStyle(repoRoot);
  return finish(repoRoot, filePath, upsertOfficialApp(content, { category, slug, header }, style));
}

export async function dropOfficialAppEntry({ repoRoot, filePath, content, slug }) {
  const style = readPrettierStyle(repoRoot);
  return finish(repoRoot, filePath, removeOfficialApp(content, { slug }, style));
}

export async function addNamespaceEntry({ repoRoot, filePath, content, slug }) {
  const style = readPrettierStyle(repoRoot);
  return finish(repoRoot, filePath, upsertNamespace(content, { slug }, style));
}

export async function dropNamespaceEntry({ repoRoot, filePath, content, slug }) {
  const style = readPrettierStyle(repoRoot);
  return finish(repoRoot, filePath, removeNamespace(content, { slug }, style));
}
