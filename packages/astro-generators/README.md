# @link-loom/astro-generators

Astro generators for the Link Loom CLI: the `landing` template and its pieces.

| Generator   | What it writes                                                                                                                                                                                                                                                                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `landing`   | The Mi Retail landing frame (header, footer, language, sticky call to action, SEO and structured data) in English and Spanish (`--locales en,es,zh` adds Simplified Chinese), the home's hero and closing call to action, contact and legal pages, brand files and the image pipeline. Layers: `blog`, `search` (Pagefind), `editor` (development only) |
| `page`      | A page in every language of the site: its view (hero and closing call to action), breadcrumb title, copy and menu or footer entry                                                                                                                                                                                                                       |
| `section`   | A section of a page from the standard kinds: hero, page-hero, logos, cards, split, faq, prose, final-cta, page-cta                                                                                                                                                                                                                                      |
| `blog-post` | A post in every language of the site, parallel by `base_slug`                                                                                                                                                                                                                                                                                           |
| `copy`      | One text in every dictionary, or a new value for an existing one (`--replace`)                                                                                                                                                                                                                                                                          |

The languages of a landing are `locales` in its `loom.json` (`en` and `es` by default, `zh` optional, English always
one of them); every generator and check rule reads them from there, so a landing made before the field existed keeps
working as English and Spanish. Per-language templates live in each layer's `locale-files/` folder (for example
`locale-files/src/pages/__locale__/contact.astro.ejs`) and are rendered once per language with `locale` in the data.

`link-loom check` runs the landing rules (structure, mirrored pages, links, sections, copy, copy parity, colour
tokens, images, secrets); `link-loom describe --project` lists pages with their sections, navigation and posts.

## License

The generators are [Apache-2.0](LICENSE). The files they write into a project belong to that project: use,
change and license them under any terms, with no attribution required.
