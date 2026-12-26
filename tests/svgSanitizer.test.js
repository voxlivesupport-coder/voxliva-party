'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sanitizeSvg, SvgRejectedError, displayNameFromFilename, safeOriginalName, hasSvgExtension } = require('../server/assets/svgSanitizer');

const OK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g"><stop offset="0" stop-color="#f90"/><stop offset="1" stop-color="#f00"/></linearGradient></defs><circle cx="50" cy="50" r="40" fill="url(#g)"/></svg>';
const wrap = (inner, attrs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"${attrs}>${inner}</svg>`;
const rej = (src, code) => assert.throws(() => sanitizeSvg(Buffer.from(src)), (e) => e instanceof SvgRejectedError && (!code || e.code === code), `should reject (${code || 'any'}): ${src.slice(0, 80)}`);

test('valid SVG is accepted, re-serialised and fingerprinted', () => {
  const r = sanitizeSvg(Buffer.from(OK));
  assert.match(r.svg, /^<svg /); assert.equal(r.width, 100); assert.equal(r.height, 100); assert.equal(r.animated, false); assert.match(r.sha256, /^[0-9a-f]{64}$/);
  assert.ok(r.svg.includes('url(#g)'));
});
test('xml declaration, comments, BOM and a missing xmlns are handled', () => {
  const r = sanitizeSvg(Buffer.from('\ufeff<?xml version="1.0" encoding="UTF-8"?>\n<!-- hi --><svg viewBox="0 0 10 10"><rect width="5" height="5"/></svg>'));
  assert.ok(r.svg.includes('xmlns="http://www.w3.org/2000/svg"'));
});
test('width/height without a viewBox become a viewBox; neither is rejected', () => {
  const r = sanitizeSvg(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="5" height="5"/></svg>'));
  assert.ok(r.svg.includes('viewBox="0 0 200 100"')); assert.ok(!/ width=/.test(r.svg.split('>')[0]));
  rej('<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5"/></svg>', 'bad_viewbox');
});
test('script elements and javascript are rejected', () => {
  rej(wrap('<script>alert(1)</script>'), 'forbidden_script');
  rej(wrap('<script xlink:href="x.js"/>'), 'forbidden_script');
  rej(wrap('<SCRIPT>alert(1)</SCRIPT>'), 'forbidden_script');
  rej(wrap('<g><g><script type="text/javascript"><![CDATA[alert(1)]]></script></g></g>'), 'forbidden_script');
  rej(wrap('<a href="javascript:alert(1)"><rect width="5" height="5"/></a>'), 'forbidden_script');
  rej(wrap('<a xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="  java&#10;script:alert(1)"><rect width="5" height="5"/></a>'), 'forbidden_script');
  rej(wrap('<a onclick="x()"><rect width="5" height="5"/></a>'), 'forbidden_script');
});
test('event handler attributes are rejected (any case, any element)', () => {
  rej(wrap('<rect width="5" height="5" onclick="alert(1)"/>'), 'forbidden_script');
  rej(wrap('<rect width="5" height="5" OnLoad="alert(1)"/>'), 'forbidden_script');
  rej(wrap('<rect width="5" height="5"/>', ' onload="alert(1)"'), 'forbidden_script');
  rej(wrap('<unknownthing onmouseover="x()"><rect/></unknownthing>'), 'forbidden_script');
});
test('foreignObject / iframe / object / embed are rejected', () => {
  for (const t of ['foreignObject', 'iframe', 'object', 'embed', 'video', 'audio', 'canvas', 'feImage']) rej(wrap(`<${t}/>`), 'forbidden_element');
  rej(wrap('<foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><script>1</script></body></foreignObject>'));
});
test('javascript:/data:text URLs are rejected, including obfuscated forms', () => {
  rej(wrap('<use href="javascript:alert(1)"/>'), 'forbidden_url');
  rej(wrap('<image href="data:text/html;base64,PHNjcmlwdD4="/>'), 'forbidden_url');
  rej(wrap('<image href="data:image/svg+xml;base64,PHN2Zz4="/>'), 'forbidden_url');
  rej(wrap('<rect fill="java&#115;cript:alert(1)" width="1" height="1"/>'), 'forbidden_script');
  rej(wrap('<rect fill="java&#9;script:alert(1)" width="1" height="1"/>'), 'forbidden_script');
  rej(wrap('<rect fill="  JaVaScRiPt:alert(1)" width="1" height="1"/>'), 'forbidden_script');
});
test('external resources are rejected (href, url(), css @import)', () => {
  rej(wrap('<image href="http://evil.example/x.png" width="5" height="5"/>'), 'forbidden_url');
  rej(wrap('<image href="//evil.example/x.png" width="5" height="5"/>'), 'forbidden_url');
  rej(wrap('<use href="other.svg#a"/>'), 'forbidden_url');
  rej(wrap('<rect width="5" height="5" fill="url(http://evil.example/a)"/>'), 'forbidden_url');
  rej(wrap('<rect width="5" height="5" style="fill:url(https://evil.example/a)"/>'), 'forbidden_url');
  rej(wrap('<style>@import url(http://evil.example/a.css);</style>'), 'forbidden_css');
  rej(wrap('<style>rect{background:url("//evil.example/x")}</style>'), 'forbidden_url');
  rej(wrap('<style>@im\\70ort "x";</style>'), 'forbidden_css');
  rej(wrap('<rect width="5" height="5" style="width:expression(alert(1))"/>'), 'forbidden_css');
  rej(wrap('<use xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="https://evil.example"/>'), 'forbidden_url');
});
test('local references and embedded raster images are allowed', () => {
  const r = sanitizeSvg(Buffer.from(wrap('<defs><circle id="c" r="3"/></defs><use href="#c"/><image href="data:image/png;base64,iVBORw0KGgo=" width="5" height="5"/><rect width="5" height="5" style="fill:url(#c)"/>')));
  assert.ok(r.svg.includes('href="#c"'));
});
test('DOCTYPE / ENTITY (XXE, billion laughs) and processing instructions are rejected', () => {
  rej('<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><text>&x;</text></svg>', 'doctype_not_allowed');
  assert.ok(sanitizeSvg(Buffer.from('<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>')));   // plain editor DOCTYPE (no internal subset) is dropped, not fetched
  rej(wrap('<text>&lol9;</text>'), 'doctype_not_allowed');
  rej('<?xml-stylesheet href="http://evil.example/a.css"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>', 'processing_instruction');
});
test('animation cannot rewrite href/style/handlers', () => {
  rej(wrap('<a><set attributeName="href" to="javascript:alert(1)"/></a>').replace('<a>', '<use href="#x">').replace('</a>', '</use>'), 'forbidden_script');
  rej(wrap('<rect width="1" height="1"><animate attributeName="xlink:href" values="a;b"/></rect>'), 'forbidden_script');
  rej(wrap('<rect width="1" height="1"><set attributeName="onclick" to="alert(1)"/></rect>'), 'forbidden_script');
  rej(wrap('<rect width="1" height="1"><animate attributeName="style" values="a;b"/></rect>'), 'forbidden_script');
  const ok = sanitizeSvg(Buffer.from(wrap('<circle r="5" cx="50" cy="50"><animate attributeName="r" values="5;20;5" dur="2s" repeatCount="indefinite"/></circle>')));
  assert.equal(ok.animated, true);
});
test('CSS keyframes are allowed and flagged as animated', () => {
  const r = sanitizeSvg(Buffer.from(wrap('<style>@keyframes s{from{opacity:0}to{opacity:1}} .a{animation:s 2s infinite}</style><circle class="a" r="5"/>')));
  assert.equal(r.animated, true);
});
test('editor metadata and unknown namespaces are stripped, not fatal', () => {
  const r = sanitizeSvg(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="x" viewBox="0 0 10 10" inkscape:version="1"><sodipodi:namedview id="n"/><metadata><rdf:RDF xmlns:rdf="x"/></metadata><rect inkscape:label="a" width="5" height="5"/></svg>'));
  assert.ok(!/inkscape|sodipodi|metadata/.test(r.svg)); assert.ok(r.warnings.length >= 2);
});
test('malformed xml is rejected', () => {
  rej('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g></svg>', 'malformed_xml');
  rej('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect a=1/></svg>', 'malformed_xml');
  rej('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/><svg/>', 'malformed_xml');
  rej('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect a="1" a="2"/></svg>', 'malformed_xml');
  rej('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect a="x<y"/></svg>', 'malformed_xml');
  rej('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><text>a & b</text></svg>', 'malformed_xml');
  rej('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>trailing', 'malformed_xml');
});
test('non-SVG content, wrong root, wrong namespace, NUL bytes, bad UTF-8, empty, oversized', () => {
  rej('hello world', 'not_svg'); rej('<html><body>x</body></html>', 'not_svg');
  rej('<svg xmlns="http://www.w3.org/1999/xhtml" viewBox="0 0 1 1"/>', 'not_svg');
  assert.throws(() => sanitizeSvg(Buffer.from('<svg viewBox="0 0 1 1"/>\u0000')), SvgRejectedError);
  assert.throws(() => sanitizeSvg(Buffer.from([0x3c, 0x73, 0x76, 0x67, 0x20, 0xff, 0xfe, 0x3e])), (e) => e.code === 'not_utf8');
  assert.throws(() => sanitizeSvg(Buffer.alloc(0)), (e) => e.code === 'empty_upload');
  assert.throws(() => sanitizeSvg(Buffer.from(OK), { maxBytes: 50 }), (e) => e.code === 'too_large' && e.status === 413);
});
test('depth and element bombs are rejected', () => {
  rej(wrap('<g>'.repeat(80) + '</g>'.repeat(80)), 'too_complex');
  rej(wrap('<g/>'.repeat(21000)), 'too_complex');
});
test('output never contains a script-ish string even from tricky text nodes', () => {
  const r = sanitizeSvg(Buffer.from(wrap('<text x="1" y="1">&lt;script&gt;alert(1)&lt;/script&gt;</text>')));
  assert.ok(!/<script/i.test(r.svg)); assert.ok(r.svg.includes('&lt;script&gt;'));
});
test('output is stable: sanitising the output again changes nothing', () => {
  const a = sanitizeSvg(Buffer.from(OK)); const b = sanitizeSvg(Buffer.from(a.svg)); assert.equal(a.svg, b.svg); assert.equal(a.sha256, b.sha256);
});
test('file name helpers', () => {
  assert.equal(displayNameFromFilename('Golden_Fire_Swirl.svg'), 'Golden Fire Swirl');
  assert.equal(displayNameFromFilename('Golden_Crown.svg'), 'Golden Crown');
  assert.equal(displayNameFromFilename('Love_Balloon.SVG'), 'Love Balloon');
  assert.equal(displayNameFromFilename('rose.svg'), 'Rose');
  assert.equal(displayNameFromFilename('C:\\x\\..\\Diamond-Car.svg'), 'Diamond Car');
  assert.equal(displayNameFromFilename('<b>x</b>.svg'), 'B');
  assert.equal(displayNameFromFilename('.svg'), 'Untitled');
  assert.equal(displayNameFromFilename('a'.repeat(200) + '.svg').length, 60);
  assert.equal(safeOriginalName('../../etc/passwd.svg'), 'passwd.svg');
  assert.equal(hasSvgExtension('x.SVG'), true); assert.equal(hasSvgExtension('x.svg.png'), false); assert.equal(hasSvgExtension('x'), false);
});
