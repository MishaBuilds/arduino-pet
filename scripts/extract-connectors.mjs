// Extracts real Fritzing connector geometry from local SVG + FZP resources.
//
// Output shape:
//   {
//     "<file>.svg": {
//       viewBox: { x, y, w, h },
//       connectors: [{
//         number, kind, id, cx, cy, name,
//         pin:      { id, cx, cy } | null,
//         terminal: { id, cx, cy } | null
//       }]
//     }
//   }
//
// `cx`/`cy` are the electrical connection point: the terminal marker when the
// part provides one, otherwise the pin marker. Coordinates are in the SVG
// user coordinate system with every nested transform applied.

import fs from 'fs';
import path from 'path';
import {
  IDENTITY,
  apply,
  localAnchor,
  multiply,
  parseSvg,
  parseTransform,
  parseXml,
  viewBoxOf,
} from './svg-utils.mjs';

const dir = path.resolve('public/fritzing');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.svg'));

/** Walk the SVG tree, carrying the accumulated transform down to each element. */
function collectRawConnectors(root) {
  const found = [];
  function visit(el, parentMatrix) {
    const ownTransform = parseTransform(el.getAttribute('transform'));
    const matrix = multiply(parentMatrix, ownTransform);
    const id = el.getAttribute('id');
    if (id) {
      const m = /^connector(\d+)(pin|terminal)$/.exec(id);
      if (m) {
        const anchor = localAnchor(el);
        if (anchor) {
          const p = apply(matrix, anchor.x, anchor.y);
          found.push({ id, number: Number(m[1]), kind: m[2], cx: p.x, cy: p.y });
        }
      }
    }
    for (const child of Array.from(el.children)) visit(child, matrix);
  }
  visit(root, IDENTITY);
  return found;
}

function parseFzp(fzpPath) {
  if (!fs.existsSync(fzpPath)) return { bySvgId: new Map(), byNumber: new Map() };
  const doc = parseXml(fs.readFileSync(fzpPath, 'utf8'));
  if (doc.querySelector('parsererror')) return { bySvgId: new Map(), byNumber: new Map() };

  const bySvgId = new Map();
  const byNumber = new Map();
  for (const connector of Array.from(doc.querySelectorAll('connector'))) {
    const id = connector.getAttribute('id') || '';
    const name = connector.getAttribute('name');
    const number = Number((/^connector(\d+)$/.exec(id) || [])[1] ?? NaN);
    if (!name) continue;
    if (Number.isFinite(number)) byNumber.set(number, name);

    // Prefer the breadboard view's graphic ids.
    for (const p of Array.from(connector.querySelectorAll('p'))) {
      const layer = p.getAttribute('layer') || '';
      if (layer && !/breadboard/i.test(layer)) continue;
      for (const attr of ['svgId', 'terminalId']) {
        const svgId = p.getAttribute(attr);
        if (svgId) bySvgId.set(svgId, name);
      }
    }
    // Fall back to conventional ids when the view is incomplete.
    if (Number.isFinite(number)) {
      for (const suffix of ['pin', 'terminal']) {
        bySvgId.set(`connector${number}${suffix}`, name);
      }
    }
  }
  return { bySvgId, byNumber };
}

function fzpCandidates(file) {
  const base = file.replace(/\.svg$/, '');
  const names = [base];
  if (/_bb$/.test(base)) names.push(base.replace(/_bb$/, ''));
  if (/_breadboard$/.test(base)) names.push(base.replace(/_breadboard$/, ''));
  return [...new Set(names)].map((n) => path.join(dir, `${n}.fzp`));
}

const out = {};
for (const file of files) {
  const svgPath = path.join(dir, file);
  const { doc, root } = parseSvg(fs.readFileSync(svgPath, 'utf8'));
  if (doc.querySelector('parsererror')) {
    console.warn(`skip ${file}: SVG parse error`);
    continue;
  }
  const viewBox = viewBoxOf(root);
  const raw = collectRawConnectors(root);

  const bySvgId = new Map();
  const byNumber = new Map();
  for (const fzp of fzpCandidates(file)) {
    const parsed = parseFzp(fzp);
    for (const [k, v] of parsed.bySvgId) bySvgId.set(k, v);
    for (const [k, v] of parsed.byNumber) byNumber.set(k, v);
  }

  // Group pin/terminal markers into one logical connector per number.
  // The terminal marker is the electrical connection point; the pin marker is
  // kept for reference and as a fallback when no terminal exists.
  const logical = new Map();
  for (const c of raw) {
    let entry = logical.get(c.number);
    if (!entry) {
      entry = { number: c.number, pin: null, terminal: null };
      logical.set(c.number, entry);
    }
    entry[c.kind] = { id: c.id, cx: c.cx, cy: c.cy };
  }

  const connectors = [...logical.values()]
    .sort((a, b) => a.number - b.number)
    .map((entry) => {
      const chosen = entry.terminal ?? entry.pin;
      return {
        number: entry.number,
        kind: chosen.kind,
        id: chosen.id,
        cx: chosen.cx,
        cy: chosen.cy,
        name: bySvgId.get(chosen.id) ?? byNumber.get(entry.number) ?? null,
        pin: entry.pin,
        terminal: entry.terminal,
      };
    });

  out[file] = { viewBox, connectors };
}

fs.mkdirSync('src/data', { recursive: true });
fs.writeFileSync('src/data/connector-geometry.json', JSON.stringify(out, null, 2));

console.log('Extracted connector geometry:');
for (const [file, data] of Object.entries(out)) {
  const named = data.connectors.filter((c) => c.name).length;
  const terminals = data.connectors.filter((c) => c.terminal).length;
  console.log(
    `  ${file}: ${data.connectors.length} logical connectors, ${named} named, ${terminals} with terminal markers, viewBox ${data.viewBox.w}x${data.viewBox.h}`
  );
}
