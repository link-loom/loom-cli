import assert from 'node:assert/strict';
import path from 'node:path';
import { descriptionSeed, loadManifest, looksSpanish, resolveAppSpec } from '../src/lib/app-spec.js';
import { WORKSPACE_ROOT } from './helpers.js';
import { PRICING_BASES, pricingCharges, pricingFromCatalog } from '../src/lib/pricing.js';

const SPANISH_PARAGRAPH =
  '**Qué hace.** Es el libro mayor de la organización. Maneja el catálogo de cuentas jerárquico y configurable: plantilla NIIF por defecto, plantilla estilo PUC opcional (el PUC ya no es obligatorio), o catálogo importado. Cada cuenta se mapea a estados financieros, conceptos de exógena, renglones del 2516 y taxonomía XBRL. Registra comprobantes manuales y automát';

const manifest = {
  suites: [{ slug: 'finance', name: 'Finance' }],
  apps: [
    {
      slug: 'stoneos-accounting',
      name: 'Accounting',
      suite: 'finance',
      suite_name: 'Finance',
      category: 'finance',
      backend: true,
      description: SPANISH_PARAGRAPH,
    },
    {
      slug: 'stoneos-accountant-hub',
      name: 'Accountant Hub',
      suite: 'finance',
      category: 'finance',
      backend: false,
      description: '',
    },
    {
      slug: 'stoneos-billing',
      name: 'Billing',
      name_es: 'Facturación',
      suite: 'finance',
      category: 'finance',
      backend: true,
      price: 'Incluida',
      description_en: 'Invoices and credit notes.',
      description_es: 'Facturas y notas crédito.',
    },
  ],
};

describe('app spec', () => {
  test('the manifest description (Spanish markdown from the suite doc) seeds only the Spanish description', () => {
    const { app, warnings, fromManifest } = resolveAppSpec({ slug: 'stoneos-accounting', flags: {}, manifest });

    assert.equal(fromManifest, true);
    assert.equal(app.description, 'Accounting for StoneOS.');
    assert.equal(
      app.descriptionEs,
      'Es el libro mayor de la organización. Maneja el catálogo de cuentas jerárquico y configurable: plantilla NIIF por defecto, plantilla estilo PUC opcional (el PUC ya no es obligatorio), o catálogo importado.',
    );
    assert.equal(app.nameEs, 'Accounting');
    assert.equal(app.backend, true);
    assert.ok(warnings.some((warning) => warning.startsWith('English description missing')));
    assert.ok(warnings.some((warning) => warning.startsWith('Spanish description seeded')));
    assert.ok(warnings.some((warning) => warning.startsWith('Spanish name missing')));
  });

  test('explicit manifest fields and flags win, and --no-backend overrides the manifest', () => {
    const billing = resolveAppSpec({ slug: 'stoneos-billing', flags: {}, manifest });
    assert.equal(billing.app.nameEs, 'Facturación');
    assert.equal(billing.app.description, 'Invoices and credit notes.');
    assert.equal(billing.app.descriptionEs, 'Facturas y notas crédito.');
    assert.equal(billing.app.suiteName, 'Finance');
    assert.deepEqual(billing.warnings, []);

    const flagged = resolveAppSpec({
      slug: 'stoneos-billing',
      flags: { name: 'Invoicing', 'no-backend': true },
      manifest,
    });
    assert.equal(flagged.app.name, 'Invoicing');
    assert.equal(flagged.app.backend, false);

    const hub = resolveAppSpec({ slug: 'stoneos-accountant-hub', flags: {}, manifest });
    assert.equal(hub.app.backend, false);
    assert.equal(hub.app.suiteName, 'Finance');
    assert.equal(hub.app.descriptionEs, 'Accountant Hub para StoneOS.');
    assert.ok(
      hub.warnings.some(
        (warning) => warning.startsWith('Spanish description missing') && warning.includes('placeholder'),
      ),
    );
  });

  test('apps outside the manifest need --name and --suite; slugs are validated', () => {
    assert.throws(() => resolveAppSpec({ slug: 'stoneos-probe', flags: {}, manifest }), /--name and --suite/);
    assert.throws(() => resolveAppSpec({ slug: 'Bad_Slug', flags: {}, manifest }), /Invalid slug/);

    const probe = resolveAppSpec({ slug: 'stoneos-probe', flags: { name: 'Probe', suite: 'samples' }, manifest: null });
    assert.equal(probe.app.suiteName, 'Samples');
    assert.equal(probe.app.category, 'samples');
    assert.equal(probe.fromManifest, false);
  });

  test('the catalog price reaches the spec, and a price that charges is reported', () => {
    const billing = resolveAppSpec({ slug: 'stoneos-billing', flags: {}, manifest });
    assert.deepEqual(billing.app.pricing, { model: 'free', basis: PRICING_BASES.included, terms: 'Incluida' });

    const paid = resolveAppSpec({ slug: 'stoneos-billing', flags: { price: 'Paga por vehículo activo' }, manifest });
    assert.deepEqual(paid.app.pricing, { model: 'free', basis: PRICING_BASES.paid, terms: 'Paga por vehículo activo' });
    assert.ok(
      paid.warnings.some(
        (warning) => warning.includes('charges for something') && warning.includes('Paga por vehículo activo'),
      ),
    );

    const unpriced = resolveAppSpec({ slug: 'stoneos-accountant-hub', flags: {}, manifest });
    assert.equal(unpriced.app.pricing, null);
    assert.ok(unpriced.warnings.some((warning) => warning.startsWith('Catalog price missing')));
  });

  test('catalog prices map to a basis, and charges are told apart from what the suite includes', () => {
    const cases = [
      ['Incluida en la suite', PRICING_BASES.included, false],
      ['Incluida (también en Commerce Essentials)', PRICING_BASES.included, false],
      ['Incluida; también suelta, por vehículo al mes', PRICING_BASES.included, true],
      ['Incluida; medida por transacción', PRICING_BASES.included, true],
      ['Incluida hasta N canales; los adicionales se miden', PRICING_BASES.included, true],
      ['Gratuita para pacientes', PRICING_BASES.free, false],
      ['Gratis para contadores', PRICING_BASES.free, false],
      ['Gratuita para comprar; comisión por transacción', PRICING_BASES.free, true],
      ['Paga por caja activa', PRICING_BASES.paid, true],
      ['Plan superior', PRICING_BASES.paid, true],
      ['Por envío (medido)', PRICING_BASES.paid, true],
    ];

    for (const [price, basis, charges] of cases) {
      const pricing = pricingFromCatalog(`  ${price} `);
      assert.equal(pricing.model, 'free', price);
      assert.equal(pricing.basis, basis, price);
      assert.equal(pricing.terms, price);
      assert.equal(pricingCharges(pricing), charges, price);
    }
    assert.equal(pricingFromCatalog(''), null);
    assert.equal(pricingCharges(null), false);
  });

  test('seeds keep whole sentences, drop markdown and stay short', () => {
    assert.deepEqual(
      descriptionSeed('**Nómina**: cada corrida calcula conceptos. Usa **transacciones** y [workers](x.md).'),
      {
        text: 'Nómina: cada corrida calcula conceptos. Usa transacciones y workers.',
      },
    );
    assert.deepEqual(descriptionSeed('**Qué hace**. Lleva la cartera. Cobra *con recordatorios* a tiempo.'), {
      text: 'Lleva la cartera. Cobra con recordatorios a tiempo.',
    });
    assert.deepEqual(descriptionSeed(`Una frase ${'muy '.repeat(120)}larga sin punto`), {
      text: null,
      issue: 'has no whole sentence',
    });
    assert.equal(descriptionSeed(`**Qué hace.** Es ${'una frase muy larga, '.repeat(20)}sin final corto.`).text, null);
    assert.equal(
      looksSpanish('Se confirma como app propia: mide la experiencia en toda StoneOS y la reutilizan.'),
      true,
    );
    assert.equal(looksSpanish("The accountant's hub: every client in one place."), false);
  });

  test('a paragraph that is a list, a note about the document or code is left for the app agent', () => {
    assert.deepEqual(
      descriptionSeed('**Qué hace.** - **Avisos de falla** desde cualquier canal. - **Taxonomía** de fallas.'),
      {
        text: null,
        issue: 'starts with a list',
      },
    );
    assert.deepEqual(
      descriptionSeed('Nombre en la tienda: **Garantías** (*Warranties*). Funde dos apps del catálogo original (§6).'),
      {
        text: null,
        issue: 'only has notes about the suite document, the workload profile or a competitor',
      },
    );
    assert.equal(
      descriptionSeed('App agregada en esta evaluación (§6). Administra el programa de seguridad.').text,
      'Administra el programa de seguridad.',
    );
    assert.deepEqual(
      descriptionSeed(
        '**Altamente transaccional en los cierres**: cada corrida calcula conceptos. Por eso tiene perfil alto y usa workers.',
      ),
      { text: null, issue: 'only has notes about the suite document, the workload profile or a competitor' },
      'the workload profile is platform sizing, not store copy',
    );
    assert.equal(
      descriptionSeed('Lleva la cartera por cliente. **Perfil medio**: recalcula los saldos cada noche.').text,
      'Lleva la cartera por cliente.',
    );
    assert.deepEqual(
      descriptionSeed('**Qué hace.** No tiene backend: guarda sus definiciones con `sdk.data`. Lee los KPIs.'),
      {
        text: null,
        issue: 'opens with a sentence that names code (`…`)',
      },
    );
    assert.equal(
      descriptionSeed('**Qué hace.** Mide la calidad. La publica en `quality.measured`. Avisa a tiempo.').text,
      'Mide la calidad.',
      'the seed stops before a sentence that names code',
    );
    assert.equal(
      descriptionSeed(
        'Es el dueño de las inspecciones; lo reutiliza Occupational Health & Safety (`stoneos-occupational-health`) de Human Resources.',
      ).text,
      'Es el dueño de las inspecciones; lo reutiliza Occupational Health & Safety de Human Resources.',
      'an aside that is only a slug is dropped',
    );
  });

  test('notes about the suite document, its asides and competitors never reach the store copy', () => {
    assert.equal(
      descriptionSeed(
        'La app que pidió el fundador: la gestión de turnos de bancos y clínicas. La persona toma un turno y espera.',
      ).text,
      'La gestión de turnos de bancos y clínicas. La persona toma un turno y espera.',
      'a lead-in about who asked for the app is dropped',
    );
    assert.equal(
      descriptionSeed(
        'Se define aquí porque Energy & Utilities es su usuario más exigente, pero es la **dueña única de los permisos de trabajo** en StoneOS: la usan Construction y Agriculture. La puerta previa sigue siendo de Service.',
      ).text,
      'Es la dueña única de los permisos de trabajo en StoneOS: la usan Construction y Agriculture. La puerta previa sigue siendo de Service.',
      'why the document defines the app is not part of the description',
    );
    assert.deepEqual(
      descriptionSeed(
        'Se define aquí y se propone como **dueña única del monitoreo ambiental** en StoneOS: la usan Manufacturing y Agriculture. Los permisos que originan el monitoreo son de Obligations.',
      ),
      { text: null, issue: 'opens with a note about where the suite document defines the app' },
      'the sentences after a defining note describe boundaries, not the app',
    );
    assert.equal(
      descriptionSeed(
        '**Qué hace.** Es la dueña de los **eventos y salones** (capability map); F&B la reutiliza para banquetes. - **Salones:** espacios.',
      ).text,
      'Es la dueña de los eventos y salones; F&B la reutiliza para banquetes.',
    );
    assert.equal(
      descriptionSeed(
        '**Qué hace.** Es el espacio del contador, que es el canal por el que Alegra crece. Una persona ve sus clientes: - el cierre.',
      ).text,
      'Es el espacio del contador.',
      'a closing clause that names a competitor is dropped',
    );
    assert.equal(
      descriptionSeed(
        '**Qué hace.** Lleva el tratamiento contable de los activos, y va más allá del módulo de Alegra: - **Alta:** desde una compra.',
      ).text,
      'Lleva el tratamiento contable de los activos.',
    );
    assert.equal(
      descriptionSeed('**Qué hace.** Maneja presupuestos. Avisa las desviaciones. Es un diferencial frente a Alegra.')
        .text,
      'Maneja presupuestos. Avisa las desviaciones.',
      'a sentence that names a competitor is dropped',
    );
    assert.deepEqual(descriptionSeed('Sigue la técnica de condiciones de SAP.'), {
      text: null,
      issue: 'only has notes about the suite document, the workload profile or a competitor',
    });
    assert.equal(
      descriptionSeed(
        'Convierte las lecturas en consumos. Assets deja expresamente a esta edición el consumo facturado.',
      ).text,
      'Convierte las lecturas en consumos.',
    );
    assert.equal(
      descriptionSeed(
        'Es el registro único de las cosas físicas. Respalda la referencia de activo de la Business Core, que desde ahora apunta aquí.',
      ).text,
      'Es el registro único de las cosas físicas.',
    );
  });

  test('dotted identifiers do not split sentences, and a list intro closes the lead', () => {
    assert.equal(
      descriptionSeed(
        '**Qué hace.** Recibe `commerce.pos.sale-line.fired` y enruta. Es la pantalla de cocina. Tiene: - platos; - notas.',
      ).text,
      null,
      'the first sentence names code, whatever its dots',
    );
    assert.equal(
      descriptionSeed('**Qué hace.** Es la pantalla de cocina, p. ej. la de barra. Hace esto: - platos. - notas.').text,
      'Es la pantalla de cocina, p. ej. la de barra.',
    );
    assert.equal(
      descriptionSeed(
        '**Qué hace.** Es el motor de la compra digital para el cliente: - **Carritos** con precio. - **Pago** alojado.',
      ).text,
      'Es el motor de la compra digital para el cliente.',
    );
    assert.equal(
      descriptionSeed('**Qué hace.** Registra el viaje. La gestión incluye: - salidas; - llegadas.').text,
      'Registra el viaje.',
    );
  });

  // Reads the real manifest, so it runs inside the workspace only.
  const realManifest =
    WORKSPACE_ROOT && loadManifest(path.join(WORKSPACE_ROOT, 'stoneos', 'docs', 'progress', 'manifest.json'));
  (realManifest ? test : test.skip)(
    'every Spanish seed of the real manifest is clean prose, or a placeholder with a warning',
    () => {
      for (const entry of realManifest.apps) {
        const { app, warnings } = resolveAppSpec({ slug: entry.slug, flags: {}, manifest: realManifest });
        const seeded = warnings.some((warning) => warning.startsWith('Spanish description seeded'));

        if (!seeded) {
          assert.equal(app.descriptionEs, `${app.nameEs} para StoneOS.`, entry.slug);
          assert.ok(
            warnings.some(
              (warning) => /^Spanish description (NOT seeded|missing)/.test(warning) && warning.includes('placeholder'),
            ),
            entry.slug,
          );
          continue;
        }

        assert.match(app.descriptionEs, /^[¿¡"“(]?[A-ZÁÉÍÓÚÑ]/, `${entry.slug} starts a sentence`);
        assert.match(app.descriptionEs, /[.!?]$/, `${entry.slug} ends a sentence`);
        // eslint-disable-next-line no-control-regex -- the scanner's code markers must never reach the copy.
        assert.doesNotMatch(app.descriptionEs, /[*`[\]\u0002\u0003…§]|\s-\s/, `${entry.slug} is plain prose`);
        assert.doesNotMatch(
          app.descriptionEs,
          /capability map|fundador|se define aquí|se propone|esta edición|desde ahora|\b(?:Alegra|Siigo|SAP|Odoo)\b/i,
          `${entry.slug} has no note about the suite document and names no competitor`,
        );
        assert.ok(app.descriptionEs.length <= 300, entry.slug);
      }
    },
  );
});
