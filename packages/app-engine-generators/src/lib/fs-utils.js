// Ported from stoneos/tools/lib/fs-utils.mjs: keep both in step until new-app.mjs runs on this collection.
import fs from 'node:fs';
import path from 'node:path';

const IGNORED_ENTRIES = new Set(['.DS_Store', 'node_modules', '.git']);

export function writeFileAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(temporaryPath, content);
  fs.renameSync(temporaryPath, filePath);
}

export function readFileIfExists(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

/** Relative paths ('/'-separated) of every file under `rootDir`, sorted. */
export function listFiles(rootDir) {
  const files = [];

  const walk = (relativeDir) => {
    const absoluteDir = path.join(rootDir, relativeDir);
    const entries = fs.readdirSync(absoluteDir, { withFileTypes: true });

    for (const entry of entries) {
      if (IGNORED_ENTRIES.has(entry.name)) {
        continue;
      }

      const relativePath = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(relativePath);
        continue;
      }

      if (entry.isFile()) {
        files.push(relativePath);
      }
    }
  };

  walk('');
  return files.sort();
}

export function isBinaryBuffer(buffer) {
  const sampleLength = Math.min(buffer.length, 8000);

  for (let index = 0; index < sampleLength; index += 1) {
    if (buffer[index] === 0) {
      return true;
    }
  }

  return false;
}

export function isDirectory(targetPath) {
  try {
    return fs.statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
}

/** Removes `dirPath` and then every empty parent up to (not including) `stopAt`. */
export function removeDirAndEmptyParents(dirPath, stopAt) {
  fs.rmSync(dirPath, { recursive: true, force: true });

  let current = path.dirname(dirPath);
  while (current.startsWith(`${stopAt}${path.sep}`)) {
    const entries = fs.readdirSync(current).filter((name) => name !== '.DS_Store');
    if (entries.length > 0) {
      return;
    }
    fs.rmSync(current, { recursive: true, force: true });
    current = path.dirname(current);
  }
}
