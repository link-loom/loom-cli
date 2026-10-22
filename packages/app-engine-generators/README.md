# @link-loom/app-engine-generators

Generators for App Engine apps, used by `@link-loom/cli`:

```bash
npx link-loom create app stoneos-payables \
  --description "Pay suppliers on time and see what you owe this week." \
  --description-es "Paga a tus proveedores a tiempo y mira lo que debes esta semana." --json
```

`create app` builds a StoneOS app from the `stoneos-business-app` scaffold of App Engine
(`src/official-apps/<category>/<slug>/`) and, when the app has a backend, its namespace in the LLC backend from the
`app-namespace` scaffold (`src/namespaces/<slug>/`). It registers both in their `index.js` under the registry lock the
StoneOS tools share. The app's name, suite, category, backend and price come from `stoneos/docs/progress/manifest.json`;
flags override them. The store copy in English and Spanish is required.

It runs inside the BSH workspace, which holds App Engine, the LLC backend and the manifest; anywhere else it answers
`E_NOT_AVAILABLE`. `--workspace <root>` points at the workspace from outside it, and `STONEOS_APP_ENGINE_ROOT`,
`STONEOS_BACKEND_ROOT`, `STONEOS_MANIFEST` and `STONEOS_LOCK_MODULE` redirect each location, as with
`stoneos/tools/new-app.mjs`, whose result it reproduces.

## License

[Apache-2.0](LICENSE).
