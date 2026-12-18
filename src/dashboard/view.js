'use strict';
const $ = id => document.getElementById(id);
const data = JSON.parse($('snapshot').textContent);
const symbols = {
  help: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM9 9a3 3 0 1 1 4 3c-1 0-1 1-1 2m0 3h.01',
  close: 'M6 6l12 12M6 18 18 6', search: 'M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm6-2 6 6',
  desktop: 'M4 4h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM12 17v4m-4 0h8',
  web: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM2 12h20M12 2q-9 10 0 20 9-10 0-20',
  ios: 'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2Zm3 17h2',
  android: 'M2 17a10 10 0 1 1 20 0ZM7 8 5 4m12 4 2-4M8 13h.1m7.9 0h.1',
  pair: 'M3 8h17l-4-4M21 16H4l4 4', right: 'm9 6 6 6-6 6', all: 'M4 5h16M4 12h16M4 19h16',
  done: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM7.5 12l3 3 6-6',
  progress: 'M12 2a10 10 0 1 1-10 10M3 8l1-2m3-2 1-.5M12 8v4l3 2',
  attention: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM12 7v6m0 3h.01',
  remaining: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z',
  expand: 'm7 7 5-5 5 5M7 17l5 5 5-5', collapse: 'm7 2 5 5 5-5M7 22l5-5 5 5',
};
const levels = { logic: 'Logic', ui: 'UI', device: 'Device', pair: 'Pair' };
const states = { all: 'All criteria', done: 'Done', progress: 'In progress', remaining: 'Remaining', attention: 'Needs attention' };
const labels = { pass: 'Passed', error: 'Runner error', fail: 'Failed', planned: 'Planned', missing: 'Missing', untested: 'Untested' };
const name = target => target === 'ios' ? 'iOS' : target[0].toUpperCase() + target.slice(1);
const pair = Symbol('pair');
const platform = target => target === pair ? 'Pairs' : target.split('->').map(name).join(' → ');
const cases = (criteria, target) => criteria.flatMap(c => c.cases.filter(row =>
  target === pair ? c.level === 'pair' : row.target === target));
const passed = rows => rows.filter(row => row.status === 'pass').length;
function status(rows) {
  if (rows.some(row => ['fail', 'error', 'missing'].includes(row.status))) return 'attention';
  return passed(rows) === rows.length ? 'done' : passed(rows) ? 'progress' : 'remaining';
}
function element(tag, className = '', text = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}
function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', Object.hasOwn(symbols, key) ? symbols[key] : symbols.desktop);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.append(path);
  return svg;
}
function button(label, className, action) {
  const el = element('button', className);
  el.setAttribute('aria-label', label);
  el.onclick = action;
  return el;
}

const criteria = data.features.flatMap(f => f.criteria);
const targets = [...data.targets];
if (criteria.some(c => c.level === 'pair')) targets.push(pair);
const opened = new Set();
let filter = 'all';

function show(title) {
  document.querySelector('dialog').classList.remove('wide');
  $('title').textContent = title;
  $('details').replaceChildren();
  document.querySelector('dialog').showModal();
  document.querySelector('dialog').scrollTop = 0;
}
$('about').onclick = () => {
  show('Reading this snapshot');
  for (const [title, text] of [
    ['Done', 'Every planned target passed the criterion at its specified test level. Passing logic does not prove the UI or device experience.'],
    ['In progress', 'Some targets passed and others still lack evidence. This measures partial coverage. It cannot tell who is actively working.'],
    ['Remaining', 'No passing evidence yet. Planned checks need a runner or expected value. Untested checks have no result in this snapshot.'],
    ['Needs attention', 'At least one check failed, a runner errored or required setup is missing. This takes precedence over partial progress.'],
    ['Coverage', 'The counts in each column show passed checks out of all planned checks. Pairs count each direction separately. Select a cell to inspect individual results.'],
    ['Refreshing', data.controls ? 'Reload for plan changes. Restart with a fresh check report for updated test results.' : 'Run parity check --json and regenerate with parity dashboard --report to refresh results.'],
  ]) $('details').append(element('h3', '', title), element('p', '', text));
};
$('close').onclick = () => document.querySelector('dialog').close();

function inspect(feature, selected, target) {
  show(platform(target) + ' checks');
  const body = $('details');
  body.append(element('h3', '', feature.title), element('p', '', feature.goal));
  for (const c of selected) {
    const rows = cases([c], target);
    if (!rows.length) continue;
    const section = element('section');
    section.append(element('small', '', levels[c.level] + '  ·  ' + c.criterion), element('p', 'expect', c.expect));
    for (const row of rows) {
      const line = element('div', 'result');
      line.append(element('strong', '', platform(row.target)), element('span', status([row]), labels[row.status]));
      section.append(line);
      section.append(element('small', '', row.required ? 'Required check' : 'Optional check'));
      if (row.environment) section.append(element('p', '', row.environment));
      if (!['pass','fail'].includes(row.status)) {
        const message = row.status === 'error' ? 'Inspect the original check log.' :
          [!row.environment && 'Register a runner.', c.expected == null && 'Set an expected value.'].filter(Boolean).join(' ');
        if (message) section.append(element('p', '', message));
      }
      if (row.actual !== undefined) {
        const evidence = element('details');
        evidence.append(element('summary', '', 'Test evidence'));
        for (const [label, value] of [['Expected', c.expected], ['Observed', row.actual]])
          evidence.append(element('small', '', label), element('pre', '', JSON.stringify(value, null, 2)));
        evidence.open = row.status === 'fail';
        section.append(evidence);
      }
      const argument = c.level === 'pair' ? '"' + row.target + '"' : row.target;
      section.append(element('code', '', 'parity check --feature ' + feature.key + ' --level ' + c.level + ' --target ' + argument));
    }
    body.append(section);
  }
}

function cell(feature, selected, target) {
  const rows = cases(selected, target);
  const td = element('td');
  if (!rows.length) {
    td.textContent = '—';
    return td;
  }
  const score = passed(rows) + ' / ' + rows.length;
  const state = status(rows);
  const label = platform(target) + ' · ' + (selected.length === 1 ? selected[0].criterion : feature.title) +
    ' · ' + score + ' passed · ' + states[state];
  const action = button(label, 'score ' + state, () => inspect(feature, selected, target));
  action.title = label;
  const bar = element('div', 'bar');
  const fill = element('div');
  fill.style.width = 100 * passed(rows) / rows.length + '%';
  bar.append(fill);
  action.append(element('span', '', score), bar);
  if (state === 'attention') action.append(icon('attention'));
  td.append(action);
  return td;
}

function render() {
  const query = $('search').value.trim().toLowerCase();
  const groups = [];
  for (const feature of data.features) {
    const match = text => text?.toLowerCase().includes(query);
    const matchesFeature = [feature.key, feature.title, feature.goal].some(match) ||
      feature.criteria.some(c => c.cases.some(row => match(row.environment)));
    const selected = feature.criteria.filter(c =>
      (filter === 'all' || status(c.cases) === filter) &&
      (!$('level').value || c.level === $('level').value) &&
      (matchesFeature || [c.criterion, c.expect, c.test].some(match)));
    if (selected.length) groups.push({ feature, selected });
  }
  for (const item of $('summary').children) item.setAttribute('aria-pressed', item.dataset.key === filter);
  const expanded = groups.every(({ feature }) => opened.has(feature.key));
  $('expand').disabled = !groups.length;
  $('expand').setAttribute('aria-expanded', Boolean(groups.length && expanded));
  $('expand').replaceChildren(icon(expanded ? 'collapse' : 'expand'), expanded && groups.length ? 'Collapse all' : 'Expand all');
  $('expand').onclick = () => {
    for (const { feature } of groups) expanded ? opened.delete(feature.key) : opened.add(feature.key);
    render();
  };
  $('empty').hidden = Boolean(groups.length);
  $('count').textContent = groups.length;
  const shown = groups.flatMap(g => g.selected);
  const checks = shown.flatMap(c => c.cases);
  $('caption').textContent = passed(checks) + ' of ' + checks.length + ' checks passed across ' + shown.length +
    (shown.length === 1 ? ' criterion' : ' criteria');
  $('matrix').replaceChildren();
  for (const { feature, selected } of groups) {
    const open = opened.has(feature.key);
    const row = element('tr', 'feature');
    const th = element('th');
    const toggle = button(feature.title, 'toggle', () => {
      if (open) opened.delete(feature.key);
      else opened.add(feature.key);
      render();
      $(toggle.id).focus({ preventScroll: true });
    });
    toggle.id = 'feature-' + feature.key;
    toggle.setAttribute('aria-expanded', open);
    const title = element('span', '', feature.title);
    title.append(element('small', '', selected.length + (selected.length === 1 ? ' criterion' : ' criteria')));
    toggle.append(icon('right'), title);
    th.append(toggle);
    row.append(th, ...targets.map(t => cell(feature, selected, t)));
    $('matrix').append(row);
    if (!open) continue;
    for (const c of selected) {
      const line = element('tr', 'criterion');
      const label = element('th');
      label.append(element('small', '', levels[c.level] + '  ·  ' + c.criterion + '  ·  ' + states[status(c.cases)]), c.expect);
      line.append(label, ...targets.map(t => cell(feature, [c], t)));
      $('matrix').append(line);
    }
  }
}

for (const el of document.querySelectorAll('[data-icon]')) el.prepend(icon(el.dataset.icon));
document.title = data.name + ' · Parity';
$('name').textContent = data.name;
$('rev').textContent = data.revision || '';
$('stamp').textContent = 'Snapshot · ' + new Date(data.created).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
$('meta').textContent = data.features.length + (data.features.length === 1 ? ' feature' : ' features') + '  ·  ' +
  data.targets.length + (data.targets.length === 1 ? ' platform' : ' platforms');
const notes = [];
if (!data.included) notes.push('Plan only. Add a check report to see results.');
else {
  if (!data.verifiedRevision) notes.push('The report and working copy could not be matched to one clean commit.');
  if (data.included < data.total) notes.push('Partial report. Results cover ' + data.included + ' of ' + data.total + ' checks.');
}
$('notice').hidden = !notes.length;
$('notice').textContent = notes.join(' ');
for (const [key, label] of Object.entries(levels))
  if (criteria.some(c => c.level === key)) $('level').add(new Option(label, key));

for (const [key, label] of Object.entries(states)) {
  const amount = key === 'all' ? criteria.length : criteria.filter(c => status(c.cases) === key).length;
  const item = button(label + ' · ' + amount, key, () => { filter = key; render(); });
  item.dataset.key = key;
  const caption = element('span', '', label);
  caption.prepend(icon(key));
  item.append(caption, element('strong', '', amount));
  $('summary').append(item);
  if (key !== 'all' && amount) {
    const segment = element('div', key);
    segment.style.flex = amount;
    segment.title = amount + ' · ' + label;
    $('track').append(segment);
  }
}
const header = element('tr');
header.append(element('th', '', 'Feature'));
for (const target of targets) {
  const th = element('th');
  const title = element('span', '', platform(target));
  title.prepend(icon(target === pair ? 'pair' : target));
  th.append(title);
  header.append(th);
}
$('columns').append(header);
$('search').oninput = $('level').onchange = render;
$('clear').onclick = () => { filter = 'all'; $('search').value = $('level').value = ''; render(); };
render();
