// Ported from stoneos/tools/lib/prettier.mjs: keep both in step until new-app.mjs runs on this collection.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const DEFAULT_STYLE = {
  printWidth: 80,
  tabWidth: 2,
  useTabs: false,
  singleQuote: false,
  trailingComma: 'all',
  bracketSpacing: true,
};

const prettierByRepo = new Map();

function realPathOrNull(targetPath) {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return null;
  }
}

/**
 * The repository's own prettier (from its node_modules), or null. The tools
 * add no dependency: when a repository has no prettier installed, the registry
 * renderer below already produces prettier-formatted output.
 * STONEOS_PRETTIER=off disables it (used by the tests).
 */
export function loadRepoPrettier(repoRoot) {
  if (process.env.STONEOS_PRETTIER === 'off') {
    return null;
  }

  if (prettierByRepo.has(repoRoot)) {
    return prettierByRepo.get(repoRoot);
  }

  let prettier;
  try {
    const requireFromRepo = createRequire(path.join(repoRoot, 'package.json'));
    const resolvedPath = requireFromRepo.resolve('prettier');
    const ownRoots = [
      path.resolve(repoRoot),
      realPathOrNull(repoRoot),
      realPathOrNull(path.join(repoRoot, 'node_modules')),
    ].filter(Boolean);
    prettier = ownRoots.some((root) => resolvedPath.startsWith(`${root}${path.sep}`))
      ? requireFromRepo('prettier')
      : null;
  } catch {
    prettier = null;
  }

  prettierByRepo.set(repoRoot, prettier);
  return prettier;
}

/** Formats `content` as prettier would for `filePath` in `repoRoot`; returns it unchanged when prettier is not installed. */
export async function formatForRepo(repoRoot, filePath, content) {
  const prettier = loadRepoPrettier(repoRoot);
  if (!prettier) {
    return content;
  }

  const config = (await prettier.resolveConfig(filePath)) || {};
  return prettier.format(content, { ...config, filepath: filePath });
}

/** Whether the repository's .prettierignore leaves `filePath` out; false when prettier is not installed. */
export async function isIgnoredByRepoPrettier(repoRoot, filePath) {
  const prettier = loadRepoPrettier(repoRoot);
  if (!prettier) {
    return false;
  }

  const info = await prettier.getFileInfo(filePath, { ignorePath: path.join(repoRoot, '.prettierignore') });
  return Boolean(info?.ignored);
}

/** Style options of the repository's prettier configuration (JSON forms only), merged over prettier's defaults. */
export function readPrettierStyle(repoRoot) {
  const candidates = ['.prettierrc', '.prettierrc.json'];

  for (const candidate of candidates) {
    const configPath = path.join(repoRoot, candidate);
    if (!fs.existsSync(configPath)) {
      continue;
    }
    try {
      return { ...DEFAULT_STYLE, ...JSON.parse(fs.readFileSync(configPath, 'utf8')) };
    } catch {
      return { ...DEFAULT_STYLE };
    }
  }

  try {
    const packageJson = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    if (packageJson.prettier && typeof packageJson.prettier === 'object') {
      return { ...DEFAULT_STYLE, ...packageJson.prettier };
    }
  } catch {
    // No package.json or no prettier key: defaults.
  }

  return { ...DEFAULT_STYLE };
}
