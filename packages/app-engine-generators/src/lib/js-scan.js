// Ported from stoneos/tools/lib/js-scan.mjs: keep both in step until new-app.mjs runs on this collection.
/**
 * A small lexical scanner for JavaScript/JSX/JSON sources: it tells, for every
 * character, whether it sits in code, in a string, in a template literal or in
 * a comment. Regular expression literals are not recognized; string literals
 * never continue past a line break, so a stray quote (JSX text, a regex) only
 * affects the rest of its own line.
 */
export const CODE = 0;
export const SINGLE_QUOTE = 1;
export const DOUBLE_QUOTE = 2;
export const TEMPLATE = 3;
export const LINE_COMMENT = 4;
export const BLOCK_COMMENT = 5;

export function lexicalStates(source) {
  const states = new Uint8Array(source.length);
  const stack = [{ kind: CODE, depth: 0, closesTemplate: false }];
  let index = 0;

  while (index < source.length) {
    const frame = stack[stack.length - 1];
    const character = source[index];
    const nextCharacter = source[index + 1];

    if (frame.kind === LINE_COMMENT) {
      states[index] = LINE_COMMENT;
      if (character === '\n') {
        states[index] = CODE;
        stack.pop();
      }
      index += 1;
      continue;
    }

    if (frame.kind === BLOCK_COMMENT) {
      states[index] = BLOCK_COMMENT;
      if (character === '*' && nextCharacter === '/') {
        states[index + 1] = BLOCK_COMMENT;
        stack.pop();
        index += 2;
        continue;
      }
      index += 1;
      continue;
    }

    if (frame.kind === SINGLE_QUOTE || frame.kind === DOUBLE_QUOTE) {
      states[index] = frame.kind;
      if (character === '\\' && nextCharacter !== '\n') {
        if (index + 1 < source.length) {
          states[index + 1] = frame.kind;
        }
        index += 2;
        continue;
      }
      const closingQuote = frame.kind === SINGLE_QUOTE ? "'" : '"';
      if (character === '\n') {
        states[index] = CODE;
        stack.pop();
      }
      if (character === closingQuote) {
        stack.pop();
      }
      index += 1;
      continue;
    }

    if (frame.kind === TEMPLATE) {
      states[index] = TEMPLATE;
      if (character === '\\') {
        if (index + 1 < source.length) {
          states[index + 1] = TEMPLATE;
        }
        index += 2;
        continue;
      }
      if (character === '`') {
        stack.pop();
        index += 1;
        continue;
      }
      if (character === '$' && nextCharacter === '{') {
        states[index + 1] = TEMPLATE;
        stack.push({ kind: CODE, depth: 0, closesTemplate: true });
        index += 2;
        continue;
      }
      index += 1;
      continue;
    }

    states[index] = CODE;

    if (character === '/' && nextCharacter === '/') {
      states[index] = LINE_COMMENT;
      states[index + 1] = LINE_COMMENT;
      stack.push({ kind: LINE_COMMENT });
      index += 2;
      continue;
    }
    if (character === '/' && nextCharacter === '*') {
      states[index] = BLOCK_COMMENT;
      states[index + 1] = BLOCK_COMMENT;
      stack.push({ kind: BLOCK_COMMENT });
      index += 2;
      continue;
    }
    if (character === "'") {
      states[index] = SINGLE_QUOTE;
      stack.push({ kind: SINGLE_QUOTE });
      index += 1;
      continue;
    }
    if (character === '"') {
      states[index] = DOUBLE_QUOTE;
      stack.push({ kind: DOUBLE_QUOTE });
      index += 1;
      continue;
    }
    if (character === '`') {
      states[index] = TEMPLATE;
      stack.push({ kind: TEMPLATE });
      index += 1;
      continue;
    }
    if (character === '{') {
      frame.depth += 1;
    }
    if (character === '}' && frame.closesTemplate && frame.depth === 0) {
      states[index] = TEMPLATE;
      stack.pop();
      index += 1;
      continue;
    }
    if (character === '}') {
      frame.depth -= 1;
    }
    index += 1;
  }

  return states;
}

const CLOSING_BRACKETS = { '[': ']', '{': '}', '(': ')' };

/** Index of the bracket that closes the one at `openIndex`, counting only brackets in code. */
export function findMatchingBracket(source, states, openIndex) {
  const openCharacter = source[openIndex];
  const closeCharacter = CLOSING_BRACKETS[openCharacter];
  if (!closeCharacter) {
    throw new Error(`No bracket at index ${openIndex}`);
  }

  let depth = 0;
  for (let index = openIndex; index < source.length; index += 1) {
    if (states[index] !== CODE) {
      continue;
    }
    if (source[index] === openCharacter) {
      depth += 1;
    }
    if (source[index] === closeCharacter) {
      depth -= 1;
    }
    if (depth === 0) {
      return index;
    }
  }

  throw new Error(`Unbalanced "${openCharacter}" at index ${openIndex}`);
}

/** Splits `source.slice(start, end)` on commas at bracket depth 0 (code only). Returns [{ start, end, text }]. */
export function splitTopLevel(source, states, start, end) {
  const parts = [];
  let depth = 0;
  let partStart = start;

  for (let index = start; index < end; index += 1) {
    if (states[index] !== CODE) {
      continue;
    }
    const character = source[index];
    if (character === '[' || character === '{' || character === '(') {
      depth += 1;
    }
    if (character === ']' || character === '}' || character === ')') {
      depth -= 1;
    }
    if (character === ',' && depth === 0) {
      parts.push({ start: partStart, end: index, text: source.slice(partStart, index) });
      partStart = index + 1;
    }
  }

  parts.push({ start: partStart, end, text: source.slice(partStart, end) });
  return parts.filter((part) => part.text.trim() !== '');
}
