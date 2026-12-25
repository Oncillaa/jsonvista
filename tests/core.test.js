import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, JsonProblem, jsonText, LIMIT, numberIdentity, parseDocument, pointer, pointerMatches, search, shortValue, walk } from '../src/core.js';
import { SAMPLE_A, SAMPLE_B } from '../src/demo.js';

const parse = text => parseDocument(text).root;
const check = (text, code) => assert.throws(() => parse(text), { name: 'Error', code });

test('parses six JSON value types, root scalars, arrays and empty containers', () => {
  const d = parseDocument('{"s":"v","n":-5.01,"b":true,"zero":null,"list":[],"o":{}}');
  assert.equal(d.nodes, 7);
  assert.equal(d.keys, 6);
  assert.equal(d.maxDepth, 1);
  assert.deepEqual(d.root.children.map(node => node.type), ['string', 'number', 'boolean', 'null', 'array', 'object']);
  assert.equal(parse('false').value, false);
  assert.equal(parse('null').value, null);
  assert.deepEqual(parse('[]').children, []);
  assert.equal(parse('"root"').value, 'root');
});
test('handles RFC whitespace and permits an initial UTF-8 BOM', () => {
  const text = '\uFEFF \r\n\t{"Привет":["🧊",2]}\r\n';
  const d = parseDocument(text);
  assert.equal(d.bytes, new TextEncoder().encode(text).length);
  assert.equal(d.root.children[0].key, 'Привет');
  assert.equal(d.root.children[0].children[0].value, '🧊');
  check('\u00a0[]', 'value');
});
test('string JSON escapes decode correctly without evaluating data', () => {
  const source = String.raw`{"s":"quo\"te \\ slash\tline\n \u0416 \ud83e\uddca","x":"<img src=bad>"}`;
  const d = parse(source);
  assert.equal(d.children[0].value, 'quo"te \\ slash\tline\n Ж 🧊');
  assert.equal(d.children[1].value, '<img src=bad>');
  assert.equal(jsonText(d, 0), JSON.stringify(JSON.parse(source)));
});
test('invalid escapes, controls and unfinished strings report JSON errors', () => {
  check(String.raw`"\q"`, 'string');
  check(String.raw`"\u12"`, 'string');
  check('"literal\nnewline"', 'string');
  check('"open', 'string');
  check('"end\\', 'string');
});
test('malformed structure rejects JS forms, trailing commas and extra data', () => {
  for (const [source, code] of [
    ['', 'empty'], ['[1,]', 'trailing-comma'], ['{"a":1,}', 'trailing-comma'],
    ['{"a" 1}', 'colon'], ['{a:1}', 'key'], ['[1 2]', 'array-end'],
    ['{"a":1', 'object-end'], ['{}{}', 'trailing-input'], ['// comment', 'value'],
    ["'single quotes'", 'value'],
  ]) check(source, code);
});
test('numbers enforce JSON grammar without rejecting large exponents', () => {
  for (const bad of ['01', '-01', '1.', '1e-', '1e', '-']) check(bad, 'number');
  for (const bad of ['+1', 'NaN', 'Infinity', '.4']) check(bad, 'value');
  assert.equal(parse('1e10000').value, '1e10000');
});
test('duplicate keys rejected after decoding, but can repeat in different objects', () => {
  check(String.raw`{"a":1,"\u0061":2}`, 'duplicate');
  assert.ok(parse('{"a":1,"nested":{"a":2}}'));
});
test('line/column numbers are accurate for wrong tokens after CRLF and Unicode', () => {
  assert.throws(() => parse('{"α": 1,\r\n  nope: 2}'), err => err instanceof JsonProblem && err.code === 'key' && err.line === 2 && err.column === 3);
});
test('reports source ceilings: input size, nesting, tokens, and node count', () => {
  check('x'.repeat(LIMIT.bytes + 1), 'limit-bytes');
  check('ü'.repeat(LIMIT.bytes / 2 + 1), 'limit-bytes');
  check('['.repeat(LIMIT.depth + 1) + '0' + ']'.repeat(LIMIT.depth + 1), 'limit-depth');
  check('"' + 'x'.repeat(LIMIT.token) + '"', 'limit-token');
  check('[' + new Array(LIMIT.nodes).fill('0').join(',') + ']', 'limit-nodes');
});
test('formatting preserves significant digits, exponent, and negative zero across indent modes', () => {
  const root = parse('{"a":9007199254740993,"b":[-0,1e10000,1.0050e-8]}');
  assert.equal(jsonText(root, 0), '{"a":9007199254740993,"b":[-0,1e10000,1.0050e-8]}');
  assert.ok(jsonText(root, 2).includes('\n  "a": 9007199254740993'));
  assert.ok(jsonText(root, 4).includes('\n        1e10000'));
});
test('keys remain structural labels; special object names do not affect prototypes', () => {
  const d = parse('{"__proto__":59,"constructor":{"prototype":{"also":"value"}}}');
  assert.equal(d.children[0].key, '__proto__');
  assert.equal(d.children[0].value, '59');
  assert.equal({}.also, undefined);
  assert.equal(Object.getPrototypeOf(d), Object.prototype);
});
test('JSON Pointer escapes slash and tilde; supports root, empty keys and array indices', () => {
  const d = parse('{"a/b~c":{"":[null]}}');
  const item = d.children[0].children[0].children[0];
  assert.equal(pointer(d), '');
  assert.equal(pointer(item), '/a~1b~0c//0');
  assert.equal(pointer(item, 7), '/a~1b~…');
});
test('pointer searches share escaped prefixes and can find cross-segment matches', () => {
  const d = parse('{"a/b~c":{"wrap":{"leaf":6},"arr":[7]}}');
  const nodes = walk(d);
  assert.deepEqual(search(nodes, '/a~1b~0c/wrap').map(pointerOf), ['/a~1b~0c/wrap', '/a~1b~0c/wrap/leaf']);
  assert.deepEqual(search(nodes, '/wrap/leaf').map(pointerOf), ['/a~1b~0c/wrap/leaf']);
  assert.equal(pointerMatches(nodes.at(-1), 'arr/0', new WeakMap()).matched, true);
  function pointerOf(node) { return pointer(node); }
});
test('tree walks in input order and can skip collapsed descendants', () => {
  const d = parse('{"a":{"x":1},"b":[2,3]}');
  assert.deepEqual(walk(d).map(node => pointer(node)), ['', '/a', '/a/x', '/b', '/b/0', '/b/1']);
  assert.deepEqual(walk(d, node => node.key !== 'a').map(node => pointer(node)), ['', '/a', '/b', '/b/0', '/b/1']);
});
test('typed and case-insensitive key/value searches', () => {
  const d = parse('{"NAME":"Arctic","enabled":true,"limit":1000,"nil":null}');
  assert.equal(search(walk(d), 'name')[0].value, 'Arctic');
  assert.equal(search(walk(d), 'arc', 'string').length, 1);
  assert.equal(search(walk(d), '100', 'number').length, 1);
  assert.equal(search(walk(d), 'true', 'string').length, 0);
});
test('decimal identities include exact positive/negative exponents and all zero spellings', () => {
  for (const value of ['100', '1e2', '1.000e2', '1000e-1', '0.1e3']) assert.equal(numberIdentity(value), '1e2');
  for (const value of ['0', '-0', '0.0', '0e100000']) assert.equal(numberIdentity(value), '0');
  assert.equal(numberIdentity('-0.20e-90000'), '-2e-90001');
  assert.notEqual(numberIdentity('9007199254740993'), numberIdentity('9007199254740992'));
});
test('object order and numerical notation are ignored, including equivalent huge exponents', () => {
  assert.deepEqual(compare(parse('{"x":1e10000,"y":1.0,"z":-0}'), parse('{"z":0,"y":1,"x":10e9999}')).changes, []);
});
test('structural diff preserves exact number changes, type changes, array indices, and subtrees', () => {
  const a = parse('{"order":[1,null,9],"id":9007199254740992,"gone":{"nested":true},"x":[],"fill":false}');
  const b = parse('{"order":[1,"null"],"id":9007199254740993,"x":{},"fill":false,"new":{"nested":true}}');
  const report = compare(a, b);
  assert.deepEqual(report.counts, { added: 1, removed: 2, changed: 3 });
  assert.deepEqual(report.changes.map(change => [change.kind, pointer(change.after ?? change.before)]), [
    ['changed', '/order/1'], ['removed', '/order/2'], ['changed', '/id'], ['removed', '/gone'], ['changed', '/x'], ['added', '/new'],
  ]);
});
test('preview truncates only the displayed value and keeps array/object counts', () => {
  assert.equal(shortValue(parse('"'+ 'a'.repeat(100) +'"'), 10), '"aaaaaaaaa"…');
  assert.equal(shortValue(parse('{"a":1}')), '{1}');
  assert.equal(shortValue(parse('[]')), '[0]');
  assert.equal(shortValue(parse('-0')), '-0');
});
test('synthetic sample tree and comparison have stable, real metrics', () => {
  const a = parseDocument(SAMPLE_A), b = parseDocument(SAMPLE_B);
  assert.equal(a.nodes, 31);
  assert.equal(a.keys, 26);
  assert.equal(a.maxDepth, 4);
  const c = compare(a.root, b.root);
  assert.deepEqual(c.counts, { added: 2, removed: 1, changed: 6 });
  const quota = c.changes.find(change => pointer(change.after ?? change.before) === '/limits/dailyQuota');
  assert.equal(quota.before.value, '9007199254740993');
  assert.equal(quota.after.value, '9007199254740994');
});
