// Shared SVG geometry helpers used by the Fritzing extraction scripts.
// All coordinates are returned in the SVG user coordinate system after every
// nested transform on the element's ancestor chain has been applied.

import { parseDocument } from './xml-dom.mjs';

export const IDENTITY = [1, 0, 0, 1, 0, 0];

export function multiply(parent, local) {
  const [a, b, c, d, e, f] = parent;
  const [la, lb, lc, ld, le, lf] = local;
  return [
    a * la + c * lb,
    b * la + d * lb,
    a * lc + c * ld,
    b * lc + d * ld,
    a * le + c * lf + e,
    b * le + d * lf + f,
  ];
}

export function apply(m, x, y) {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

export function num(value, fallback = 0) {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
}

export function parseNumberList(value) {
  return (value || '')
    .split(/[\s,]+/)
    .map((s) => parseFloat(s))
    .filter((n) => Number.isFinite(n));
}

/** Parse an SVG transform list into a single affine matrix. */
export function parseTransform(value) {
  let m = IDENTITY;
  if (!value) return m;
  const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  let match;
  while ((match = re.exec(value))) {
    const name = match[1].toLowerCase();
    const args = parseNumberList(match[2]);
    let local = IDENTITY;
    switch (name) {
      case 'matrix':
        if (args.length >= 6) local = args.slice(0, 6);
        break;
      case 'translate':
        local = [1, 0, 0, 1, args[0] || 0, args[1] || 0];
        break;
      case 'scale': {
        const sx = args[0] ?? 1;
        const sy = args[1] ?? sx;
        local = [sx, 0, 0, sy, 0, 0];
        break;
      }
      case 'rotate': {
        const angle = ((args[0] || 0) * Math.PI) / 180;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const cx = args[1] || 0;
        const cy = args[2] || 0;
        local = [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy];
        break;
      }
      case 'skewx':
        local = [1, 0, Math.tan(((args[0] || 0) * Math.PI) / 180), 1, 0, 0];
        break;
      case 'skewy':
        local = [1, Math.tan(((args[0] || 0) * Math.PI) / 180), 0, 1, 0, 0];
        break;
      default:
        break;
    }
    m = multiply(m, local);
  }
  return m;
}

export function localAnchor(el) {
  const tag = el.tagName.toLowerCase();
  if (tag === 'circle') return { x: num(el.getAttribute('cx')), y: num(el.getAttribute('cy')) };
  if (tag === 'ellipse') return { x: num(el.getAttribute('cx')), y: num(el.getAttribute('cy')) };
  if (tag === 'rect') {
    return {
      x: num(el.getAttribute('x')) + num(el.getAttribute('width')) / 2,
      y: num(el.getAttribute('y')) + num(el.getAttribute('height')) / 2,
    };
  }
  if (tag === 'line') {
    return {
      x: (num(el.getAttribute('x1')) + num(el.getAttribute('x2'))) / 2,
      y: (num(el.getAttribute('y1')) + num(el.getAttribute('y2'))) / 2,
    };
  }
  if (tag === 'polyline' || tag === 'polygon') {
    const pts = parseNumberList(el.getAttribute('points'));
    if (pts.length >= 4) {
      let sx = 0;
      let sy = 0;
      let count = 0;
      for (let i = 0; i + 1 < pts.length; i += 2) {
        sx += pts[i];
        sy += pts[i + 1];
        count += 1;
      }
      return { x: sx / count, y: sy / count };
    }
  }
  return null;
}

export function viewBoxOf(root) {
  const raw = root.getAttribute('viewBox');
  if (raw) {
    const [x, y, w, h] = parseNumberList(raw);
    if ([x, y, w, h].every((n) => Number.isFinite(n))) return { x, y, w, h };
  }
  const w = num(root.getAttribute('width'));
  const h = num(root.getAttribute('height'));
  return { x: 0, y: 0, w, h };
}

/** Cumulative transform from the SVG root down to `el`. */
export function cumulativeTransform(el) {
  const chain = [];
  let node = el;
  while (node) {
    chain.push(node);
    node = node.parentElement;
  }
  let m = IDENTITY;
  for (const item of chain.reverse()) {
    const t = item.getAttribute?.('transform');
    if (t) m = multiply(m, parseTransform(t));
  }
  return m;
}

export function parseSvg(text) {
  const doc = parseDocument(text);
  return { doc, root: doc.documentElement };
}

export function parseXml(text) {
  return parseDocument(text);
}
