// Minimal XML DOM used by the Fritzing extraction scripts.
//
// jsdom 30 requires Node.js 22 (global `Iterator`), while this project runs on
// Node 20.20. The extraction scripts only need elements, attributes, children
// and a couple of selectors, so a tiny purpose-built parser is both sufficient
// and dependency-free.
//
// Supported selectors: `tag`, `#id`, `.class`, compounds (`g#sockets`),
// descendant (`g circle`) and child (`#sockets > g`) combinators.

class XmlElement {
  constructor(tagName, attributes, parentElement) {
    this.tagName = tagName;
    this.localName = tagName.includes(':') ? tagName.split(':').pop() : tagName;
    this.attributes = attributes;
    this.parentElement = parentElement;
    this.children = [];
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  get id() {
    return this.getAttribute('id') ?? '';
  }

  querySelectorAll(selector) {
    const steps = parseSelector(selector);
    let candidates = [this];
    for (let i = 0; i < steps.length; i += 1) {
      const step = steps[i];
      const next = [];
      for (const base of candidates) {
        for (const el of descendants(base)) {
          if (!matches(el, step.simple)) continue;
          if (step.child && el.parentElement !== base) continue;
          next.push(el);
        }
      }
      candidates = next;
    }
    return candidates;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

class XmlDocument {
  constructor(documentElement) {
    this.documentElement = documentElement;
  }

  querySelectorAll(selector) {
    return this.documentElement.querySelectorAll(selector);
  }

  querySelector(selector) {
    return this.documentElement.querySelector(selector);
  }
}

function* descendants(element) {
  for (const child of element.children) {
    yield child;
    yield* descendants(child);
  }
}

function parseSelector(selector) {
  const trimmed = selector.trim();
  if (!trimmed) throw new Error('empty selector');
  const parts = trimmed.split(/\s*>\s*/);
  return parts.map((part, index) => ({
    child: index > 0,
    simple: parseSimple(part.trim()),
  }));
}

function parseSimple(part) {
  const simple = { tag: null, id: null, classes: [] };
  const re = /([A-Za-z_][\w:-]*)|#([\w:-]+)|\.([\w-]+)/g;
  let match;
  let consumed = '';
  while ((match = re.exec(part))) {
    consumed += match[0];
    if (match[1]) simple.tag = match[1];
    else if (match[2]) simple.id = match[2];
    else if (match[3]) simple.classes.push(match[3]);
  }
  if (consumed !== part) throw new Error(`unsupported selector: ${part}`);
  return simple;
}

function matches(element, simple) {
  if (simple.tag && element.tagName !== simple.tag && element.localName !== simple.tag) return false;
  if (simple.id && element.getAttribute('id') !== simple.id) return false;
  if (simple.classes.length) {
    const classes = (element.getAttribute('class') || '').split(/\s+/);
    if (!simple.classes.every((c) => classes.includes(c))) return false;
  }
  return true;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeEntities(value) {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X'
        ? Number.parseInt(body.slice(2), 16)
        : Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body] ?? whole;
  });
}

function isSpace(ch) {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

/** Index of the closing `>` of a tag, ignoring `>` inside quoted values. */
function tagEnd(text, start) {
  let quote = null;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

export function parseDocument(text) {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const root = new XmlElement('#document', new Map(), null);
  const stack = [root];
  let i = 0;

  while (i < source.length) {
    const lt = source.indexOf('<', i);
    if (lt === -1) break;

    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      if (end === -1) throw new Error('unterminated XML comment');
      i = end + 3;
      continue;
    }
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9);
      if (end === -1) throw new Error('unterminated CDATA section');
      i = end + 3;
      continue;
    }
    if (source.startsWith('<?', lt)) {
      const end = source.indexOf('?>', lt + 2);
      if (end === -1) throw new Error('unterminated processing instruction');
      i = end + 2;
      continue;
    }
    if (source.startsWith('<!', lt)) {
      let depth = 0;
      let j = lt + 2;
      for (; j < source.length; j += 1) {
        if (source[j] === '[') depth += 1;
        else if (source[j] === ']') depth -= 1;
        else if (source[j] === '>' && depth <= 0) break;
      }
      if (j >= source.length) throw new Error('unterminated declaration');
      i = j + 1;
      continue;
    }

    if (source[lt + 1] === '/') {
      const end = source.indexOf('>', lt + 2);
      if (end === -1) throw new Error('unterminated closing tag');
      const name = source.slice(lt + 2, end).trim();
      const open = stack.pop();
      if (!open || open.tagName !== name) {
        throw new Error(`mismatched closing tag: </${name}>`);
      }
      i = end + 1;
      continue;
    }

    const end = tagEnd(source, lt + 1);
    if (end === -1) throw new Error('unterminated start tag');
    let j = lt + 1;
    while (j < end && !isSpace(source[j])) j += 1;
    const tagName = source.slice(lt + 1, j);
    if (!tagName) throw new Error('empty tag name');

    const attributes = new Map();
    let selfClosing = false;
    while (j < end) {
      while (j < end && isSpace(source[j])) j += 1;
      if (j >= end) break;
      if (source[j] === '/') {
        selfClosing = true;
        j += 1;
        continue;
      }
      const nameStart = j;
      while (j < end && !isSpace(source[j]) && source[j] !== '=' && source[j] !== '/') j += 1;
      const attributeName = source.slice(nameStart, j);
      while (j < end && isSpace(source[j])) j += 1;
      let value = '';
      if (source[j] === '=') {
        j += 1;
        while (j < end && isSpace(source[j])) j += 1;
        const quote = source[j];
        if (quote === '"' || quote === "'") {
          const valueStart = j + 1;
          const valueEnd = source.indexOf(quote, valueStart);
          if (valueEnd === -1 || valueEnd > end) throw new Error(`unterminated attribute ${attributeName}`);
          value = source.slice(valueStart, valueEnd);
          j = valueEnd + 1;
        } else {
          const valueStart = j;
          while (j < end && !isSpace(source[j])) j += 1;
          value = source.slice(valueStart, j);
        }
      }
      if (attributeName) attributes.set(attributeName, decodeEntities(value));
    }

    const parent = stack[stack.length - 1];
    const element = new XmlElement(tagName, attributes, parent);
    parent.children.push(element);
    if (!selfClosing) stack.push(element);
    i = end + 1;
  }

  if (stack.length !== 1) {
    throw new Error(`unclosed XML element: <${stack[stack.length - 1].tagName}>`);
  }

  const documentElement = root.children.find((el) => el.tagName !== '#text') ?? null;
  if (!documentElement) throw new Error('XML document has no root element');
  return new XmlDocument(documentElement);
}

export { XmlElement, XmlDocument };
