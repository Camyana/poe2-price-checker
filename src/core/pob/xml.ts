/**
 * A small XML reader for Path of Building's build files: elements,
 * attributes and text, nothing more (no namespaces or DTDs). PoB writes
 * plain, well-formed XML, so this is all a build needs.
 */

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /** The element's own text (between its children too), entities decoded. */
  text: string;
}

export class XmlError extends Error {
  override name = 'XmlError';
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const ATTR = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

/** Parses a document; returns its root element. */
export function parseXml(source: string): XmlNode {
  const root: XmlNode = { name: '#document', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  let i = 0;
  const n = source.length;
  while (i < n) {
    const lt = source.indexOf('<', i);
    const top = stack[stack.length - 1]!;
    if (lt < 0) {
      top.text += decodeEntities(source.slice(i));
      break;
    }
    if (lt > i) top.text += decodeEntities(source.slice(i, lt));
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      if (end < 0) throw new XmlError('Unclosed comment');
      i = end + 3;
    } else if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9);
      if (end < 0) throw new XmlError('Unclosed CDATA section');
      top.text += source.slice(lt + 9, end);
      i = end + 3;
    } else if (source.startsWith('<?', lt)) {
      const end = source.indexOf('?>', lt + 2);
      if (end < 0) throw new XmlError('Unclosed declaration');
      i = end + 2;
    } else if (source.startsWith('<!', lt)) {
      const end = source.indexOf('>', lt + 2);
      if (end < 0) throw new XmlError('Unclosed declaration');
      i = end + 1;
    } else if (source[lt + 1] === '/') {
      const end = source.indexOf('>', lt + 2);
      if (end < 0) throw new XmlError('Unclosed end tag');
      const name = source.slice(lt + 2, end).trim();
      if (stack.length < 2 || top.name !== name) throw new XmlError(`Unexpected </${name}>`);
      stack.pop();
      i = end + 1;
    } else {
      const end = tagEnd(source, lt + 1);
      if (end < 0) throw new XmlError('Unclosed tag');
      let inner = source.slice(lt + 1, end);
      const selfClosing = inner.endsWith('/');
      if (selfClosing) inner = inner.slice(0, -1);
      const nameEnd = inner.search(/[\s]/);
      const name = (nameEnd < 0 ? inner : inner.slice(0, nameEnd)).trim();
      if (!name) throw new XmlError('Tag without a name');
      const node: XmlNode = { name, attrs: {}, children: [], text: '' };
      if (nameEnd >= 0) {
        for (const m of inner.slice(nameEnd).matchAll(ATTR)) node.attrs[m[1]!] = decodeEntities(m[3] ?? m[4] ?? '');
      }
      top.children.push(node);
      if (!selfClosing) stack.push(node);
      i = end + 1;
    }
  }
  if (stack.length > 1) throw new XmlError(`<${stack[stack.length - 1]!.name}> is never closed`);
  const first = root.children[0];
  if (!first) throw new XmlError('No root element');
  return first;
}

/** The index of a tag's closing ">", skipping quoted attribute values. */
function tagEnd(source: string, from: number): number {
  let quote = '';
  for (let i = from; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return i;
  }
  return -1;
}

/** The first child element with this name. */
export function child(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node?.children.find((c) => c.name === name);
}

/** Every child element with this name. */
export function children(node: XmlNode | undefined, name: string): XmlNode[] {
  return node ? node.children.filter((c) => c.name === name) : [];
}
