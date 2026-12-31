import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PLUGIN_ROOT, SKILL_SPECS, loadSkills, buildStatus, authStatus, readCredentialRefs, detectPython,
} from '../lib/catalog.mjs';
import {
  TOOL_NAMES, BOOKING_COMMANDS, BOOKING_WRITE_COMMANDS, SCHEDULE_COMMANDS, TRANSPORT_COMMANDS,
  createDomainTools, validateArgs, parseMaybeJson,
} from '../lib/tools.mjs';

function tempHome() {
  return mkdtempSync(join(tmpdir(), 'jusgo-skill-hub-test-'));
}

function makeHomeWithCreds({
  transportRef = 'transport-ref-token',
  bookingRef = 'booking-ref-token',
  scheduleRef = 'schedule-ref-token',
  tokenFile = 'transport-file-token',
} = {}) {
  const home = tempHome();
  mkdirSync(join(home, '.dsh'), { recursive: true });
  const lines = ['version: 1', 'records:', 'refs:'];
  if (transportRef) lines.push('  JUSLINK_4PL_UAT_TOKEN: "' + transportRef + '"');
  if (bookingRef) lines.push('  JUSGO_BOOKING_UAT_TOKEN: "' + bookingRef + '"');
  if (scheduleRef) lines.push('  JUSGO_SCHEDULE_UAT_TOKEN: "' + scheduleRef + '"');
  writeFileSync(join(home, '.dsh', '.credentials.yaml'), lines.join('\n') + '\n', { mode: 0o600 });
  if (tokenFile) {
    mkdirSync(join(home, '.config', 'juslink-4pl-uat'), { recursive: true });
    writeFileSync(join(home, '.config', 'juslink-4pl-uat', 'token'), tokenFile + '\n', { mode: 0o600 });
  }
  return home;
}

test('bundled catalog loads exactly four Skills with the expected names and metadata', () => {
  const skills = loadSkills();
  assert.equal(skills.length, 4);
  assert.deepEqual(skills.map((s) => s.name), [
    'juslink-4pl-transport-plan',
    'jusgo-booking-uat',
    'jusda-ichian-platform',
    'jusgo-schedule-uat',
  ]);
  for (const skill of skills) {
    assert.ok(skill.description.length > 20, skill.name + ' description too short');
    assert.ok(skill.content.includes('插件运行环境（jusgo-ocean-tms）'), skill.name + ' missing plugin note');
    assert.ok(skill.content.includes('结果展示形式（HTML 交付）'), skill.name + ' missing HTML output default');
    assert.ok(skill.content.includes('不引用任何外部网络资源'), skill.name + ' HTML rule missing no-CDN requirement');
    assert.ok(existsSync(skill.skillFile));
    assert.ok(existsSync(skill.skillDir));
  }
  assert.match(skills[0].content, /juslink-4pl-env/);
  assert.match(skills[1].content, /jusgo-booking-uat-env/);
  assert.match(skills[1].content, /order-create/);
  assert.match(skills[1].content, /--confirm/);
  assert.match(skills[1].content, /--force/);
  assert.match(skills[2].content, /JUSDA_ICHIAN_API_KEY/);
  assert.match(skills[3].content, /jusgo-schedule-uat-env/);
  assert.ok(existsSync(join(PLUGIN_ROOT, 'engine', 'skills', 'jusgo-schedule-uat', 'scripts', 'jusgo-schedule-uat-env')));
  assert.equal(skills[3].environment, 'JusGo UAT');
});

test('merged skills/tools live inside the ocean-tms package and no standalone hub is required', () => {
  const pkg = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@juslink/jusgo-ocean-tms');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh.client.platform, 'web');
  assert.match(pkg.engines.dsh, /0\.4\.0-rc\.2/);
  for (const file of ['index.js', 'lib/catalog.mjs', 'lib/tools.mjs', 'lib/engine.mjs', 'cordis.patch.yml', 'icon.svg']) {
    assert.ok(existsSync(join(PLUGIN_ROOT, file)), 'missing ' + file);
  }
  const catalog = readFileSync(join(PLUGIN_ROOT, 'lib/catalog.mjs'), 'utf8');
  assert.ok(catalog.includes("PLUGIN_ID = 'jusgo-ocean-tms'"));
  assert.ok(catalog.includes("PLUGIN_PACKAGE = '@juslink/jusgo-ocean-tms'"));
  const index = readFileSync(join(PLUGIN_ROOT, 'index.js'), 'utf8');
  assert.ok(index.includes('loadSkills(root)'));
  assert.ok(index.includes('createDomainTools({ root })'));
  assert.ok(index.includes("inject = ['skills', 'tools', 'connection']"));
});

test('authStatus reports empty credentials as missing without reading any real home', () => {
  const home = tempHome();
  try {
    const env = {};
    for (const spec of SKILL_SPECS) {
      assert.equal(authStatus(spec, { env, home }).configured, false, spec.id);
    }
    const status = buildStatus(PLUGIN_ROOT, { env, home });
    assert.equal(status.skillCount, 4);
    assert.equal(status.configuredCount, 0);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('authStatus detects DSH credential refs, protected token file, and env keys', () => {
  const home = makeHomeWithCreds();
  try {
    const env = {};
    const refs = readCredentialRefs({ env, home });
    assert.equal(refs.get('JUSGO_BOOKING_UAT_TOKEN'), 'booking-ref-token');
    assert.equal(refs.get('JUSGO_SCHEDULE_UAT_TOKEN'), 'schedule-ref-token');
    const status = buildStatus(PLUGIN_ROOT, { env, home });
    const byId = Object.fromEntries(status.skills.map((s) => [s.id, s]));
    assert.equal(byId['transport-plan'].authConfigured, true);
    assert.equal(byId['transport-plan'].authSource, 'dsh-credential-store');
    assert.equal(byId.booking.authConfigured, true);
    assert.equal(byId.booking.authSource, 'dsh-credential-store');
    assert.equal(byId.schedule.authConfigured, true);
    assert.equal(byId.sky.authConfigured, false);
    // env overrides/supplies sky
    const envStatus = buildStatus(PLUGIN_ROOT, { env: { JUSDA_ICHIAN_API_KEY: 'demo-key', JUSGO_BOOKING_UAT_TOKEN: 'env-booking', JUSGO_SCHEDULE_UAT_TOKEN: 'env-schedule' }, home });
    const envById = Object.fromEntries(envStatus.skills.map((s) => [s.id, s]));
    assert.equal(envById.sky.authConfigured, true);
    assert.equal(envById.sky.authSource, 'env');
    assert.equal(envById.booking.authSource, 'env');
    assert.equal(envById.schedule.authSource, 'env');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('protected token file alone satisfies transport-plan auth', () => {
  const home = makeHomeWithCreds({ transportRef: '', bookingRef: '', scheduleRef: '', tokenFile: 'file-token' });
  try {
    const transport = SKILL_SPECS.find((s) => s.id === 'transport-plan');
    const result = authStatus(transport, { env: {}, home });
    assert.deepEqual(result, { configured: true, source: 'protected-file' });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('sky auth also detects a key in an independently installed user Skill', () => {
  const home = tempHome();
  try {
    const skyDir = join(home, '.dsh', 'skills', 'jusda-ichian-platform');
    mkdirSync(skyDir, { recursive: true });
    const sky = SKILL_SPECS.find((s) => s.id === 'sky');
    assert.equal(authStatus(sky, { env: {}, home }).configured, false);
    writeFileSync(join(skyDir, 'SKILL.md'), '# test\n\nJUSDA_ICHIAN_API_KEY=demo-key\n');
    assert.deepEqual(authStatus(sky, { env: {}, home }), { configured: true, source: 'user-skill-file' });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('tools expose only read-only/preview commands and reject writes', async () => {
  const tools = createDomainTools({ python: 'python3', run: async () => ({ exitCode: 0, stdout: '{}', stderr: '' }) });
  assert.deepEqual(tools.map((t) => t.name).sort(), [TOOL_NAMES.booking, TOOL_NAMES.schedule, TOOL_NAMES.status, TOOL_NAMES.transport].sort());
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  const transport = byName[TOOL_NAMES.transport];
  assert.deepEqual(transport.parameters.properties.command.enum.sort(), Object.values(TRANSPORT_COMMANDS).flat().sort());
  for (const forbidden of ['save', 'demand-write', 'plan-edit', 'plan-action']) {
    assert.equal(transport.parameters.properties.command.enum.includes(forbidden), false, forbidden);
    const result = await transport.execute({ command: forbidden, args: [] });
    assert.equal(result.state, 'invalid');
  }
  const booking = byName[TOOL_NAMES.booking];
  assert.deepEqual(booking.parameters.properties.command.enum, BOOKING_COMMANDS);
  assert.equal(BOOKING_COMMANDS.length, 50);
  assert.equal(BOOKING_WRITE_COMMANDS.length, 158);
  assert.equal(new Set(BOOKING_WRITE_COMMANDS).size, BOOKING_WRITE_COMMANDS.length);
  for (const writeCommand of BOOKING_WRITE_COMMANDS) {
    assert.equal(BOOKING_COMMANDS.includes(writeCommand), false, writeCommand);
    const result = await booking.execute({ command: writeCommand, args: [] });
    assert.equal(result.state, 'invalid', writeCommand);
  }
  assert.equal((await booking.execute({ command: 'bill-search', args: [] })).state, 'invalid');
  const schedule = byName[TOOL_NAMES.schedule];
  assert.deepEqual(schedule.parameters.properties.command.enum, SCHEDULE_COMMANDS);
  assert.equal((await schedule.execute({ command: 'sync', args: [] })).state, 'invalid');
});

test('validateArgs rejects non-array, non-string, NUL and oversized args', () => {
  assert.deepEqual(validateArgs(undefined), { ok: true, args: [] });
  assert.deepEqual(validateArgs(['--page', '0']), { ok: true, args: ['--page', '0'] });
  assert.equal(validateArgs('--page 0').ok, false);
  assert.equal(validateArgs([1, 2]).ok, false);
  assert.equal(validateArgs(['bad\u0000arg']).ok, false);
  assert.equal(validateArgs(['x'.repeat(4001)]).ok, false);
  assert.equal(validateArgs(Array.from({ length: 81 }, () => 'x')).ok, false);
});

test('CLI tools build argv arrays without a shell and parse JSON output', async () => {
  const calls = [];
  const run = async (python, args, options) => {
    calls.push({ python, args, options });
    return { exitCode: 0, stdout: JSON.stringify({ success: true, data: { ok: 1 } }), stderr: '' };
  };
  const tools = createDomainTools({ python: '/usr/bin/python3', run, env: { DEMO: '1' } });
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));

  const transportResult = await byName[TOOL_NAMES.transport].execute({ command: 'demand-counts', args: [] });
  assert.equal(transportResult.state, 'ok');
  assert.equal(transportResult.command, 'workflow.py demand-counts');
  assert.deepEqual(transportResult.result, { success: true, data: { ok: 1 } });
  assert.equal(calls[0].args[0], join(PLUGIN_ROOT, 'engine', 'skills', 'juslink-4pl-transport-plan', 'scripts', 'juslink-4pl-env'));
  assert.deepEqual(calls[0].args.slice(1), ['workflow.py', 'demand-counts']);
  assert.equal(calls[0].options.cwd, join(PLUGIN_ROOT, 'engine', 'skills', 'juslink-4pl-transport-plan'));

  const bookingResult = await byName[TOOL_NAMES.booking].execute({ command: 'order-search', args: ['--page', '0', '--size', '5'] });
  assert.equal(bookingResult.state, 'ok');
  assert.equal(calls[1].args[0], join(PLUGIN_ROOT, 'engine', 'skills', 'jusgo-booking-uat', 'scripts', 'jusgo-booking-uat-env'));
  assert.deepEqual(calls[1].args.slice(1), ['order-search', '--page', '0', '--size', '5']);

  const scheduleResult = await byName[TOOL_NAMES.schedule].execute({ command: 'search', args: ['--pol', 'CNSHA', '--pod', 'USLAX'] });
  assert.equal(scheduleResult.state, 'ok');
  assert.equal(calls[2].args[0], join(PLUGIN_ROOT, 'engine', 'skills', 'jusgo-schedule-uat', 'scripts', 'jusgo-schedule-uat-env'));
  assert.deepEqual(calls[2].args.slice(1), ['search', '--pol', 'CNSHA', '--pod', 'USLAX']);

  const transportPreview = await byName[TOOL_NAMES.transport].execute({ command: 'preview', args: ['/tmp/draft.json'] });
  assert.equal(transportPreview.state, 'ok');
  assert.equal(calls[3].args[1], 'transport_plan.py');
  assert.deepEqual(calls[3].args.slice(2), ['preview', '/tmp/draft.json']);
});

test('CLI error results preserve structured stderr and timeout state', async () => {
  const tools = createDomainTools({
    python: 'python3',
    run: async (_python, _args, options) => {
      if (options.cwd.includes('jusgo-booking-uat')) return { exitCode: 3, stdout: '', stderr: JSON.stringify({ success: false, errorCode: 'API_KEY_INVALID' }) };
      if (options.cwd.includes('jusgo-schedule')) return { exitCode: null, timedOut: true, stdout: '', stderr: '' };
      return { exitCode: 1, stdout: '', stderr: 'boom' };
    },
  });
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  const booking = await byName[TOOL_NAMES.booking].execute({ command: 'entity-search', args: [] });
  assert.equal(booking.state, 'error');
  assert.equal(booking.exitCode, 3);
  assert.equal(booking.error.errorCode, 'API_KEY_INVALID');
  const schedule = await byName[TOOL_NAMES.schedule].execute({ command: 'search', args: [] });
  assert.equal(schedule.state, 'timeout');
  assert.match(schedule.detail, /超时/);
});

test('status tool returns the four skills without network calls', async () => {
  const tools = createDomainTools({ python: 'python3', run: async () => { throw new Error('should not run'); } });
  const statusTool = tools.find((t) => t.name === TOOL_NAMES.status);
  const result = await statusTool.execute({});
  assert.equal(result.state, 'ok');
  assert.equal(result.skillCount, 4);
  assert.deepEqual(result.skills.map((s) => s.id), ['transport-plan', 'booking', 'sky', 'schedule']);
  for (const skill of result.skills) {
    assert.equal(typeof skill.authConfigured, 'boolean');
    assert.ok(skill.quickPrompts.length >= 3);
    assert.ok(skill.capabilities.length >= 3);
  }
});

test('parseMaybeJson and detectPython behave safely', () => {
  assert.deepEqual(parseMaybeJson('{"a":1}'), { a: 1 });
  assert.deepEqual(parseMaybeJson('{"id":6226736563797172224}'), { id: '6226736563797172224' });
  assert.equal(parseMaybeJson('not json'), undefined);
  assert.equal(parseMaybeJson('  '), null);
  assert.equal(typeof detectPython({ env: {} }), 'string');
});
