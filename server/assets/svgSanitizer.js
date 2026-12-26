'use strict';
// Strict, dependency-free SVG validator + sanitizer for admin uploads (frames and gifts).
//
// Policy
//  * Anything that can run code or reach the network is REJECTED (the whole upload fails with a clear reason):
//    <script>, <foreignObject>, <iframe>/<object>/<embed>, on* event attributes, javascript:/data:text URLs,
//    external href / url(...) / @import, DOCTYPE/ENTITY (XXE, billion laughs), processing instructions, animate-to-href tricks.
//  * Harmless editor leftovers (Inkscape/Sodipodi/RDF metadata, unknown namespaces) are silently REMOVED and reported in `warnings`.
//  * The output is re-serialised from the parsed tree (never the raw upload), so what is stored is exactly what was validated.
// The result is additionally served as an image only (<img>, CSP "default-src 'none'; sandbox"), which is a second wall.
const crypto = require('crypto');

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const MAX_BYTES_DEFAULT = 2 * 1024 * 1024;       // 1 MB of SVG text
const MAX_ELEMENTS = 20000;
const MAX_DEPTH = 64;
const MAX_ATTR_LEN = 300000;

class SvgRejectedError extends Error {
  constructor(code, message) { super(message); this.name = 'SvgRejectedError'; this.code = code; this.status = 400; }
}
const reject = (code, message) => { throw new SvgRejectedError(code, message); };

// Elements we keep. Everything else is dropped (children too) unless listed in UNWRAP, or rejected when listed in FORBIDDEN.
const ALLOWED = new Set(['svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'textPath', 'image', 'linearGradient', 'radialGradient', 'stop', 'pattern', 'clipPath', 'mask', 'marker', 'style',
  'filter', 'feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite', 'feConvolveMatrix', 'feDiffuseLighting', 'feDisplacementMap',
  'feDistantLight', 'feDropShadow', 'feFlood', 'feFuncA', 'feFuncB', 'feFuncG', 'feFuncR', 'feGaussianBlur', 'feMerge', 'feMergeNode',
  'feMorphology', 'feOffset', 'fePointLight', 'feSpecularLighting', 'feSpotLight', 'feTile', 'feTurbulence',
  'animate', 'animateTransform', 'animateMotion', 'set', 'mpath']);
const FORBIDDEN = new Set(['script', 'foreignobject', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'handler', 'listener', 'audio', 'video',
  'canvas', 'html', 'body', 'head', 'link', 'meta', 'base', 'form', 'input', 'button', 'textarea', 'select', 'noscript', 'template', 'slot', 'portal',
  'feimage', 'cursor', 'font-face-uri', 'discard', 'tbreak', 'bgsound']);
const UNWRAP = new Set(['a', 'switch']);          // keep the children, drop the element itself (links are never needed in art)
const TEXT_ELEMENTS = new Set(['text', 'tspan', 'textPath', 'title', 'desc', 'style']);
const ANIM = new Set(['animate', 'animateTransform', 'animateMotion', 'set']);
const HREF_ATTRS = new Set(['href', 'xlink:href']);

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_.-]*(:[A-Za-z_][A-Za-z0-9_.-]*)?$/;
const URL_FUNC_RE = /url\(/gi;
const SAFE_URL_RE = /^url\(\s*(['"]?)#[A-Za-z_][\w.:-]*\1\s*\)/i;
const BAD_VALUE_RE = /(?:java|vb|live)script:|<\s*script|expression\(|-moz-binding|behavior\s*:|data:text|data:application|data:image\/svg/i;
const INVISIBLE_RE = /[\s\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202f\u2060\ufeff]/g;
const PNG_JPG_DATA_RE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;

function decodeEntities(s, where) {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/g, (m, g) => {
    if (g[0] === '#') {
      const cp = g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) || cp === 0) reject('malformed_xml', `Invalid character reference in ${where}`);
      return String.fromCodePoint(cp);
    }
    const map = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
    if (!(g in map)) reject('doctype_not_allowed', `Custom entity &${g}; is not allowed`);
    return map[g];
  });
}
function assertNoBareAmp(raw, where) {
  // after removing valid references no '&' may remain
  if (/&(?!(?:#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);)/.test(raw)) reject('malformed_xml', `Unescaped & in ${where}`);
}
const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\r?\n|\r|\t/g, (c) => (c === '\t' ? '&#9;' : '&#10;'));

// ---------------------------------------------------------------- tokenizer / tree builder
function parseXml(src) {
  let i = 0; const n = src.length;
  const stack = []; let root = null; let count = 0;
  const skipWs = () => { while (i < n && /\s/.test(src[i])) i++; };
  // optional XML declaration at the very start
  if (/^<\?xml(?=[\s?])/.test(src)) {
    const e = src.indexOf('?>'); if (e < 0) reject('malformed_xml', 'Unterminated XML declaration');
    if (/<|&/.test(src.slice(5, e))) reject('malformed_xml', 'Bad XML declaration');
    i = e + 2;
  }
  while (i < n) {
    if (src[i] !== '<') { // text
      let j = src.indexOf('<', i); if (j < 0) j = n;
      const raw = src.slice(i, j); i = j;
      if (!stack.length) { if (raw.trim()) reject('malformed_xml', 'Text outside the root element'); continue; }
      assertNoBareAmp(raw, 'text');
      const parent = stack[stack.length - 1];
      parent.children.push({ text: decodeEntities(raw, 'text') });
      continue;
    }
    if (src.startsWith('<!--', i)) { const e = src.indexOf('-->', i + 4); if (e < 0) reject('malformed_xml', 'Unterminated comment'); i = e + 3; continue; }
    if (src.startsWith('<![CDATA[', i)) {
      const e = src.indexOf(']]>', i + 9); if (e < 0) reject('malformed_xml', 'Unterminated CDATA'); if (!stack.length) reject('malformed_xml', 'CDATA outside the root element');
      stack[stack.length - 1].children.push({ text: src.slice(i + 9, e) }); i = e + 3; continue;
    }
    if (src.startsWith('<!', i)) reject('doctype_not_allowed', 'DOCTYPE / ENTITY declarations are not allowed');
    if (src.startsWith('<?', i)) reject('processing_instruction', 'Processing instructions are not allowed');
    if (src.startsWith('</', i)) {
      const e = src.indexOf('>', i); if (e < 0) reject('malformed_xml', 'Unterminated closing tag');
      const name = src.slice(i + 2, e).trim(); i = e + 1;
      const top = stack.pop(); if (!top || top.name !== name) reject('malformed_xml', `Mismatched closing tag </${name}>`);
      if (!stack.length) { // root closed: only whitespace/comments may follow
        const rest = src.slice(i).replace(/<!--[\s\S]*?-->/g, '');
        if (rest.trim()) reject('malformed_xml', 'Content after the root element'); i = n;
      }
      continue;
    }
    // start tag
    i++; const m = /^[A-Za-z_][A-Za-z0-9_.:-]*/.exec(src.slice(i, i + 200)); if (!m) reject('malformed_xml', 'Bad element name');
    const name = m[0]; if (!NAME_RE.test(name)) reject('malformed_xml', `Bad element name ${name}`); i += name.length;
    const attrs = []; const seen = new Set(); let selfClose = false;
    for (;;) {
      skipWs(); if (i >= n) reject('malformed_xml', 'Unterminated tag');
      if (src[i] === '>') { i++; break; }
      if (src[i] === '/' && src[i + 1] === '>') { selfClose = true; i += 2; break; }
      const am = /^[A-Za-z_][A-Za-z0-9_.:-]*/.exec(src.slice(i, i + 200)); if (!am) reject('malformed_xml', `Bad attribute in <${name}>`);
      const an = am[0]; if (!NAME_RE.test(an) && !/^xmlns(:[A-Za-z_][\w.-]*)?$/.test(an)) reject('malformed_xml', `Bad attribute name ${an}`); i += an.length;
      skipWs(); if (src[i] !== '=') reject('malformed_xml', `Attribute ${an} has no value`); i++; skipWs();
      const q = src[i]; if (q !== '"' && q !== "'") reject('malformed_xml', `Attribute ${an} must be quoted`); i++;
      const e = src.indexOf(q, i); if (e < 0) reject('malformed_xml', 'Unterminated attribute value');
      const raw = src.slice(i, e); i = e + 1;
      if (raw.length > MAX_ATTR_LEN) reject('too_complex', `Attribute ${an} is too long`);
      if (raw.includes('<')) reject('malformed_xml', 'A "<" inside an attribute value is not allowed');
      assertNoBareAmp(raw, `attribute ${an}`);
      if (seen.has(an)) reject('malformed_xml', `Duplicate attribute ${an}`); seen.add(an);
      attrs.push([an, decodeEntities(raw, `attribute ${an}`).replace(/[\t\r\n]/g, ' ')]);
    }
    if (++count > MAX_ELEMENTS) reject('too_complex', 'SVG has too many elements');
    const el = { name, attrs, children: [] };
    if (!stack.length) { if (root) reject('malformed_xml', 'More than one root element'); root = el; } else stack[stack.length - 1].children.push(el);
    if (!selfClose) { stack.push(el); if (stack.length > MAX_DEPTH) reject('too_complex', 'SVG is nested too deeply'); }
    else if (!stack.length && root === el) { const rest = src.slice(i).replace(/<!--[\s\S]*?-->/g, ''); if (rest.trim()) reject('malformed_xml', 'Content after the root element'); i = n; }
  }
  if (stack.length) reject('malformed_xml', 'Unclosed element <' + stack[stack.length - 1].name + '>');
  if (!root) reject('not_svg', 'No SVG element found');
  return { root, count };
}

// ---------------------------------------------------------------- checks
function checkCss(css, where) {
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  if (/\\/.test(noComments)) reject('forbidden_css', `Backslash escapes are not allowed in CSS (${where})`);
  if (/@import|@namespace|@charset|@font-face|@document|image-set\s*\(|\bsrc\s*\(|expression\s*\(|behavior\s*:|-moz-binding|javascript\s*:|vbscript\s*:/i.test(noComments)) reject('forbidden_css', `Forbidden CSS in ${where} (@import, external resources and scripts are blocked)`);
  checkUrls(noComments, where);
}
function checkUrls(v, where) {
  URL_FUNC_RE.lastIndex = 0; let m;
  while ((m = URL_FUNC_RE.exec(v))) { if (!SAFE_URL_RE.test(v.slice(m.index))) reject('forbidden_url', `External resource in ${where}: only url(#id) references are allowed`); }
}
function checkValue(name, v, where) {
  const compact = v.replace(INVISIBLE_RE, '').toLowerCase();
  if (BAD_VALUE_RE.test(compact)) reject('forbidden_script', `Script-like content in ${where}`);
  if (/(?:^|[^a-z])(?:https?|ftp|file|blob|wss?):\/\//i.test(v) && name !== 'xmlns' && !/^xmlns:/.test(name) && !/^(?:title|desc)$/.test(name)) reject('forbidden_url', `External URL in ${where}`);
  checkUrls(v, where);
}
function cleanId(v) { return /^[A-Za-z_][\w.:-]{0,127}$/.test(v); }

function buildNode(el, ctx, depth, warnings) {
  const lname = el.name.toLowerCase();
  if (FORBIDDEN.has(lname) || /^on/.test(lname)) reject(lname === 'script' ? 'forbidden_script' : 'forbidden_element', `<${el.name}> is not allowed in an SVG gift/frame (scripts and embedded content are blocked)`);
  if (el.name.includes(':')) { warnings.push(`removed foreign element <${el.name}>`); return null; }       // inkscape:, sodipodi:, rdf: ...
  if (UNWRAP.has(el.name)) {
    for (const [an, av] of el.attrs) { if (/^on/i.test(an.split(':').pop())) reject('forbidden_script', `Event handler attribute ${an} is not allowed`); if (BAD_VALUE_RE.test(av.replace(INVISIBLE_RE, '').toLowerCase())) reject('forbidden_script', `Script-like content in <${el.name} ${an}>`); }
    const kids = []; for (const c of el.children) { const k = c.text !== undefined ? c : buildNode(c, ctx, depth + 1, warnings); if (k) kids.push(...(Array.isArray(k) ? k : [k])); } warnings.push(`unwrapped <${el.name}>`); return kids; }
  if (!ALLOWED.has(el.name)) { // unknown (but not dangerous) elements: dropped with their subtree. Still scan the subtree for scripts.
    (function scan(n) { const l = n.name.toLowerCase(); if (FORBIDDEN.has(l)) reject(l === 'script' ? 'forbidden_script' : 'forbidden_element', `<${n.name}> is not allowed`); n.attrs.forEach(([a]) => { if (/^on/i.test(a.split(':').pop())) reject('forbidden_script', `Event handler attribute ${a} is not allowed`); }); n.children.forEach((c) => { if (c.name) scan(c); }); })(el);
    warnings.push(`removed unsupported element <${el.name}>`); return null;
  }
  const out = { name: el.name, attrs: [], children: [] };
  let attrName = null;
  for (const [an, av] of el.attrs) {
    const local = an.includes(':') ? an.split(':').pop() : an;
    if (/^on/i.test(local)) reject('forbidden_script', `Event handler attribute ${an} is not allowed`);
    if (an === 'xmlns') { if (av !== SVG_NS) reject('not_svg', 'Only the SVG namespace is allowed'); if (depth === 0) out.attrs.push(['xmlns', SVG_NS]); continue; }
    if (an.startsWith('xmlns:')) { if (an === 'xmlns:xlink' && av === XLINK_NS && depth === 0) out.attrs.push([an, av]); continue; }
    if (an.includes(':') && !HREF_ATTRS.has(an) && an !== 'xml:space' && an !== 'xml:lang') { warnings.push(`removed foreign attribute ${an}`); continue; }
    if (an === 'xml:space' || an === 'xml:lang') { out.attrs.push([an, av]); continue; }
    const where = `<${el.name} ${an}>`;
    if (HREF_ATTRS.has(an)) {
      const t = av.trim();
      if (t.startsWith('#')) { if (!cleanId(t.slice(1))) reject('forbidden_url', `Bad internal reference in ${where}`); }
      else if (el.name === 'image' && PNG_JPG_DATA_RE.test(t)) { /* embedded raster art is fine */ }
      else reject('forbidden_url', `External resource in ${where}: only #id references and embedded PNG/JPEG/GIF/WebP images are allowed`);
      out.attrs.push(['href' === an ? 'href' : an, t]); continue;
    }
    if (an === 'style') { checkCss(av, where); out.attrs.push([an, av]); continue; }
    if (ANIM.has(el.name) && an === 'attributeName') attrName = av.replace(/^.*:/, '').trim().toLowerCase();
    if (av.length > 2000 && el.name !== 'path' && el.name !== 'polyline' && el.name !== 'polygon' && an !== 'd' && an !== 'points' && el.name !== 'feColorMatrix' && an !== 'values' && an !== 'tableValues') { /* long values are only expected for path data */ }
    checkValue(an, av, where);
    out.attrs.push([an, av]);
  }
  if (ANIM.has(el.name)) {
    if (attrName && (attrName === 'href' || attrName === 'style' || /^on/.test(attrName))) reject('forbidden_script', `Animating "${attrName}" is not allowed`);
    ctx.animated = true;
  }
  if (el.name === 'style') {
    const type = (el.attrs.find(([a]) => a === 'type') || [])[1]; if (type && type.trim().toLowerCase() !== 'text/css') reject('forbidden_css', '<style> must be CSS');
    const css = el.children.filter((c) => c.text !== undefined).map((c) => c.text).join('');
    checkCss(css, '<style>'); if (/@keyframes|animation\s*:|animation-name/i.test(css)) ctx.animated = true;
    out.children.push({ text: css }); return out;
  }
  if (el.name === 'text' || el.name === 'tspan' || el.name === 'textPath' || el.name === 'title' || el.name === 'desc') {
    for (const c of el.children) { if (c.text !== undefined) out.children.push({ text: c.text }); else { const k = buildNode(c, ctx, depth + 1, warnings); if (k) out.children.push(...(Array.isArray(k) ? k : [k])); } }
    return out;
  }
  for (const c of el.children) {
    if (c.text !== undefined) { if (c.text.trim()) { /* stray text in a graphics container is meaningless: drop */ } continue; }
    const k = buildNode(c, ctx, depth + 1, warnings); if (k) out.children.push(...(Array.isArray(k) ? k : [k]));
  }
  return out;
}

function serialize(node) {
  if (node.text !== undefined) return escText(node.text);
  const a = node.attrs.map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('');
  if (!node.children.length) return `<${node.name}${a}/>`;
  return `<${node.name}${a}>${node.children.map(serialize).join('')}</${node.name}>`;
}

function num(v) { const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(?:px)?\s*$/i.exec(String(v || '')); return m ? Number(m[1]) : null; }

// Public: validates and sanitizes. Throws SvgRejectedError. Returns { svg, bytes, sha256, width, height, animated, warnings }.
function sanitizeSvg(input, { maxBytes = MAX_BYTES_DEFAULT } = {}) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input || ''), 'utf8');
  if (!buf.length) reject('empty_upload', 'The file is empty');
  if (buf.length > maxBytes) { const e = new SvgRejectedError('too_large', `SVG is too large (max ${Math.round(maxBytes / 1024)} KB)`); e.status = 413; throw e; }
  if (buf.includes(0)) reject('not_svg', 'This is not a text SVG file');
  let src; try { src = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (_) { reject('not_utf8', 'The SVG must be UTF-8 encoded'); }
  src = src.replace(/^\ufeff/, '');
  // Editors (Illustrator, Inkscape, Sketch) prepend a plain <!DOCTYPE svg PUBLIC "..." "...dtd">. It is harmless when it has NO internal subset ('[' ... ']'),
  // so only that exact shape is dropped; any DOCTYPE with an internal subset / ENTITY is still rejected by the parser below.
  src = src.replace(/^((?:\s*<\?xml[^>]*\?>)?(?:\s*<!--[\s\S]*?-->)*)\s*<!DOCTYPE\s+svg(?:\s+(?:PUBLIC\s+"[^"<>\[\]]*"\s+"[^"<>\[\]]*"|SYSTEM\s+"[^"<>\[\]]*"))?\s*>/i, '$1');
  if (!/<svg[\s>]/i.test(src)) reject('not_svg', 'This file is not an SVG image');
  const { root, count } = parseXml(src.replace(/^\s+/, ''));
  if (root.name !== 'svg') reject('not_svg', 'The root element must be <svg>');
  const ctx = { animated: false }; const warnings = [];
  const tree = buildNode(root, ctx, 0, warnings);
  if (!tree || Array.isArray(tree)) reject('not_svg', 'Invalid SVG');
  // The root must declare the SVG namespace (required to render as an image) and have a usable size.
  if (!tree.attrs.some(([k]) => k === 'xmlns')) tree.attrs.unshift(['xmlns', SVG_NS]);
  const get = (k) => (tree.attrs.find(([x]) => x === k) || [])[1];
  let vb = get('viewBox'); let width = null; let height = null;
  if (vb !== undefined) {
    const p = vb.trim().split(/[\s,]+/).map(Number);
    if (p.length !== 4 || p.some((x) => !Number.isFinite(x)) || p[2] <= 0 || p[3] <= 0) reject('bad_viewbox', 'The SVG viewBox is invalid');
    width = p[2]; height = p[3];
  } else {
    const w = num(get('width')), h = num(get('height'));
    if (!(w > 0) || !(h > 0)) reject('bad_viewbox', 'The SVG needs a viewBox (or numeric width and height)');
    tree.attrs.push(['viewBox', `0 0 ${w} ${h}`]); width = w; height = h;
  }
  // The viewer sizes the image with CSS; fixed pixel sizes in the file would fight with that.
  tree.attrs = tree.attrs.filter(([k]) => k !== 'width' && k !== 'height' && k !== 'x' && k !== 'y');
  const ar = width / height; if (ar > 20 || ar < 0.05) reject('bad_viewbox', 'The SVG proportions are not supported');
  const svg = serialize(tree);
  const out = Buffer.from(svg, 'utf8');
  if (out.length > maxBytes) reject('too_large', 'SVG is too large after cleaning');
  return { svg, bytes: out.length, sha256: crypto.createHash('sha256').update(out).digest('hex'), width, height, animated: ctx.animated, elements: count, warnings: warnings.slice(0, 20) };
}

// "Golden_Fire_Swirl.svg" -> "Golden Fire Swirl"
function displayNameFromFilename(filename) {
  let base = String(filename == null ? '' : filename).split(/[\\/]/).pop().replace(/\.svg$/i, '');
  base = base.replace(/[\u0000-\u001f\u007f<>"'`&]/g, '').replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
  base = base.split(' ').map((w) => (w && w[0] === w[0].toLowerCase() && w[0] !== w[0].toUpperCase() ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
  return base.slice(0, 60) || 'Untitled';
}
// The original name is kept only as display metadata (never used as a path).
function safeOriginalName(filename) {
  return String(filename == null ? '' : filename).split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f<>"'`]/g, '').trim().slice(0, 120) || 'upload.svg';
}
const hasSvgExtension = (filename) => /\.svg$/i.test(String(filename || '').trim());

module.exports = { sanitizeSvg, SvgRejectedError, displayNameFromFilename, safeOriginalName, hasSvgExtension, MAX_BYTES_DEFAULT, SVG_NS };
