import { compare, JsonProblem, jsonText, LIMIT, parseDocument, pointer, pointerMatches, search, shortValue, walk } from './core.js';
import { SAMPLE_A, SAMPLE_B } from './demo.js';
import { errorMessage, tr } from './i18n.js';

const $ = id => document.getElementById(id);
const set = (id, value) => { $(id).textContent = value; };
const make = (tag, cls, value) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (value !== undefined) node.textContent = value;
  return node;
};
const button = (label, cls, callback) => {
  const b = make('button', cls, label);
  b.type = 'button';
  b.addEventListener('click', callback);
  return b;
};
const types = [['all', 'All types'], ['object', 'Objects'], ['array', 'Arrays'], ['string', 'Strings'], ['number', 'Numbers'], ['boolean', 'Booleans'], ['null', 'Nulls']];
const changes = [['all', 'All changes'], ['added', 'added'], ['removed', 'removed'], ['changed', 'changed']];
const truncate = (text, n) => text.length > n ? text.slice(0, n - 1) + '…' : text;
const state = {
  lang: navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en',
  mode: 'explore', result: null, opened: new Set(), selected: null, change: null,
  filter: 'all', query: '', page: 0,
  sources: {
    a: { name: '', doc: null, raw: '', dirty: false, error: null, ioError: null, token: 0 },
    b: { name: '', doc: null, raw: '', dirty: false, error: null, ioError: null, token: 0 },
  },
};
const pageSize = 80;
const t = key => tr(key, state.lang);
const count = n => new Intl.NumberFormat(state.lang === 'ru' ? 'ru' : 'en').format(n);
const byteText = n => n < 1024 ? `${count(n)} ${state.lang === 'ru' ? 'Б' : 'B'}` : `${count(Math.round(n / 102.4) / 10)} ${state.lang === 'ru' ? 'КиБ' : 'KiB'}`;
const titleNames = {
  explore: ['JSON tree', 'Navigate the source structure', 'Selected value', 'Search keys or values…', 'Search tree', 'Filter by type'],
  compare: ['Comparison', 'Structural changes from A to B', 'Selected change', 'Search changes…', 'Search changes', 'Filter by change'],
};
let timer, toastTimeout;
function notify(message) {
  set('announce', message);
  set('toast', message);
  $('toast').hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { $('toast').hidden = true; }, 2500);
}
function detailsOpen(id) { return $('source-' + id).open; }
function formatOutputError() { return t('This formatted value exceeds the output limit. Try a smaller node or minified output.'); }
function localize() {
  document.documentElement.lang = state.lang;
  document.title = state.lang === 'ru' ? 'JsonVista · Локальная работа с JSON' : 'JsonVista · Local JSON workspace';
  document.querySelectorAll('[data-text]').forEach(node => { node.textContent = t(node.dataset.text); });
  document.querySelectorAll('[data-label]').forEach(node => { node.setAttribute('aria-label', t(node.dataset.label)); });
  set('language', state.lang === 'ru' ? 'EN' : 'RU');
  $('language').setAttribute('aria-label', state.lang === 'ru' ? 'Switch to English' : 'Переключить на русский');
  $('language').title = state.lang === 'ru' ? 'English' : 'Русский';
  paintSources();
  paintMode();
  paintSummary();
  paintList();
  paintInspection();
}
function updateRaw(id, raw, name) {
  const item = state.sources[id];
  item.raw = raw;
  item.name = name;
  item.dirty = true;
  item.error = null;
  item.ioError = null;
  $('json-' + id).value = raw;
}
function validate(id) {
  const item = state.sources[id];
  item.ioError = null;
  try {
    item.doc = parseDocument(item.raw);
    item.doc.all = walk(item.doc.root);
    item.error = null;
  } catch (error) {
    item.doc = null;
    item.error = error;
  }
  item.dirty = false;
  if (id === 'a') {
    if (item.doc) {
      state.opened = new Set([item.doc.root.id]);
      for (const child of item.doc.root.children ?? []) {
        if (child.type === 'object' && ['theme', 'limits'].includes(child.key)) state.opened.add(child.id);
      }
      state.selected = item.doc.root.children?.find(node => node.key === 'limits')?.children?.find(node => node.key === 'dailyQuota')
        ?? item.doc.root;
    } else {
      state.opened = new Set();
      state.selected = null;
    }
  }
  return !item.error;
}
function refreshComparison() {
  const { a, b } = state.sources;
  state.result = a.doc && b.doc ? compare(a.doc.root, b.doc.root) : null;
  state.change = state.result?.changes[0] ?? null;
}
function recheck(id, show = true) {
  clearTimeout(timer);
  const valid = validate(id);
  refreshComparison();
  state.page = 0;
  paintSources();
  paintMode(false);
  paintSummary();
  paintList();
  paintInspection();
  if (valid && show) notify(t('JSON is valid.'));
  return valid;
}
function openSample(show = true) {
  state.sources.a.token++;
  state.sources.b.token++;
  updateRaw('a', SAMPLE_A, 'horizon-a.json');
  updateRaw('b', SAMPLE_B, 'horizon-b.json');
  validate('a');
  validate('b');
  refreshComparison();
  resetSearch();
  localize();
  if (show) notify(t('Demo loaded.'));
}
function paintSources() {
  for (const [id, source] of Object.entries(state.sources)) {
    const name = $('name-' + id);
    name.textContent = truncate(source.name, 140);
    name.title = truncate(source.name, 450);
    const status = $('state-' + id);
    status.classList.toggle('bad', Boolean(source.error));
    status.classList.toggle('pending', source.dirty);
    status.textContent = t(source.dirty ? 'EDITED' : source.error ? 'INVALID' : 'VALID');
    const error = $('error-' + id);
    $('json-' + id).setAttribute('aria-invalid', String(Boolean(source.error)));
    const problem = source.error || source.ioError;
    error.hidden = !problem;
    if (problem) {
      error.textContent = errorMessage(problem, state.lang);
      if ((state.mode === 'compare' || id === 'a') && !detailsOpen(id)) $('source-' + id).open = true;
    } else error.textContent = '';
  }
}
function resetSearch() {
  clearTimeout(timer);
  state.filter = 'all';
  state.query = '';
  state.page = 0;
  $('search').value = '';
}
function switchMode(mode) {
  if (mode === state.mode) return;
  state.mode = mode;
  resetSearch();
  paintMode();
  paintSummary();
  paintList();
  paintInspection();
}
function paintMode(refreshOptions = true) {
  const showCompare = state.mode === 'compare';
  $('mode-explore').setAttribute('aria-pressed', String(!showCompare));
  $('mode-compare').setAttribute('aria-pressed', String(showCompare));
  $('source-b').hidden = !showCompare;
  $('save-b').hidden = !showCompare;
  $('compare-tools').hidden = !showCompare;
  $('studio').dataset.mode = state.mode;
  $('tree-tools').hidden = showCompare;
  set('nav-title', t(titleNames[state.mode][0]));
  const dirty = state.sources.a.dirty || (showCompare && state.sources.b.dirty);
  set('nav-caption', t(dirty
    ? showCompare ? 'Edits are not applied. Compare to refresh.' : 'Edits are not applied. Validate to refresh.'
    : titleNames[state.mode][1]));
  set('inspect-caption', t(titleNames[state.mode][2]));
  $('search').placeholder = t(titleNames[state.mode][3]);
  $('search').setAttribute('aria-label', t(titleNames[state.mode][4]));
  set('filter-label', t(titleNames[state.mode][5]));
  if (refreshOptions) {
    $('type-filter').replaceChildren(...(showCompare ? changes : types).map(([value, name]) => new Option(t(name), value)));
    $('type-filter').value = state.filter;
  }
}
function paintSummary() {
  const ids = ['nodes', 'keys', 'depth', 'bytes'];
  const doc = state.sources.a.doc, cmp = state.result;
  const labels = state.mode === 'compare'
    ? ['ADDED', 'REMOVED', 'CHANGED', 'TOTAL']
    : ['VALUES', 'OBJECT KEYS', 'MAX DEPTH', 'SOURCE SIZE'];
  const subtitles = state.mode === 'compare'
    ? ['new values', 'missing in B', 'unequal or retyped', 'changes in A → B']
    : ['including containers', 'across all objects', 'root = 0', 'UTF-8'];
  const metrics = state.mode === 'compare'
    ? cmp && [cmp.counts.added, cmp.counts.removed, cmp.counts.changed, cmp.changes.length].map(count)
    : doc && [count(doc.nodes), count(doc.keys), count(doc.maxDepth), byteText(doc.bytes)];
  ids.forEach((id, i) => {
    set('label-' + id, t(labels[i]));
    set('metric-note-' + id, t(subtitles[i]));
    set('metric-' + id, metrics ? metrics[i] : '—');
  });
}
function memberName(node) {
  if (!node.parent) return `$${state.lang === 'ru' ? ' · корень' : ' · root'}`;
  return node.parent.type === 'array' ? `[${node.key}]` : JSON.stringify(truncate(node.key, 180));
}
function treeRow(node, flat) {
  const li = make('li', 'tree-line' + (state.selected === node ? ' active' : ''));
  const d = flat ? 0 : Math.min(node.depth, 12);
  li.style.setProperty('--indent', `${6 + d * 13}px`);
  li.style.setProperty('--indent-small', `${4 + Math.min(d, 9) * 9}px`);
  const title = flat && node.parent ? pointer(node, 160) : memberName(node);
  const open = state.opened.has(node.id);
  if (node.children?.length && !flat) {
    const toggle = button(open ? '−' : '+', 'twist', () => {
      if (state.opened.has(node.id)) state.opened.delete(node.id);
      else state.opened.add(node.id);
      paintList(node.id, 'toggle');
    });
    toggle.setAttribute('aria-label', `${t(open ? 'Collapse node' : 'Expand node')} ${truncate(title, 100)}`);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.dataset.toggle = node.id;
    li.append(toggle);
  } else {
    const blank = make('span', 'twist');
    blank.setAttribute('aria-hidden', 'true');
    li.append(blank);
  }
  const pick = button('', 'pick', () => {
    state.selected = node;
    paintList(node.id);
    paintInspection();
  });
  pick.dataset.pick = node.id;
  pick.title = pointer(node, 350) || t('root');
  pick.setAttribute('aria-pressed', String(state.selected === node));
  pick.append(make('span', 'node-key', truncate(title, 160)), make('span', 'node-value ' + node.type, shortValue(node)), make('span', 'badge ' + node.type, t(node.type)));
  li.append(pick);
  return li;
}
function differenceRow(change) {
  const li = make('li', 'tree-line change-line' + (state.change === change ? ' active' : ''));
  const title = pointer(change.after ?? change.before, 350) || t('root');
  const pick = button('', 'pick', () => {
    state.change = change;
    paintList(change.id);
    paintInspection();
  });
  pick.dataset.pick = change.id;
  pick.setAttribute('aria-pressed', String(state.change === change));
  pick.title = truncate(title, 350);
  const preview = make('span', 'node-value');
  if (change.before && change.after) {
    preview.append(document.createTextNode(shortValue(change.before, 20)), make('span', 'change-arrow', ' → '), document.createTextNode(shortValue(change.after, 20)));
  } else {
    preview.textContent = shortValue(change.before ?? change.after, 35);
  }
  pick.append(make('span', 'node-key', truncate(title, 160)), preview, make('span', 'badge ' + change.kind, t(change.kind)));
  li.append(pick);
  return li;
}
function paintList(focusId, focusKind = 'pick') {
  const exploring = state.mode === 'explore';
  const doc = state.sources.a.doc;
  const flat = state.query.trim() !== '' || state.filter !== 'all';
  const all = exploring ? doc?.all ?? [] : state.result?.changes ?? [];
  const memo = new WeakMap();
  const visible = exploring
    ? doc ? flat ? search(all, state.query, state.filter) : walk(doc.root, node => state.opened.has(node.id)) : []
    : all.filter(change => {
      if (state.filter !== 'all' && state.filter !== change.kind) return false;
      const q = state.query.trim().slice(0, 180).toLowerCase();
      return !q || pointerMatches(change.after ?? change.before, q, memo).matched
        || [change.before, change.after].some(node => node && !node.children && String(node.value).toLowerCase().includes(q));
    });
  const numPages = Math.max(1, Math.ceil(visible.length / pageSize));
  state.page = Math.min(state.page, numPages - 1);
  const rendered = visible.slice(state.page * pageSize, (state.page + 1) * pageSize);
  $('rows').replaceChildren(...rendered.map(value => exploring ? treeRow(value, flat) : differenceRow(value)));
  const empty = $('empty');
  empty.hidden = Boolean(visible.length);
  empty.textContent = t(exploring
    ? doc ? 'No matching results.' : 'Validate JSON to show the tree.'
    : !state.result ? 'Fix both sources and compare them again.' : all.length ? 'No matching results.' : 'No structural changes.');
  set('results', `${count(visible.length)} ${t('visible of')} ${count(all.length)} ${t(exploring ? 'values' : 'changes')}`);
  $('pager').hidden = numPages === 1;
  $('prev').disabled = state.page === 0;
  $('next').disabled = state.page + 1 === numPages;
  set('pages', `${count(state.page + 1)} / ${count(numPages)}`);
  if (focusId !== undefined) document.querySelector(`[data-${focusKind}="${focusId}"]`)?.focus({ preventScroll: true });
}
function formatFor(node) {
  return jsonText(node, Number($('indent').value));
}
function addReadout(container, node, label) {
  const heading = make('div', 'inspect-meta');
  heading.append(make('h3', '', label));
  if (node) heading.append(make('span', 'badge', t(node.type)));
  container.append(heading);
  const value = make('pre', 'readout');
  value.tabIndex = 0;
  value.setAttribute('aria-label', label);
  if (!node) value.textContent = t('Not present');
  else {
    try {
      const original = formatFor(node);
      value.textContent = truncate(original, 12000);
      if (original.length > 12000) {
        container.append(value, make('p', 'preview-trim', t('Preview shortened. Copy the full value if needed.')));
        return;
      }
    } catch { value.textContent = formatOutputError(); }
  }
  container.append(value);
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    notify(t('Copied.'));
  } catch {
    $('copy-buffer').value = text;
    $('copy-dialog').showModal();
    $('copy-buffer').focus();
    $('copy-buffer').select();
  }
}
function paintInspection() {
  const pane = $('inspection');
  pane.replaceChildren();
  const isTree = state.mode === 'explore';
  const selected = isTree ? state.selected : state.change;
  const node = isTree ? selected : selected?.after ?? selected?.before;
  $('inspect-jump').disabled = !node;
  if (!node) {
    pane.append(make('p', 'empty', t(isTree ? 'Select a value to inspect it.' : 'Select a change to compare it.')));
    return;
  }
  const dock = make('div', 'dock');
  dock.append(button(t('Copy path'), 'button secondary', () => copyText(pointer(node))));
  function valueButton(value, label) {
    if (!value) return;
    dock.append(button(t(label), 'button secondary', () => {
      try { void copyText(formatFor(value)); } catch { notify(formatOutputError()); }
    }));
  }
  if (isTree) valueButton(node, 'Copy value');
  else {
    valueButton(selected.before, 'Copy A');
    valueButton(selected.after, 'Copy B');
  }
  const path = make('code', 'pointer', pointer(node, 1500) || `(${t('root')})`);
  pane.append(make('span', 'tiny', t('JSON POINTER')), path, dock);
  if (isTree) {
    addReadout(pane, node, t('Value'));
    if (node.type === 'number') pane.append(make('p', 'inspect-help', t('Large numbers retain their original digits.')));
  } else {
    addReadout(pane, selected.before, t('Before · A'));
    addReadout(pane, selected.after, t('After · B'));
    pane.append(make('p', 'inspect-help', t('Object keys are compared without regard to order. Arrays are compared by index.')));
  }
}
function runComparison() {
  clearTimeout(timer);
  const validA = validate('a'), validB = validate('b');
  refreshComparison();
  state.page = 0;
  paintSources(); paintMode(false); paintSummary(); paintList(); paintInspection();
  if (validA && validB) notify(t('Comparison updated.'));
}
async function openFile(id, file) {
  if (!file) return;
  const item = state.sources[id];
  const token = ++item.token;
  try {
    if (file.size > LIMIT.bytes) throw new JsonProblem('limit-bytes', '', 0);
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer()); }
    catch { throw new Error('File cannot be read as UTF-8.'); }
    if (item.token !== token) return;
    updateRaw(id, text, file.name);
    if (recheck(id, false)) notify(t('Opened file.'));
  } catch (error) {
    if (item.token !== token) return;
    item.ioError = error;
    paintSources();
  }
}
function changeSource(id) {
  const source = state.sources[id];
  source.token++;
  source.raw = $('json-' + id).value;
  source.dirty = true;
  source.error = null;
  source.ioError = null;
  paintSources();
  paintMode(false);
}
function formatSource(id) {
  try {
    const source = state.sources[id];
    const parsed = parseDocument(source.raw);
    const pretty = formatFor(parsed.root);
    if (new TextEncoder().encode(pretty).length > LIMIT.bytes) {
      notify(formatOutputError());
      return;
    }
    source.raw = pretty;
    $('json-' + id).value = pretty;
  } catch (error) {
    if (!(error instanceof JsonProblem)) { notify(formatOutputError()); return; }
  }
  recheck(id);
}
function saveSource(id) {
  let parsed;
  try { parsed = parseDocument(state.sources[id].raw); }
  catch { recheck(id, false); return; }
  try {
    const body = formatFor(parsed.root) + '\n';
    const blob = new Blob([body], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob), anchor = make('a');
    const name = state.sources[id].name.replace(/\.json$/i, '').replace(/[\\:*?"<>|/\u0000-\u001f]/g, '_').slice(0, 80).trim();
    anchor.download = (name || 'jsonvista') + '-formatted.json';
    anchor.href = url;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    notify(t('JSON download started.'));
  } catch { notify(formatOutputError()); }
}

$('language').addEventListener('click', () => {
  state.lang = state.lang === 'ru' ? 'en' : 'ru';
  try { localStorage.setItem('jsonvista-language', state.lang); } catch { /* Optional display preference. */ }
  localize();
});
$('demo').addEventListener('click', () => openSample());
$('mode-explore').addEventListener('click', () => switchMode('explore'));
$('mode-compare').addEventListener('click', () => switchMode('compare'));
$('compare-run').addEventListener('click', runComparison);
$('swap').addEventListener('click', () => {
  const { a, b } = state.sources;
  a.token++; b.token++;
  [state.sources.a, state.sources.b] = [b, a];
  $('json-a').value = b.raw;
  $('json-b').value = a.raw;
  resetSearch();
  runComparison();
});
$('inspect-jump').addEventListener('click', () => $('inspect-title').focus());
$('search').maxLength = 180;
$('search').addEventListener('input', () => {
  clearTimeout(timer);
  state.query = $('search').value;
  state.page = 0;
  timer = setTimeout(paintList, 95);
});
$('type-filter').addEventListener('change', () => { state.filter = $('type-filter').value; state.page = 0; paintList(); });
$('expand').addEventListener('click', () => {
  const doc = state.sources.a.doc;
  state.opened = new Set(doc?.all.filter(node => node.children?.length).map(node => node.id) ?? []);
  state.page = 0;
  paintList();
});
$('collapse').addEventListener('click', () => { state.opened.clear(); state.page = 0; paintList(); });
for (const [id, delta] of [['prev', -1], ['next', 1]]) $(id).addEventListener('click', () => {
  state.page += delta;
  $('tree-scroll').scrollTop = 0;
  paintList();
});
$('indent').addEventListener('change', paintInspection);
$('copy-close').addEventListener('click', () => $('copy-dialog').close());
$('copy-dialog').addEventListener('close', () => { $('copy-buffer').value = ''; });
for (const id of ['a', 'b']) {
  $('json-' + id).maxLength = LIMIT.bytes;
  $('json-' + id).addEventListener('input', () => changeSource(id));
  $('json-' + id).addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.key !== 'Enter') return;
    event.preventDefault();
    if (state.mode === 'compare') runComparison();
    else recheck(id);
  });
  $('file-' + id).addEventListener('change', event => {
    void openFile(id, event.target.files[0]);
    event.target.value = '';
  });
  $('validate-' + id).addEventListener('click', () => recheck(id));
  $('format-' + id).addEventListener('click', () => formatSource(id));
  $('save-' + id).addEventListener('click', () => saveSource(id));
  const box = $('source-' + id);
  box.addEventListener('dragover', event => {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
  });
  box.addEventListener('drop', event => {
    const files = event.dataTransfer?.files;
    if (!files?.length) return;
    event.preventDefault();
    box.open = true;
    if (files.length === 1) void openFile(id, files[0]);
    else notify(t('Open one JSON file at a time.'));
  });
}
try {
  const saved = localStorage.getItem('jsonvista-language');
  if (saved === 'en' || saved === 'ru') state.lang = saved;
} catch { /* Optional display preference. */ }
if (matchMedia('(max-width: 610px)').matches) {
  $('source-a').open = false;
  $('source-b').open = false;
}
openSample(false);
