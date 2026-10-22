// Where an App Engine app lands: the workspace that holds App Engine, the LLC backend, the StoneOS manifest and the
// shared lock of the registries. Mirrors stoneos/tools/lib/paths.mjs, environment variables included, so the CLI and
// new-app.mjs always write to the same places.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { ERROR_CODES, LoomError } from '@link-loom/devkit';

const LINK_LOOM_CLOUD = path.join('link-loom', 'link-loom-cloud');
const APP_ENGINE = 'bsh.linkloom.cloud.app-engine.svc';
const BACKEND = 'bsh.linkloom.cloud.backend.svc';
const MANIFEST = path.join('stoneos', 'docs', 'progress', 'manifest.json');
const LOCK_MODULE = path.join('stoneos', 'tools', 'build-stack', 'lock.mjs');

export const REGISTRY_LOCK = Object.freeze({ resource: 'registry', ttlSeconds: 300, waitSeconds: 600 });

const isDirectory = (target) => {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
};

/** The nearest folder at or above `from` that holds link-loom/link-loom-cloud/<App Engine>, or null. */
export const findWorkspace = (from) => {
  let directory = path.resolve(from);
  for (;;) {
    if (isDirectory(path.join(directory, LINK_LOOM_CLOUD, APP_ENGINE))) {
      return directory;
    }

    const parent = path.dirname(directory);
    if (parent === directory) {
      return null;
    }

    directory = parent;
  }
};

/** The deepest folder both paths live in: the root the plan of an app is written against. */
const commonAncestor = (left, right) => {
  const leftParts = path.resolve(left).split(path.sep);
  const rightParts = path.resolve(right).split(path.sep);
  const shared = [];
  for (let index = 0; index < Math.min(leftParts.length, rightParts.length); index += 1) {
    if (leftParts[index] !== rightParts[index]) {
      break;
    }

    shared.push(leftParts[index]);
  }

  return shared.join(path.sep) || path.sep;
};

/**
 * Every location `create app` touches. STONEOS_APP_ENGINE_ROOT, STONEOS_BACKEND_ROOT, STONEOS_MANIFEST and
 * STONEOS_LOCK_MODULE redirect them (the tests use temporary repositories); otherwise they are read from the
 * workspace found at or above `cwd`, or at `workspace`.
 */
export const resolveWorkspace = ({ cwd, env = process.env, workspace } = {}) => {
  const root = workspace ? path.resolve(cwd, workspace) : findWorkspace(cwd);
  const cloud = root ? path.join(root, LINK_LOOM_CLOUD) : null;
  const appEngineRoot = env.STONEOS_APP_ENGINE_ROOT || (cloud && path.join(cloud, APP_ENGINE));
  const backendRoot = env.STONEOS_BACKEND_ROOT || (cloud && path.join(cloud, BACKEND));

  if (!appEngineRoot || !isDirectory(appEngineRoot)) {
    throw new LoomError(
      ERROR_CODES.notAvailable,
      `create app runs inside the BSH workspace: no ${LINK_LOOM_CLOUD}/${APP_ENGINE} at or above ${cwd}`,
      { next: ['Run it from the workspace (or a folder inside it), or pass --workspace <workspace root>'] },
    );
  }

  return {
    workspaceRoot: root,
    treeRoot: commonAncestor(appEngineRoot, backendRoot),
    manifestPath: env.STONEOS_MANIFEST || (root ? path.join(root, MANIFEST) : null),
    lockModule: env.STONEOS_LOCK_MODULE || (root ? path.join(root, LOCK_MODULE) : null),
    appEngineRoot,
    backendRoot,
    frontendTemplateDir: path.join(appEngineRoot, 'src', 'scaffolds', 'app', 'stoneos-business-app'),
    backendTemplateDir: path.join(backendRoot, 'scaffolds', 'app-namespace'),
    officialAppsDir: path.join(appEngineRoot, 'src', 'official-apps'),
    officialAppsRegistry: path.join(appEngineRoot, 'src', 'official-apps', 'index.js'),
    namespacesDir: path.join(backendRoot, 'src', 'namespaces'),
    namespacesRegistry: path.join(backendRoot, 'src', 'namespaces', 'index.js'),
  };
};

// Apps created by the same process (an MCP server answering calls at once) take their turn here first.
let inProcess = Promise.resolve();

const holdingFileLock = async ({ lockModule, env, label }, task) => {
  if (!lockModule || !fs.existsSync(lockModule)) {
    return task();
  }

  const { printWaitNotice, withLock } = await import(pathToFileURL(lockModule).href);
  const { resource, ...lease } = REGISTRY_LOCK;
  return withLock(resource, { ...lease, env, label, onWait: printWaitNotice(resource) }, task);
};

/**
 * Runs `task` holding the registry lock of the StoneOS tools (stoneos/tools/build-stack/lock.mjs), the one
 * new-app.mjs and the build agents take, so an app registered here never races one registered there. Without the
 * lock module (a workspace without the StoneOS tools) only the apps of this process wait for each other.
 */
export const withRegistryLock = (options, task) => {
  const turn = inProcess.then(() => holdingFileLock(options, task));
  inProcess = turn.catch(() => {});
  return turn;
};

/** Every src/official-apps/<category>/<slug> folder of `slug` (normally zero or one). */
export const officialAppFolders = (officialAppsDir, slug) => {
  let categories;
  try {
    categories = fs.readdirSync(officialAppsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  } catch {
    return [];
  }

  return categories
    .map((entry) => path.join(officialAppsDir, entry.name, slug))
    .filter((candidate) => isDirectory(candidate));
};
