import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCheckProject, runChecks } from '@link-loom/devkit';
import { RULES } from '@link-loom/react-generators/src/check/index.js';

import { analyzeRepo } from '../src/analyze.js';
import { applyMigration } from '../src/apply.js';

const LEGACY = fileURLToPath(new URL('./fixtures/legacy-app', import.meta.url));

/** The draft finished the way a person would: Spanish for every text and the sidebar row. */
const finished = () => {
  const { decisions } = analyzeRepo(LEGACY);
  return {
    ...decisions,
    project: { ...decisions.project, name: 'Acme Admin', descriptionEs: 'La consola de administración de Acme.' },
    texts: decisions.texts.map((text) => ({
      ...text,
      es: { 'Every item': 'Todos los ítems', 'Item photo': 'Foto del ítem', ready: 'lista', Items: 'Ítems' }[text.text],
    })),
    navigation: decisions.navigation.map((row) => ({ ...row, labelEs: 'Ítems', sectionEs: 'Gestión' })),
  };
};

describe('migrate analyze', () => {
  it('follows routes a function returns, into the file that defines it', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-routes-'));
    const write = (file, content) => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), content);
    };
    write('package.json', JSON.stringify({ name: 'routed-app', dependencies: { 'react-router-dom': '7.0.0' } }));
    write('src/main.jsx', 'import App from "./App";\nexport default App;\n');
    write(
      'src/App.jsx',
      [
        'import { Routes, Route } from "react-router-dom";',
        'import ClientRoutes from "./routes/client.routes";',
        '',
        'export default function App() {',
        '  const clientRoutes = ClientRoutes();',
        '  return <Routes>{clientRoutes}</Routes>;',
        '}',
        '',
      ].join('\n'),
    );
    write(
      'src/routes/client.routes.jsx',
      [
        'import { Navigate, Route } from "react-router-dom";',
        'import ReportRoutes from "./report.routes";',
        'import Home from "../pages/Home.page";',
        'import Support from "../pages/Support.page";',
        'import Hub from "../pages/Hub.page";',
        '',
        'const ClientRoutes = () => (',
        '  <Route path="/client">',
        '    <Route path="home" element={<Home />} />',
        '    <Route path="support" element={<Support />}>',
        '      <Route index element={<Navigate to="hub" replace />} />',
        '      <Route path="hub" element={<Hub />} />',
        '    </Route>',
        '    {ReportRoutes()}',
        '  </Route>',
        ');',
        'export default ClientRoutes;',
        '',
      ].join('\n'),
    );
    write(
      'src/routes/report.routes.jsx',
      [
        'import { Route } from "react-router-dom";',
        'import Reports from "../pages/Reports.page";',
        '',
        'const ReportRoutes = () => <Route path="report" element={<Reports />} />;',
        'export default ReportRoutes;',
        '',
      ].join('\n'),
    );
    write('src/pages/Home.page.jsx', 'export default function Home() {\n  return null;\n}\n');
    write(
      'src/pages/Support.page.jsx',
      'import { Outlet } from "react-router-dom";\nexport default function Support() {\n  return <Outlet />;\n}\n',
    );
    write('src/pages/Hub.page.jsx', 'export default function Hub() {\n  return null;\n}\n');
    write('src/pages/Reports.page.jsx', 'export default function Reports() {\n  return null;\n}\n');

    const { inventory } = analyzeRepo(root);

    expect(inventory.routes.map((route) => [route.path, route.file])).toEqual([
      ['/client/home', 'src/pages/Home.page.jsx'],
      ['/client/support/hub', 'src/pages/Hub.page.jsx'],
      ['/client/report', 'src/pages/Reports.page.jsx'],
    ]);
    expect(inventory.routes[1].parent).toEqual({
      path: '/client/support',
      file: 'src/pages/Support.page.jsx',
      index: 'hub',
    });
  });

  it("keeps the app's own maintenance page with keepOwnPages", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-own-pages-'));
    const write = (file, content) => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), content);
    };
    write('package.json', JSON.stringify({ name: 'own-pages-app', dependencies: { 'react-router-dom': '7.0.0' } }));
    write('src/main.jsx', 'import App from "./App";\nexport default App;\n');
    write(
      'src/App.jsx',
      [
        'import { Routes, Route } from "react-router-dom";',
        'import Maintenance from "./pages/maintenance/Maintenance.page";',
        '',
        'export default function App() {',
        '  return (',
        '    <Routes>',
        '      <Route path="/client/maintenance" element={<Maintenance />} />',
        '    </Routes>',
        '  );',
        '}',
        '',
      ].join('\n'),
    );
    write('src/pages/maintenance/Maintenance.page.jsx', 'export default function Maintenance() {\n  return null;\n}\n');
    const page = (options) =>
      analyzeRepo(root, options).decisions.files.find(
        (decision) => decision.file === 'src/pages/maintenance/Maintenance.page.jsx',
      );

    expect(page()).toMatchObject({ action: 'discard' });
    expect(page({ keepOwnPages: true })).toMatchObject({ action: 'move', kind: 'page' });
    expect(analyzeRepo(root, { keepOwnPages: true }).decisions.links).toEqual({});
  });

  it("keeps MUI's own theme for an app whose frame never set one", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-mui-'));
    const write = (file, content) => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), content);
    };
    write(
      'package.json',
      JSON.stringify({ name: 'mui-app', dependencies: { 'react-router-dom': '7.0.0', '@mui/material': '6.0.0' } }),
    );
    write('src/main.jsx', 'import App from "./App";\nexport default App;\n');
    const app = (frame) =>
      `import { Routes, Route } from "react-router-dom";\nimport { ThemeProvider } from "@mui/material";\n\nexport default function App() {\n  return ${frame};\n}\n`;

    write('src/App.jsx', app('<Routes><Route path="/" element={null} /></Routes>'));
    expect(analyzeRepo(root).decisions.project.muiTheme).toBe('material');

    write(
      'src/App.jsx',
      app('<ThemeProvider theme={{}}><Routes><Route path="/" element={null} /></Routes></ThemeProvider>'),
    );
    expect(analyzeRepo(root).decisions.project.muiTheme).toBeUndefined();
  });

  it("keeps the old frame's route gates: their routes remember them and their file is carried", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-guard-'));
    const write = (file, content) => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), content);
    };
    write('package.json', JSON.stringify({ name: 'guarded-app', dependencies: { 'react-router-dom': '7.0.0' } }));
    write('src/main.jsx', 'import App from "./App";\nexport default App;\n');
    write(
      'src/App.jsx',
      [
        'import { Routes, Route } from "react-router-dom";',
        'import LayoutBusiness from "./layouts/LayoutBusiness";',
        'import AdminRoute from "./components/layouts/auth/AdminRoute";',
        'import Users from "./pages/Users.page";',
        '',
        'export default function App() {',
        '  return (',
        '    <Routes>',
        '      <Route path="/client" element={<LayoutBusiness />}>',
        '        <Route path="admin" element={<AdminRoute />}>',
        '          <Route path="users" element={<Users />} />',
        '        </Route>',
        '      </Route>',
        '    </Routes>',
        '  );',
        '}',
        '',
      ].join('\n'),
    );
    const outlet =
      'import { Outlet } from "react-router-dom";\nexport default function Frame() {\n  return <Outlet />;\n}\n';
    write('src/layouts/LayoutBusiness.jsx', outlet);
    write('src/components/layouts/auth/AdminRoute.jsx', outlet);
    write('src/pages/Users.page.jsx', 'export default function Users() {\n  return null;\n}\n');

    const { decisions } = analyzeRepo(root);

    expect(decisions.routes).toEqual([
      expect.objectContaining({
        path: '/client/admin/users',
        guard: { file: 'src/components/layouts/auth/AdminRoute.jsx' },
      }),
    ]);
    const byFile = Object.fromEntries(decisions.files.map((decision) => [decision.file, decision]));
    expect(byFile['src/components/layouts/auth/AdminRoute.jsx']).toMatchObject({ action: 'move' });
    expect(byFile['src/layouts/LayoutBusiness.jsx']).toMatchObject({ action: 'discard' });
  });

  it('reads the routes, the files in use, the texts, the sidebar and the brand', () => {
    const { inventory, decisions } = analyzeRepo(LEGACY);
    const byFile = Object.fromEntries(decisions.files.map((decision) => [decision.file, decision]));

    expect(inventory.routes).toEqual([
      {
        path: '/admin/item',
        component: 'InventoryItems',
        file: 'src/pages/inventory/InventoryItems.jsx',
        layout: 'LayoutAdmin',
      },
    ]);
    expect(byFile['src/pages/inventory/InventoryItems.jsx']).toMatchObject({
      action: 'move',
      kind: 'page',
      domain: 'item',
      name: 'InventoryItems',
    });
    expect(byFile['src/components/layouts/sidebar/SidebarAdmin.jsx']).toMatchObject({ action: 'discard' });
    expect(byFile['src/hooks/useUnused.hook.js']).toMatchObject({ action: 'discard', reason: 'nothing imports it' });
    expect(byFile['src/services/base/api.service.js']).toMatchObject({ kind: 'service', base: true });
    expect(decisions.navigation).toEqual([
      {
        id: 'items',
        to: '/admin/item',
        labelEn: 'Items',
        labelEs: '',
        icon: 'category',
        sectionEn: 'Management',
        sectionEs: '',
      },
    ]);
    expect(decisions.texts.map((text) => text.text)).toEqual(['Every item', 'Item photo', 'ready', 'Items']);
    expect(decisions.project).toMatchObject({ variant: 'admin', primaryColor: '#563e2e', stoneos: false });
    expect(decisions.assets).toEqual([{ path: '/assets/images/item.svg', keep: true }]);
  });
});

describe('migrate apply', () => {
  it('builds the new project from the decisions and leaves the legacy one untouched', async () => {
    const before = fs.readFileSync(path.join(LEGACY, 'src/components/pages/item/ItemSummary.jsx'), 'utf8');
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'loom-migrate-')), 'acme-admin');
    const outcome = await applyMigration({ decisions: finished(), outDir: out });
    const read = (file) => fs.readFileSync(path.join(out, file), 'utf8');

    const page = read('src/pages/item/ItemInventoryItems.page.jsx');
    expect(page).toContain(
      'usePageMeta({ title: copy.item.inventoryItems.items, breadcrumb: [{ label: copy.item.inventoryItems.items }] });',
    );
    expect(page).not.toContain('useEffect');
    // The page still reads isAdmin from the outlet context, which the new frame gives as the old one did.
    expect(page).toContain('const { isAdmin } = useOutletContext();');
    expect(read('src/layouts/LayoutApp.jsx')).toContain('<LegacyFrameOutlet />');
    expect(read('src/components/layouts/legacy-frame/LegacyFrameOutlet.component.jsx')).toContain('isAdmin: true,');
    // The frame says the page loaded, and gives back the space and the theme properties of the legacy stylesheet.
    expect(read('src/components/layouts/legacy-frame/LegacyFrameOutlet.component.jsx')).toContain('<OnPageLoaded />');
    const frameStyles = read('src/styles/legacy-frame.css');
    expect(frameStyles).toMatch(
      /\.content-page \.content \{\n {2}padding-right: 12px;\n {2}padding-bottom: 65px;\n {2}padding-left: 12px;\n\}/,
    );
    expect(frameStyles).toContain('--ct-bg-topbar-dark: var(--ct-gray-900);');
    expect(frameStyles).toContain('--ct-gray-900: #233058;');
    expect(frameStyles).not.toContain('--ct-unused');
    expect(read('src/styles/index.css')).toContain('@import "./legacy-frame.css";');
    expect(read('MIGRATION.md')).toContain('--ct-bg-topbar-dark');
    expect(page).toContain('import ItemSummary from "@components/pages/item/ItemSummary.component";');

    const summary = read('src/components/pages/item/ItemSummary.component.jsx');
    expect(summary).toContain('<h2>{copy.item.itemSummary.everyItem}</h2>');
    expect(summary).toContain('borderColor: LEGACY_COLORS.hex838790');
    expect(summary).toContain('import InventoryItemService from "@services/inventory/item/inventory-item.service";');
    expect(read('src/i18n/es.js')).toContain('everyItem: "Todos los ítems",');
    expect(read('src/constants/theme.js')).toContain('brandBeige: LEGACY_COLORS.hexfef2e6');
    expect(read('src/constants/theme.js')).toContain('hexfef2e6: "var(--ll-legacy-hexfef2e6)"');
    expect(read('src/styles/legacy-colors.css')).toMatch(/:root \{[\s\S]*--ll-legacy-hexfef2e6: #fef2e6;/);
    // The whole legacy public folder comes along, but not the old theme's vendor folders.
    expect(fs.existsSync(path.join(out, 'public/images/catalog/card.svg'))).toBe(true);
    // What the legacy repo ignored stays ignored (its real env files).
    expect(read('.gitignore')).toContain('.env.production');
    expect(fs.existsSync(path.join(out, 'public/assets/libs/vendor/vendor.css'))).toBe(false);
    expect(read('src/styles/legacy-colors.css')).toContain('[data-bs-theme="dark"]');
    expect(read('src/styles/index.css')).toContain('@import "./legacy-colors.css";');
    expect(read('src/routes/domains/item/item-inventory-items.routes.jsx')).toContain(
      '<Route path="item" element={<ItemInventoryItemsPage />} />',
    );
    expect(read('src/components/layouts/sidebar/navigation.js')).toContain(
      '{ id: "items", kind: "link", labelKey: "nav.items", icon: "category", to: "/item", sectionKey: "nav.sections.items" }',
    );
    expect(read('src/i18n/es.js')).toContain('items: "Gestión",');
    expect(fs.existsSync(path.join(out, 'public/images/catalog/card.svg'))).toBe(true);
    expect(fs.existsSync(path.join(out, 'public/assets/libs/vendor/vendor.css'))).toBe(false);
    expect(fs.existsSync(path.join(out, 'tests/components/pages/item/ItemSummary.test.jsx'))).toBe(true);
    expect(fs.existsSync(path.join(out, 'src/components/pages/item/item-summary.css'))).toBe(true);
    expect(read('MIGRATION.md')).toContain('LEGACY_COLORS');
    expect(fs.readFileSync(path.join(LEGACY, 'src/components/pages/item/ItemSummary.jsx'), 'utf8')).toBe(before);

    const manifest = JSON.parse(read('loom.json'));
    const report = runChecks({ rules: RULES, project: createCheckProject({ root: out, manifest }) });
    expect(report.checks.filter((check) => !check.ok).map((check) => check.id)).toEqual([]);
    expect(outcome.pending).toEqual(expect.arrayContaining([expect.stringContaining('LEGACY_COLORS')]));
  }, 30000);
});

describe('migrate apply, before building', () => {
  it('answers the plan of a dry run and writes nothing', async () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'loom-migrate-')), 'acme-admin');
    const outcome = await applyMigration({ decisions: finished(), outDir: out, dryRun: true });

    expect(outcome.plan.create.map((entry) => entry.path)).toContain('src/pages/item/ItemInventoryItems.page.jsx');
    expect(fs.existsSync(out)).toBe(false);
  }, 30000);

  it('refuses two texts that share a key with different words', async () => {
    const decisions = finished();
    decisions.texts = decisions.texts.map((text) => ({ ...text, key: 'item.same' }));

    await expect(
      applyMigration({ decisions, outDir: path.join(os.tmpdir(), 'never-written'), dryRun: true }),
    ).rejects.toMatchObject({ code: 'E_VALIDATION' });
  });

  it('refuses carried code that uses a name whose file is discarded', async () => {
    const decisions = finished();
    decisions.files = decisions.files.map((decision) =>
      decision.file.includes('inventory-item') || decision.file.includes('InventoryItem.service')
        ? { file: decision.file, action: 'discard' }
        : decision,
    );

    await expect(
      applyMigration({ decisions, outDir: path.join(os.tmpdir(), 'never-written'), dryRun: true }),
    ).rejects.toMatchObject({
      code: 'E_VALIDATION',
      details: {
        problems: [expect.objectContaining({ message: expect.stringContaining('uses InventoryItemService') })],
      },
    });
  });

  it('lists the texts of the decisions that match no text of the code', async () => {
    const decisions = finished();
    decisions.texts.push({ ...decisions.texts[0], start: 1, text: 'Invented', key: 'item.invented', en: 'x', es: 'y' });
    const outcome = await applyMigration({
      decisions,
      outDir: path.join(os.tmpdir(), 'never-written-2'),
      dryRun: true,
    });

    expect(outcome.pending).toEqual(expect.arrayContaining([expect.stringContaining('no text at offset 1')]));
  }, 30000);
});

describe('migrate apply with replaces', () => {
  it("keeps the legacy page over the new project's own at the same place", async () => {
    const decisions = finished();
    const page = decisions.files.find((decision) => decision.file === 'src/pages/inventory/InventoryItems.jsx');
    Object.assign(page, { domain: 'maintenance', name: 'General', replaces: true });
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-replaces-'));
    fs.rmSync(out, { recursive: true });

    await applyMigration({ decisions, outDir: out, install: false });

    expect(fs.readFileSync(path.join(out, 'src/pages/maintenance/MaintenanceGeneral.page.jsx'), 'utf8')).toContain(
      'export default function InventoryItems',
    );
    // The new project already routes its maintenance page: the legacy one takes those routes, no module of its own.
    expect(fs.existsSync(path.join(out, 'src/routes/domains/maintenance'))).toBe(false);
    // The template's maintenance component only served its page: it goes with it, and its test.
    expect(fs.existsSync(path.join(out, 'src/components/pages/maintenance/MaintenanceGeneral.component.jsx'))).toBe(
      false,
    );
    expect(fs.existsSync(path.join(out, 'tests/components/pages/maintenance/MaintenanceGeneral.test.jsx'))).toBe(false);
    const root = path.join(out, 'src/routes/root');
    expect(fs.existsSync(root) && fs.readdirSync(root).some((file) => /maintenance/.test(file))).toBe(false);
  });
});

describe('migrate apply with the legacy lockfile', () => {
  it("keeps the kit's peers at the versions the legacy app ran", async () => {
    const source = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-peers-src-'));
    fs.cpSync(LEGACY, source, { recursive: true });
    fs.writeFileSync(
      path.join(source, 'package-lock.json'),
      JSON.stringify({
        packages: {
          'node_modules/@link-loom/react-sdk': {
            version: '1.1.80',
            peerDependencies: { '@mui/x-data-grid': '^7.17.0 || ^8.0.0', 'left-pad': '*' },
            peerDependenciesMeta: { 'left-pad': { optional: true } },
          },
          'node_modules/@mui/x-data-grid': { version: '7.29.12' },
          'node_modules/left-pad': { version: '1.3.0' },
        },
      }),
    );
    const decisions = { ...finished(), source };
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-peers-'));
    fs.rmSync(out, { recursive: true });

    await applyMigration({ decisions, outDir: out, install: false });

    const { dependencies } = JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8'));
    expect(dependencies['@mui/x-data-grid']).toBe('7.29.12');
    expect(dependencies['left-pad']).toBeUndefined();
  });
});
