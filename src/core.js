export const LIMIT = Object.freeze({ bytes: 2 * 1024 * 1024, nodes: 30_000, depth: 96, token: 60_000, output: 12 * 1024 * 1024 });
const ws = c => c === ' ' || c === '\t' || c === '\r' || c === '\n';
const digit = c => c >= '0' && c <= '9';
const encoder = new TextEncoder();
const NAME = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;

export class JsonProblem extends Error {
  constructor(code, source, index, info = '') {
    const prefix = source.slice(0, index);
    const line = 1 + (prefix.match(/\r\n|\n|\r/g)?.length ?? 0);
    const column = prefix.length - Math.max(prefix.lastIndexOf('\n'), prefix.lastIndexOf('\r'));
    super(`${code} at ${line}:${column}`);
    Object.assign(this, { code, index, line, column, info });
  }
}

export function parseDocument(input) {
  if (typeof input !== 'string') throw new TypeError('Expected JSON text.');
  if (input.length > LIMIT.bytes) throw new JsonProblem('limit-bytes', '', 0);
  const bytes = encoder.encode(input).length;
  if (bytes > LIMIT.bytes) throw new JsonProblem('limit-bytes', '', 0);
  const source = input.replace(/^\uFEFF/, '');
  let at = 0, nodes = 0, maxDepth = 0, keys = 0;
  let order = 0;
  const fail = (code, info) => { throw new JsonProblem(code, source, at, info); };
  function whitespace() { while (ws(source[at])) at++; }

  function quoted() {
    const start = at++;
    while (at < source.length) {
      const c = source[at++];
      if (c === '"') {
        if (at - start > LIMIT.token) fail('limit-token');
        try { return JSON.parse(source.slice(start, at)); }
        catch { at = start; fail('string'); }
      }
      if (c === '\\') at++;
      else if (c.charCodeAt(0) < 32) { at--; fail('string'); }
      if (at - start > LIMIT.token) fail('limit-token');
    }
    at = source.length; fail('string');
  }

  function number() {
    const start = at;
    if (source[at] === '-') at++;
    if (source[at] === '0') {
      at++;
      if (digit(source[at])) fail('number');
    } else {
      if (!digit(source[at])) fail('number');
      while (digit(source[at])) at++;
    }
    if (source[at] === '.') {
      at++;
      if (!digit(source[at])) fail('number');
      while (digit(source[at])) at++;
    }
    if (source[at] === 'e' || source[at] === 'E') {
      at++;
      if (source[at] === '+' || source[at] === '-') at++;
      if (!digit(source[at])) fail('number');
      while (digit(source[at])) at++;
    }
    if (at - start > LIMIT.token) fail('limit-token');
    return source.slice(start, at);
  }

  function read(parent, key, depth) {
    whitespace();
    if (depth > LIMIT.depth) fail('limit-depth');
    if (++nodes > LIMIT.nodes) fail('limit-nodes');
    maxDepth = Math.max(maxDepth, depth);
    const node = { id: order++, key, parent, depth, type: '', value: null, children: null };
    const c = source[at], object = c === '{', array = c === '[';
    if (object || array) {
      at++;
      node.type = object ? 'object' : 'array';
      node.children = [];
      const names = object ? new Set() : null;
      const close = object ? '}' : ']';
      whitespace();
      if (source[at] === close) { at++; return node; }
      while (at < source.length) {
        let itemKey = node.children.length;
        if (object) {
          if (source[at] !== '"') fail('key');
          const start = at;
          itemKey = quoted();
          if (names.has(itemKey)) { at = start; fail('duplicate', itemKey); }
          names.add(itemKey);
          keys++;
          whitespace();
          if (source[at++] !== ':') { at--; fail('colon'); }
        }
        node.children.push(read(node, itemKey, depth + 1));
        whitespace();
        if (source[at] === close) { at++; return node; }
        if (source[at++] !== ',') { at--; fail(object ? 'object-end' : 'array-end'); }
        whitespace();
        if (source[at] === close) fail('trailing-comma');
      }
      fail(object ? 'object-end' : 'array-end');
    } else if (c === '"') {
      node.type = 'string';
      node.value = quoted();
    } else if (c === '-' || digit(c)) {
      node.type = 'number';
      node.value = number();
    } else if (source.startsWith('true', at) || source.startsWith('false', at)) {
      node.type = 'boolean';
      node.value = c === 't';
      at += node.value ? 4 : 5;
    } else if (source.startsWith('null', at)) {
      node.type = 'null';
      at += 4;
    } else {
      fail('value');
    }
    return node;
  }

  whitespace();
  if (at === source.length) fail('empty');
  const root = read(null, null, 0);
  whitespace();
  if (at < source.length) fail('trailing-input');
  return { root, nodes, maxDepth, keys, bytes };
}

const segment = key => '/' + String(key).replaceAll('~', '~0').replaceAll('/', '~1');
export function pointer(node, limit = Infinity) {
  const parts = [];
  for (let cursor = node; cursor?.parent; cursor = cursor.parent) parts.push(cursor.key);
  let result = '';
  for (const key of parts.reverse()) {
    const room = limit - result.length;
    const piece = segment(room === Infinity ? key : String(key).slice(0, room));
    if (room <= 0) return result.slice(0, limit - 1) + '…';
    if (piece.length > room) return result + piece.slice(0, room - 1) + '…';
    result += piece;
  }
  return result;
}

// Share path prefixes during search without retaining full repeated path strings.
export function pointerMatches(node, q, memo) {
  if (!node?.parent) return { matched: false, tail: '' };
  let result = memo.get(node);
  if (!result) {
    const previous = pointerMatches(node.parent, q, memo);
    if (previous.matched) result = previous;
    else {
      const current = previous.tail + segment(node.key).toLowerCase();
      result = { matched: current.includes(q), tail: q.length > 1 ? current.slice(1 - q.length) : '' };
    }
    memo.set(node, result);
  }
  return result;
}

export function jsonText(node, indent = 2) {
  const width = [0, 2, 4].includes(indent) ? indent : 2;
  const chunks = [];
  let length = 0;
  function put(text) {
    length += text.length;
    if (length > LIMIT.output) throw new Error('limit-output');
    chunks.push(text);
  }
  function line(depth) {
    if (width) put('\n' + ' '.repeat(depth * width));
  }
  function visit(current, depth) {
    if (current.children) {
      const object = current.type === 'object';
      put(object ? '{' : '[');
      current.children.forEach((child, index) => {
        if (index > 0) put(',');
        line(depth + 1);
        if (object) put(JSON.stringify(child.key) + (width ? ': ' : ':'));
        visit(child, depth + 1);
      });
      if (current.children.length) line(depth);
      put(object ? '}' : ']');
    } else if (current.type === 'string') {
      put(JSON.stringify(current.value));
    } else {
      put(String(current.value));
    }
  }
  visit(node, 0);
  return chunks.join('');
}

// Exact decimal comparison without converting JSON numbers to binary floating point.
export function numberIdentity(value) {
  const match = NAME.exec(value);
  if (!match) throw new TypeError('Expected a JSON number lexeme.');
  const [, sign, whole, fraction = '', exponent = '0'] = match;
  const raw = (whole + fraction).replace(/^0+/, '');
  if (!raw) return '0';
  const significant = raw.replace(/0+$/, '');
  const shifted = BigInt(exponent) + BigInt(raw.length - significant.length - fraction.length);
  return `${sign}${significant}e${shifted}`;
}

export function walk(root, includeChildren = () => true) {
  const all = [];
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    all.push(node);
    if (node.children && includeChildren(node)) {
      for (let i = node.children.length - 1; i >= 0; i--) pending.push(node.children[i]);
    }
  }
  return all;
}

export function shortValue(node, limit = 90) {
  if (!node) return '';
  if (node.children) return (node.type === 'array' ? '[' : '{') + node.children.length + (node.type === 'array' ? ']' : '}');
  if (node.type === 'string') {
    return node.value.length > limit ? JSON.stringify(node.value.slice(0, limit - 1)) + '…' : JSON.stringify(node.value);
  }
  const value = String(node.value);
  return value.length > limit ? value.slice(0, limit - 1) + '…' : value;
}

export function compare(left, right) {
  const changes = [];
  const counts = { added: 0, removed: 0, changed: 0 };
  function add(kind, before, after) {
    counts[kind]++;
    changes.push({ kind, before, after, id: changes.length });
  }
  function visit(a, b) {
    if (!a) { add('added', null, b); return; }
    if (!b) { add('removed', a, null); return; }
    if (a.type !== b.type) { add('changed', a, b); return; }
    if (a.type === 'object') {
      const rightByKey = new Map(b.children.map(node => [node.key, node]));
      const seen = new Set();
      for (const child of a.children) {
        seen.add(child.key);
        visit(child, rightByKey.get(child.key));
      }
      for (const child of b.children) {
        if (!seen.has(child.key)) visit(null, child);
      }
    } else if (a.type === 'array') {
      for (let i = 0; i < Math.max(a.children.length, b.children.length); i++) visit(a.children[i], b.children[i]);
    } else if (a.type === 'number' ? (a.value !== b.value && numberIdentity(a.value) !== numberIdentity(b.value)) : a.value !== b.value) {
      add('changed', a, b);
    }
  }
  visit(left, right);
  return { changes, counts };
}

export function search(nodes, query, type = 'all') {
  const q = query.trim().slice(0, 180).toLowerCase();
  const memo = new WeakMap();
  return nodes.filter(node => {
    if (type !== 'all' && node.type !== type) return false;
    if (!q) return true;
    if (q.startsWith('/')) return pointerMatches(node, q, memo).matched;
    return String(node.key ?? '').toLowerCase().includes(q)
      || (!node.children && String(node.value).toLowerCase().includes(q));
  });
}
