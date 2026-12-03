const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const ui = path.resolve(__dirname, '../ui');
const context = vm.createContext({ crypto: webcrypto });
for (const name of ['parser.js', 'character-editions.js', 'model.js']) {
  vm.runInContext(fs.readFileSync(path.join(ui, name), 'utf8'), context);
}
// Exercise legacy preset installation before a user has installed any release catalog.
context.workspace = { ...JSON.parse(fs.readFileSync(path.join(ui, 'starter-workspace.json'), 'utf8')), templates: [], migrations: {} };
const evaluate = source => vm.runInContext(source, context);

evaluate('Blocks.installCharacterTemplates(workspace); Blocks.validate(workspace);');
const before = evaluate('JSON.stringify(workspace)');
evaluate('Blocks.installCharacterTemplates(workspace)');
assert.equal(evaluate('JSON.stringify(workspace)'), before);
assert.equal(evaluate("workspace.templates.filter(t => t.name === '菲谢尔').length"), 1);
assert.equal(evaluate("CharacterEditions.version('原神', '菲谢尔')"), '1.0');
assert.equal(evaluate("CharacterEditions.version('崩坏3', '菲谢尔')"), '');
assert.equal(evaluate("CharacterEditions.version('崩坏3', '菲谢尔（崩坏3联动）')"), '4.9');
assert.deepEqual(Array.from(evaluate("CharacterEditions.groups('原神', '菲谢尔')")), ['原神']);

const whiteSeele = context.workspace.templates.find(t => t.name.includes('白希') && t.name.includes('幻海梦蝶'));
assert(whiteSeele);
const originalId = whiteSeele.id;
whiteSeele.name = '希儿';
whiteSeele.positive[0].label = '希儿';
delete context.workspace.migrations.seelePersonaLabels;
evaluate('Blocks.installCharacterTemplates(workspace)');
assert.equal(whiteSeele.id, originalId);
assert(whiteSeele.name.includes('白希'));
assert.equal(context.workspace.templates.filter(t => t.name.includes('幻海梦蝶')).length, 1);
for (const record of evaluate('CharacterEditions.additions')) {
  for (const member of record.members) {
    const matches = context.workspace.templates.filter(t => t.name === member.label && t.role === '角色');
    assert.equal(matches.length, 1, member.label);
    assert(matches[0].positive.every(t => t.text && t.label), member.label);
  }
}
for (const skipped of evaluate('CharacterEditions.skipped')) {
  assert(skipped.note && skipped.version);
  assert(!context.workspace.templates.some(t => t.name === skipped.name), skipped.name);
}
const revisions = evaluate('CharacterEditions.revisions');
const retained = revisions.find(r => evaluate('CharacterEditions.additions').some(a => a.migration === r.migration));
assert(retained);
const record = evaluate('CharacterEditions.additions').find(a => a.migration === retained.migration);
const label = record.members[0].label;
const newStock = context.workspace.templates.find(t => t.name === label && t.role === '角色');
const snapshot = t => JSON.parse(JSON.stringify(t));
function previousState() {
  const previous = snapshot(context.workspace);
  previous.templates = previous.templates.filter(t => t.role !== '角色' || t.name !== label);
  previous.templates.push({
    id: 'existing-template', name: retained.name, role: '角色', weight: 1, negative: [],
    positive: retained.entries.map(([text,label]) => ({text,label,enabled:true,weight:1})),
  });
  delete previous.migrations.reviewedPortraits20261125;
  return previous;
}
function upgrade(previous) {
  context.previous = previous;
  evaluate('Blocks.installCharacterTemplates(previous)');
  return previous.templates.find(t => t.id === 'existing-template');
}
let previous = previousState();
const oldSchemes = JSON.stringify(previous.schemes);
const migrated = upgrade(previous);
assert.equal(migrated.name,label);
assert.deepEqual(snapshot(migrated.positive),snapshot(newStock.positive));
assert.deepEqual(snapshot(migrated.negative),snapshot(newStock.negative));
assert.equal(JSON.stringify(previous.schemes),oldSchemes);
const upgraded = JSON.stringify(previous);
upgrade(previous);
assert.equal(JSON.stringify(previous),upgraded);
for (const change of [
  t => { t.positive[0].label = '自定义名称'; },
  t => { t.positive[0].enabled = false; },
  t => { t.positive[0].weight = 1.5; },
  t => { t.parameters = {seed:'123'}; },
  t => { t.negative = [{text:'custom',label:'自定义',enabled:true,weight:1}]; },
]) {
  previous = previousState();
  const custom = previous.templates.at(-1);
  change(custom);
  const original = JSON.stringify(custom);
  assert.equal(JSON.stringify(upgrade(previous)),original);
}
previous = previousState();
previous.templates.pop();
upgrade(previous);
assert(!previous.templates.some(t => t.role === '角色' && t.name === label));
if (label !== retained.name) {
  previous = previousState();
  const custom = {...snapshot(newStock), id:'user-owned'};
  custom.positive[0].label = '手工自建';
  previous.templates.push(custom);
  upgrade(previous);
  assert.equal(previous.templates.filter(t => t.name === label).length,1);
  assert.equal(previous.templates.find(t => t.id === 'user-owned').positive[0].label,'手工自建');
}
for (const rejected of ['兹白', '奈芙尔', '尼可']) {
  assert(!context.workspace.templates.some(t => t.role === '角色' && t.name === rejected), rejected + ' should not be in approved templates');
  const skip = evaluate('CharacterEditions.skipped').find(s => s.name === rejected);
  assert(skip && skip.note.includes('未通过'), rejected + ' should appear in skipped with 未通过');
  const rev = revisions.find(r => r.name === rejected);
  assert(rev && rev.batch === 'reviewedThreeRoles20261125', rejected + ' revision batch missing');
  // Simulate an older workspace that already ran reviewedPortraits20261125 but not reviewedThreeRoles20261125.
  const older = snapshot(context.workspace);
  older.migrations.reviewedPortraits20261125 = true;
  delete older.migrations[rev.batch];
  older.migrations[rev.migration] = true;
  older.templates.push({
    id: 'old-' + rejected, name: rev.name, role: '角色', weight: 1, negative: [],
    positive: rev.entries.map(([text, label]) => ({ text, label, enabled: true, weight: 1 })),
  });
  context.previous = older;
  evaluate('Blocks.installCharacterTemplates(previous)');
  assert(!older.templates.some(t => t.id === 'old-' + rejected), rejected + ' untouched stock template should be removed on batch migration');
  // Edited template must be preserved.
  const edited = snapshot(context.workspace);
  edited.migrations.reviewedPortraits20261125 = true;
  delete edited.migrations[rev.batch];
  edited.migrations[rev.migration] = true;
  edited.templates.push({
    id: 'custom-' + rejected, name: rev.name, role: '角色', weight: 1, negative: [],
    positive: rev.entries.map(([text, label], idx) => ({ text, label: idx === 0 ? '用户自改' : label, enabled: true, weight: 1 })),
  });
  context.previous = edited;
  evaluate('Blocks.installCharacterTemplates(previous)');
  assert(edited.templates.some(t => t.id === 'custom-' + rejected), rejected + ' user-edited template must be preserved');
}
console.log('PASS reviewed roles, version metadata, separate crossover groups, three-role batch removal and idempotent installation');
