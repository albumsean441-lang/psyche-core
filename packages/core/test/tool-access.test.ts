import assert from 'node:assert/strict';
import test from 'node:test';
import { CompanionToolAccess } from '../src/tool-access.ts';
import { createUtilityTools } from '../src/utility-tools.ts';
import { resolveCompanionLabConfig } from '../src/config.ts';
import { readToolRules, toolDecision, type ToolRule } from '../../protocol/src/tool-access.ts';

const arithmetic = () => createUtilityTools()[0];
const outside = { name: 'currency_rate', description: 'Lookup a price', execute: async () => 1 };
const agent = (id: string, agentPreset = 'social', parentSession?: string) =>
  ({ id, session: { id, header: { agentPreset, parentSession } } });

function setup() {
  const math = arithmetic();
  const tools = [math, outside];
  const matches = [
    { sessionId: 'g', conversationType: 'group', presetId: 'social' },
    { sessionId: 'p', conversationType: 'direct', presetId: 'social' },
    { sessionId: 'o', conversationType: 'direct', presetId: 'owner', botId: 'b', chatId: 'person', platform: 'qq_official' },
  ];
  const rules: ToolRule[] = [];
  const access = new CompanionToolAccess({
    registry: { get: name => tools.find(t => t.name === name) },
    hub: () => ({ config: { socialPresetId: 'social', ownerPresetId: 'owner' },
      store: { listBindings: () => matches, getBot: () => ({ ownerOpenid: 'person' }) } }),
    session: id => agent(id).session, audience: id => id === 'legacy' ? 'im:qq:group:old' : undefined,
    presets: () => undefined, rules: () => rules,
  });
  access.remember(math, 'utility');
  const blocked = (id: string, tool: { name: string; execute: Function } = outside, preset = 'social') =>
    !!access.guard({ agent: agent(id, preset), name: tool.name, definition: tool });
  return { access, matches, rules, blocked, math };
}

test('IM inspection only reports a live scoped definition and never grants a tool', () => {
  const {access,rules,matches,blocked}=setup();
  const fp=access.assess(outside).fingerprint;
  const view=()=>access.inspectImTool(agent('g'),outside.name,outside);
  assert.deepEqual(view(),{scope:'group',fingerprint:fp,kind:'external',allowed:false});
  assert.ok(blocked('g'));
  rules.push({name:outside.name,scope:'group',mode:'allow',fingerprint:fp});
  assert.equal(view()?.allowed,true);
  assert.equal(access.inspectImTool(agent('g'),outside.name,{...outside}),undefined);
  assert.equal(access.inspectImTool(agent('unknown'),outside.name),undefined);
  assert.equal(access.inspectImTool(agent('p'),outside.name)?.allowed,false);
  matches.push({sessionId:'g',conversationType:'direct',presetId:'social'});
  assert.equal(view(),undefined);
  assert.equal(blocked('g'),true);
});

test('unknown tools, including tools with reassuring names, need per-channel grants', () => {
  const { access, rules, blocked, math } = setup();
  assert.equal(blocked('g', math), false);
  assert.equal(blocked('g', { ...outside, name: math.name }), true);
  assert.equal(access.assess({ ...outside, parameters: { properties: { endpoint: {} } } }).kind, 'network');
  assert.equal(access.assess({ ...outside, parameters: { properties: { filePath: {} } } }).kind, 'files');
  assert.equal(blocked('p'), true);
  assert.equal(blocked('o', outside, 'owner'), true);
  assert.equal(blocked('normal', outside, 'ordinary-dsh'), false);
  assert.equal(access.guard({ name: outside.name }), undefined);
  rules.push({ name: outside.name, scope: 'private', mode: 'allow', fingerprint: access.assess(outside).fingerprint });
  assert.equal(blocked('p'), false);
  assert.equal(blocked('g'), true);
  assert.equal(blocked('o', outside, 'owner'), true);
  assert.equal(blocked('mystery'), true);
  assert.equal(blocked('legacy', outside, 'ordinary-dsh'), true);
  assert.equal(access.guard({ name: outside.name, agent: agent('p') }), undefined);
  assert.ok(access.guard({ name: outside.name, agent: agent('child', 'ordinary-dsh', 'g') }));
  rules.push({ ...rules[0], scope: 'owner' });
  assert.equal(blocked('o', outside, 'owner'), false);
  assert.equal(blocked('g', outside, 'owner'), true);
  rules.push({ ...rules[0], name: math.name, scope: 'group', mode: 'deny' });
  assert.equal(blocked('g', math), true);
  assert.equal(blocked('p', math), false);
});

test('only confirmed owner DMs get the two original implementations and manual prohibitions take precedence', () => {
  for (const name of ['run_distilled_skill', 'dispatch_task']) {
    const { access, matches, rules, blocked } = setup();
    const tool = { name, execute: async () => 1 };
    access.remember(tool, name === 'dispatch_task' ? 'delegation' : 'skill');
    assert.equal(blocked('o', tool, 'owner'), false);
    assert.equal(blocked('o', { name, execute: async () => 1 }, 'owner'), true);
    assert.equal(blocked('g', tool, 'owner'), true);
    assert.equal(blocked('p', tool, 'owner'), true);
    assert.equal(blocked('o', tool, 'social'), true);
    assert.equal(blocked('unbound', tool, 'owner'), true);
    matches[2].chatId = 'former';
    assert.equal(blocked('o', tool, 'owner'), true);
    matches[2].chatId = 'person';
    rules.push({ name, scope: 'owner', mode: 'deny', fingerprint: '' });
    assert.equal(blocked('o', tool, 'owner'), true);
    rules.pop();
    assert.equal(blocked('o', tool, 'owner'), false);
    matches.push({ sessionId: 'o', conversationType: 'group', presetId: 'social' });
    assert.equal(blocked('o', tool, 'owner'), true);
  }
});

test('grants are scoped to the current definition, denials win and survive changes', () => {
  const { access, rules, blocked, matches } = setup();
  const grant: ToolRule = { name: outside.name, scope: 'group', mode: 'allow', fingerprint: access.assess(outside).fingerprint };
  rules.push(grant);
  assert.equal(blocked('g'), false);
  const revised = { ...outside, description: 'updated' };
  assert.equal(toolDecision(access.assess(revised), rules), 'stale');
  assert.equal(blocked('g', revised), true);
  assert.equal(blocked('g', { ...outside, execute: async () => 3 }), true);
  matches.push({ sessionId: 'g', conversationType: 'direct', presetId: 'social' });
  assert.equal(blocked('g'), true);
  rules.push({ ...grant, scope: 'private' });
  assert.equal(blocked('g'), false);
  rules.push({ ...grant, mode: 'deny' });
  assert.equal(blocked('g'), true);
  assert.equal(blocked('g', revised), true);
});

test('the settings catalog uses the DSH preset registry, releases leases and hides tool internals', async () => {
  for (const method of ['definitions', 'getAll']) {
    let closed = 0;
    const access = new CompanionToolAccess({
      registry: { [method]: (key: string) => key === 'companion-social' ? [outside] :
        [outside, { name: 'read', execute: () => { throw new Error('must not execute'); } }] },
      hub: () => undefined, session: () => undefined, audience: () => undefined, rules: () => [],
      presets: () => ({ acquireScope: async key => ({ key: key as unknown as object, async [Symbol.asyncDispose]() { closed++; } }) }),
    });
    const result = await access.catalog();
    assert.equal(closed, 2);
    assert.equal(result.tools.length, 2);
    assert.equal(result.tools[1].scopes.group, undefined);
    assert.equal(result.tools[1].scopes.owner?.kind, 'files');
    assert.doesNotMatch(JSON.stringify(result), /Lookup a price|must not execute/);
  }
  const { access } = setup();
  assert.deepEqual((await access.catalog()).unavailable, ['group', 'private', 'owner']);
});

test('volatile DSH values, revocation and invalid rules cannot create unreviewed grants', () => {
  const rule = { name: 'x', mode: 'allow', scope: 'private', fingerprint: 'reviewed' };
  const config = { toolAccess: { get: () => [rule] } };
  assert.deepEqual(resolveCompanionLabConfig(config).toolAccess, [rule]);
  assert.equal(readToolRules([{ ...rule, mode: 'yes' }])[0].mode, 'deny');
  assert.deepEqual(readToolRules([null, {}, { ...rule, scope: 'global' }]), []);
  const item = { automatic: false, fingerprint: 'reviewed', kind: 'external' as const };
  assert.equal(toolDecision(item, readToolRules([{ ...rule, fingerprint: undefined }])), 'stale');
  assert.equal(toolDecision(item, []), 'auto-deny');
});

test('bounded utilities handle leap years, independent trials and hostile or malformed inputs', async () => {
  const [calc, convert, days, dice, probability] = createUtilityTools();
  assert.deepEqual(await calc.execute({ a: 6, b: 7, operation: '*' }), { result: 42 });
  await assert.rejects(calc.execute({ a: 1, b: 0, operation: '/' }));
  await assert.rejects(calc.execute({ a: 'input', b: 2, operation: '+' }));
  await assert.rejects(calc.execute({ a: 1, b: 1, operation: '+', extra: 1 }));
  assert.equal((await convert.execute({ value: 3.25, from: 'h', to: 'min' })).result, 195);
  await assert.rejects(convert.execute({ value: 1, from: 's', to: 'm' }));
  assert.equal((await days.execute({ start: '2024-02-28', end: '2024-03-01' })).result, 2);
  await assert.rejects(days.execute({ start: '2025-02-29', end: '2025-02-28' }));
  const roll = (await dice.execute({ count: 2, sides: 6 })).result;
  assert.ok(roll >= 2 && roll <= 12);
  await assert.rejects(dice.execute({ count: 101, sides: 6 }));
  assert.equal((await probability.execute({ chance: 0.5, trials: 2 })).result, 0.75);
  assert.equal((await probability.execute({ chance: 1, trials: 1 })).result, 1);
  await assert.rejects(probability.execute({ chance: 1.2, trials: 2 }));
});
