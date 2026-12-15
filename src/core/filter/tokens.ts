/**
 * Splits the arguments of one filter line into tokens, honouring quotes and
 * cutting off a trailing "# comment".
 *
 *   'BaseType == "Divine Orb" "Chaos Orb" # money' ->
 *   { tokens: ['==', 'Divine Orb', 'Chaos Orb'], quoted: [false, true, true], comment: ' money' }
 */
export interface Tokenized {
  tokens: string[];
  quoted: boolean[];
  comment?: string;
}

export function tokenize(text: string): Tokenized {
  const tokens: string[] = [];
  const quoted: boolean[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === ' ' || ch === '\t') {
      i++;
    } else if (ch === '#') {
      return { tokens, quoted, comment: text.slice(i + 1) };
    } else if (ch === '"') {
      const end = text.indexOf('"', i + 1);
      const stop = end === -1 ? text.length : end;
      tokens.push(text.slice(i + 1, stop));
      quoted.push(true);
      i = stop + 1;
    } else {
      let j = i;
      while (j < text.length && !/[\s#"]/.test(text[j]!)) j++;
      tokens.push(text.slice(i, j));
      quoted.push(false);
      i = j;
    }
  }
  return { tokens, quoted };
}

/** Quotes a value when it needs quotes (spaces) or when asked to. */
export function quote(value: string, force = false): string {
  return force || /[\s#]/.test(value) || value === '' ? `"${value}"` : value;
}
