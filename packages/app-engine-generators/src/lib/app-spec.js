// Ported from stoneos/tools/lib/app-spec.mjs: keep both in step until new-app.mjs runs on this collection.
import fs from 'node:fs';
import { ERROR_CODES, LoomError } from '@link-loom/devkit';
import { pricingCharges, pricingFromCatalog } from './pricing.js';
import { toPascalCase } from './template.js';

export const SLUG_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

// A usage mistake in what the app was given: the CLI answers it with exit code 2 and the fields to fill.
const invalid = (message, missing = []) => new LoomError(ERROR_CODES.validation, message, { missing, problems: [] });

export function loadManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) {
    return null;
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!manifest || !Array.isArray(manifest.apps)) {
    throw new Error(`${manifestPath} has no "apps" array`);
  }

  return manifest;
}

const firstFilled = (...values) => values.find((value) => typeof value === 'string' && value.trim() !== '')?.trim();

const SPANISH_CHARACTERS = /[áéíóúñ¿¡]/i;
const SPANISH_WORDS = /\b(el|la|los|las|de|del|que|un|una|para|con|por|sus|se|es|en|y|como)\b/gi;
const DESCRIPTION_MAX_LENGTH = 300;

// "**Qué hace.**" or "**Qué hace**." opens a section: dropped. "**Perfil alto**: …" is part of the
// sentence: it stays as "Perfil alto: …".
const HEADING_LABEL = /^\s*(?:\*\*[^*]+?[.:]\*\*|\*\*[^*]+\*\*\s*\.)\s*/;
const COLON_LABEL = /^\s*\*\*([^*]+)\*\*\s*:\s*/;
// The manifest flattens the section to one line, so a list item is " - " (or "* ", "1. ") in the text.
const LIST_MARKER = /(?:^|\s)(?:[-*+]|\d+[.)])\s+/;
// A sentence ends at . ! ? followed by a space and a capital; dots inside identifiers
// (`commerce.pos.tip.recorded`) and abbreviations followed by lowercase ("p. ej. el") do not end one.
const SENTENCE_BREAK = /(?<=[.!?])\s+(?=[¿¡"“(]?[A-ZÁÉÍÓÚÑ])/;
const SENTENCE_END = /[.!?]$/;
// Notes about the suite document itself, not about the app ("App agregada en esta evaluación (§6).",
// "Se define aquí porque …", "Assets deja a esta edición …", "…, que desde ahora apunta aquí."), and
// about its workload profile ("Altamente transaccional: …; por eso tiene perfil alto."): platform
// sizing, never store copy.
const EDITORIAL_SENTENCE =
  /§|^(?:nombre en la tienda|app agregada|altamente transaccional|se propone)\b|^se define aquí|\bperfil (?:alto|medio|bajo)\b|\b(?:esta edición|desde ahora)\b/i;
// A lead-in about who asked for the app or why the suite document defines it ("La app que pidió el
// fundador: la gestión de turnos …", "Se define aquí porque …, pero es la dueña …"): the sentence
// starts after it.
const EDITORIAL_LEAD = /^(?:[^:.]*\bfundador\b[^:.]*:|se define aquí[^,.]*,\s*pero)\s*/i;
// An opening sentence that is still about where the document defines the app ("Se define aquí y se
// propone como dueña …") holds the description the app agent must write: the sentences after it
// describe boundaries, not the app.
const DEFINING_NOTE = /^(?:se define aquí|se propone)/i;
// Asides that point at the planning documents ("(capability map)").
const DOCUMENT_ASIDE = /\s*\((?:capability map|mapa de capacidades)\)/gi;
// The products the suite documents measure StoneOS against. Store copy never names them: a closing
// clause that does ("…, y va más allá del módulo de Alegra.") is dropped, and so is a sentence that
// does anywhere else.
const COMPETITOR = /\b(?:Alegra|Siigo|World Office|Helisa|Odoo|SAP)\b/;
const COMPETITOR_CLAUSE = new RegExp(`,[^,]*${COMPETITOR.source}[^,]*(?=[.!?]$)`);
const LEFTOVER_MARKUP = /[*`[\]]|\s-\s/;
// Code spans (`tip_policy`, `sdk.data`) are kept as marked text so a sentence that names code is
// never store copy: the seed stops before it.
const CODE_OPEN = '\u0002';
const CODE_CLOSE = '\u0003';
// eslint-disable-next-line no-control-regex -- the markers are control characters on purpose: prose never has them.
const CODE_SPAN = /\u0002[^\u0003]*\u0003/;

export function looksSpanish(text) {
  return SPANISH_CHARACTERS.test(text) || (String(text).match(SPANISH_WORDS) || []).length >= 3;
}

const plainInline = (markdown) =>
  markdown
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__/g, '')
    .replace(/(^|[\s(“"])\*([^*\s][^*]*?)\*(?=$|[\s).,;:!?”"])/g, '$1$2')
    .replace(/\s*\(`[^`]+`\)/g, '')
    .replace(/`([^`]*)`/g, `${CODE_OPEN}$1${CODE_CLOSE}`)
    .replace(/\s+/g, ' ')
    .trim();

const capitalized = (text) => text.charAt(0).toLocaleUpperCase('es') + text.slice(1);

const isEditorial = (sentence) => EDITORIAL_SENTENCE.test(sentence) || COMPETITOR.test(sentence);

// A sentence as store copy, or null when it is only a note about the suite document.
const storeSentence = (sentence) => {
  const cleaned = capitalized(
    sentence.replace(EDITORIAL_LEAD, '').replace(DOCUMENT_ASIDE, '').replace(COMPETITOR_CLAUSE, ''),
  );
  return isEditorial(cleaned) ? null : cleaned;
};

/**
 * The manifest's description is the first paragraph of the app's section in the (Spanish) suite
 * document, in markdown, flattened to one line and cut at 600 characters. This turns its lead prose
 * into a seed: no markdown, no leading section label ("Qué hace."), whole sentences only, at most
 * DESCRIPTION_MAX_LENGTH characters. A lead that ends in a colon only introduces the list after it:
 * alone it becomes a sentence, after other sentences it is dropped.
 *
 * Notes about the suite document, asides that point at it and mentions of competitors are dropped:
 * the store copy is about the app.
 *
 * Answers `{ text }`, or `{ text: null, issue }` when the paragraph has no seed that reads as a
 * description (it starts with a list, it only has notes about the document, it opens with where the
 * document defines the app, its first sentence is too long): the app agent writes that one, rather
 * than inheriting a broken fragment.
 */
export function descriptionSeed(markdown) {
  const labelled = String(markdown || '')
    .replace(HEADING_LABEL, '')
    .replace(COLON_LABEL, '$1: ');
  const listStart = labelled.search(LIST_MARKER);
  const lead = plainInline(listStart < 0 ? labelled : labelled.slice(0, listStart));

  if (!lead) {
    return { text: null, issue: 'starts with a list' };
  }

  const pieces = lead.split(SENTENCE_BREAK).map((piece) => piece.trim());
  const last = pieces[pieces.length - 1];
  const whole = SENTENCE_END.test(last) ? pieces : pieces.slice(0, -1);
  const candidates = whole.length || !last.endsWith(':') ? whole : [`${last.slice(0, -1).trimEnd()}.`];

  if (candidates.length && DEFINING_NOTE.test(candidates[0].replace(EDITORIAL_LEAD, ''))) {
    return { text: null, issue: 'opens with a note about where the suite document defines the app' };
  }

  const sentences = candidates.map(storeSentence).filter(Boolean);

  if (!sentences.length) {
    return {
      text: null,
      issue: pieces.some(isEditorial)
        ? 'only has notes about the suite document, the workload profile or a competitor'
        : 'has no whole sentence',
    };
  }

  if (CODE_SPAN.test(sentences[0])) {
    return { text: null, issue: 'opens with a sentence that names code (`…`)' };
  }

  if (sentences[0].length > DESCRIPTION_MAX_LENGTH) {
    return { text: null, issue: `opens with a sentence longer than ${DESCRIPTION_MAX_LENGTH} characters` };
  }

  let seed = '';
  for (const sentence of sentences) {
    const candidate = `${seed} ${sentence}`.trim();
    if (CODE_SPAN.test(sentence) || candidate.length > DESCRIPTION_MAX_LENGTH) {
      break;
    }
    seed = candidate;
  }

  const text = capitalized(seed);
  if (LEFTOVER_MARKUP.test(text)) {
    return { text: null, issue: 'keeps markup that is not prose' };
  }
  return { text };
}

/**
 * Resolves everything `create app` (and new-app.mjs) needs for one app: the manifest entry, with
 * the command-line flags taking precedence. A slug that is not in the manifest
 * (a sample app) needs at least --name and --suite.
 */
export function resolveAppSpec({ slug, flags, manifest }) {
  if (!SLUG_PATTERN.test(slug || '')) {
    throw invalid(`Invalid slug "${slug}" (lowercase letters, digits and single dashes)`);
  }

  const entry = manifest?.apps.find((app) => app.slug === slug) || null;
  const warnings = [];

  const name = firstFilled(flags.name, entry?.name);
  const suite = firstFilled(flags.suite, entry?.suite);
  if (!name || !suite) {
    throw invalid(
      `${slug} is not in the manifest: pass at least --name and --suite (and ideally --name-es, --description, --description-es)`,
      ['name', 'suite'].filter((field) => !(field === 'name' ? name : suite)),
    );
  }
  if (!SLUG_PATTERN.test(suite)) {
    throw invalid(`Invalid suite "${suite}" (lowercase letters, digits and single dashes)`);
  }

  const manifestSuite = manifest?.suites?.find((candidate) => candidate.slug === suite);
  let suiteName = firstFilled(flags['suite-name'], entry?.suite_name, manifestSuite?.name);
  if (!suiteName) {
    suiteName = suite
      .split('-')
      .map((part) => toPascalCase(part))
      .join(' ');
    warnings.push(`Suite name missing: using "${suiteName}"`);
  }

  let nameEs = firstFilled(flags['name-es'], entry?.name_es);
  if (!nameEs) {
    nameEs = name;
    warnings.push(
      `Spanish name missing: {{APP_NAME_ES}} = "${name}" (English). Write the Spanish name in files/src/i18n/es.js and wherever the template used it.`,
    );
  }

  const manifestDescription = firstFilled(entry?.description);
  const manifestDescriptionIsSpanish = Boolean(manifestDescription) && looksSpanish(manifestDescription);

  const englishSeed =
    manifestDescription && !manifestDescriptionIsSpanish ? descriptionSeed(manifestDescription).text : null;
  let description = firstFilled(flags.description, entry?.description_en, englishSeed);
  if (!description) {
    description = `${name} for StoneOS.`;
    warnings.push(
      `English description missing: {{APP_DESCRIPTION}} = "${description}". Write the real one (definition.js, files/src/i18n/en.js).`,
    );
  }

  let descriptionEs = firstFilled(flags['description-es'], entry?.description_es);
  const spanishSeed = !descriptionEs && manifestDescriptionIsSpanish ? descriptionSeed(manifestDescription) : null;
  if (spanishSeed?.text) {
    descriptionEs = spanishSeed.text;
    warnings.push(
      `Spanish description seeded from the suite document: "${descriptionEs}". Rewrite it as store copy (files/src/i18n/es.js).`,
    );
  }
  if (!descriptionEs) {
    descriptionEs = `${nameEs} para StoneOS.`;
    warnings.push(
      spanishSeed
        ? `Spanish description NOT seeded: the paragraph of ${slug} in the suite document ${spanishSeed.issue}, so no clean seed comes out of it. ` +
            `{{APP_DESCRIPTION_ES}} = "${descriptionEs}" is a placeholder: write the description in neutral Spanish (files/src/i18n/es.js, about.description) from the app's section of its suite document.`
        : `Spanish description missing: {{APP_DESCRIPTION_ES}} = "${descriptionEs}" is a placeholder. Write it in neutral Spanish (files/src/i18n/es.js).`,
    );
  }

  const pricing = pricingFromCatalog(firstFilled(flags.price, entry?.price));
  if (!pricing) {
    warnings.push(
      "Catalog price missing: definition.js keeps pricing { model: 'free' }. Pass --price with the suite catalog wording.",
    );
  }
  if (pricingCharges(pricing)) {
    warnings.push(
      `Catalog price "${pricing.terms}" charges for something (basis ${pricing.basis}). definition.js carries it in pricing.terms, but the ` +
        "platform's app pricing only has free and one_time, so pricing.model stays 'free': the amount and its Monetization plan are " +
        "the founder's decision (suite §12). Never publish it to a real store as free.",
    );
  }

  const category = firstFilled(entry?.category, suite);
  const backend = flags['no-backend'] ? false : entry ? entry.backend !== false : true;

  return {
    app: { slug, name, nameEs, description, descriptionEs, suite, suiteName, category, backend, pricing },
    fromManifest: Boolean(entry),
    warnings,
  };
}
