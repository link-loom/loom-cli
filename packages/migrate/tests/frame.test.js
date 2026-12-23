import {
  definedVariablesOf,
  framePaddingOf,
  legacyFrameStylesheet,
  missingVariablesOf,
  usedVariablesOf,
} from '../src/frame.js';

describe('legacy frame', () => {
  it('reads the space the old frame left around its pages, without the top the shell keeps', () => {
    expect(framePaddingOf('.content-page { margin-top: 70px; padding: 0 12px 65px 12px; }')).toEqual({
      right: '12px',
      bottom: '65px',
      left: '12px',
    });
    expect(framePaddingOf('body, .content-page{padding:0 24px}')).toEqual({ right: '24px', bottom: '0', left: '24px' });
    expect(framePaddingOf('.content-page { padding: 0 }')).toBeNull();
    expect(framePaddingOf('.content-page .inner { padding: 0 12px }')).toBeNull();
    expect(framePaddingOf('')).toBeNull();
    // A narrow screen, print or a layout variant is not the frame.
    expect(
      framePaddingOf(
        '.content-page { padding: 0 12px 65px 12px; } @media print { .content-page, body { padding: 0; } }',
      ),
    ).toEqual({ right: '12px', bottom: '65px', left: '12px' });
    expect(
      definedVariablesOf('@media (prefers-color-scheme: dark) { :root { --ct-a: #eee; } } :root { --ct-a: #111; }').get(
        '--ct-a',
      ),
    ).toBe('#111');
  });

  it('keeps the legacy properties carried code reads, with the ones their values read, and none the project has', () => {
    const legacy = definedVariablesOf(':root { --ct-a: var(--ct-b); --ct-b: #233058; --ct-c: red; --ct-taken: blue; }');
    const used = usedVariablesOf(
      `sx={{ background: "var(--ct-a)", color: "var( --ct-taken )", border: "var(--ll-x)" }}`,
    );

    expect([...used]).toEqual(['--ct-a', '--ct-taken', '--ll-x']);
    expect(
      Object.fromEntries(missingVariablesOf({ used, legacy, defined: new Map([['--ct-taken', 'blue']]) })),
    ).toEqual({
      '--ct-a': 'var(--ct-b)',
      '--ct-b': '#233058',
    });
  });

  it('the first definition of a property wins, as :root comes first', () => {
    expect(definedVariablesOf(':root { --ct-a: #111; } [data-bs-theme="dark"] { --ct-a: #eee; }').get('--ct-a')).toBe(
      '#111',
    );
  });

  it('writes only what it found', () => {
    const both = legacyFrameStylesheet({
      padding: { right: '12px', bottom: '65px', left: '12px' },
      variables: new Map([['--ct-a', '#233058']]),
    });
    expect(both).toContain(
      '.content-page .content {\n  padding-right: 12px;\n  padding-bottom: 65px;\n  padding-left: 12px;\n}',
    );
    expect(both).toContain(':root {\n  --ct-a: #233058;\n}');
    expect(legacyFrameStylesheet({ padding: null, variables: new Map([['--ct-a', '#233058']]) })).not.toContain(
      '.content-page',
    );
  });
});
