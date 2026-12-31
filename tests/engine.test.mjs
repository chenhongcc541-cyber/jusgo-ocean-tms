import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  PLUGIN_ROOT, SKILLS_ROOT, EngineError, parseJsonLossless, validateId, systemStatus, createEngine,
  pythonCandidates, detectPython, pickWindowsPython,
} from '../lib/engine.mjs';

const PLAN_ID_RAW = '6226632161732415488';
const ORDER_ID_RAW = '6226633098035011584';
const SHIPMENT_ID_RAW = '6191800561076813824';

function tempHome() {
  return mkdtempSync(join(tmpdir(), 'jusgo-ocean-tms-test-'));
}

function ok(stdout) {
  return { exitCode: 0, stdout, stderr: '' };
}
function fail(exitCode, obj) {
  return { exitCode, stdout: '', stderr: JSON.stringify(obj) };
}

function makeFakeRun(handler) {
  const calls = [];
  const run = async (python, args, options) => {
    calls.push({ python, args, options });
    const [wrapper, ...rest] = args;
    if (wrapper.endsWith('juslink-4pl-env')) {
      const script = rest[0];
      return handler({ kind: 'transport', script, args: rest.slice(1), options, wrapper });
    }
    if (wrapper.endsWith('jusgo-booking-uat-env')) {
      return handler({ kind: 'booking', args: rest, options, wrapper });
    }
    if (wrapper.endsWith('jusgo-schedule-uat-env')) {
      return handler({ kind: 'schedule', args: rest, options, wrapper });
    }
    return { exitCode: 1, stdout: '', stderr: 'unknown wrapper' };
  };
  return { run, calls };
}

test('lossless JSON parsing preserves > 2^53 integer IDs as exact strings', () => {
  const raw = '{"id":' + PLAN_ID_RAW + ',"list":[{"id":' + ORDER_ID_RAW + '}],"n":1798646400000,"ok":true,"s":"id:' + PLAN_ID_RAW + '"}';
  const parsed = parseJsonLossless(raw);
  assert.equal(parsed.id, PLAN_ID_RAW);
  assert.equal(typeof parsed.id, 'string');
  assert.equal(parsed.list[0].id, ORDER_ID_RAW);
  assert.equal(parsed.n, 1798646400000);
  assert.equal(typeof parsed.n, 'number');
  assert.equal(parsed.s, 'id:' + PLAN_ID_RAW);
  // ordinary JSON output remains compatible
  assert.deepEqual(parseJsonLossless('[1,2,{"a":"b"}]'), [1, 2, { a: 'b' }]);
});

test('validateId rejects unsafe and malformed IDs while accepting decimal strings', () => {
  assert.equal(validateId(PLAN_ID_RAW, '计划 ID'), PLAN_ID_RAW);
  assert.equal(validateId(42, 'ID'), '42');
  for (const bad of ['', '0', '-1', 'abc', '1.2', '01', null, undefined, '1'.repeat(21)]) {
    assert.throws(() => validateId(bad, 'ID'), (error) => error instanceof EngineError && error.code === 'INVALID_ID');
  }
});

test('python discovery handles the Windows Store stub', async () => {
  // env override wins over everything; without it, Windows prefers the py launcher.
  assert.equal(detectPython({ env: {}, platform: 'win32' }), 'py');
  assert.equal(detectPython({ env: { JUSGO_SKILL_PYTHON: 'C:/Python311/python.exe' }, platform: 'win32' }), 'C:/Python311/python.exe');
  assert.deepEqual(pythonCandidates({ env: {}, platform: 'win32' }), ['py', 'python', 'python3']);
  // The Store stub prints "Python was not found" and exits non-zero: rejected.
  // A real launcher prints "Python 3.x.y": accepted.
  const outputs = [
    { exitCode: 9009, stdout: '', stderr: 'Python was not found; run without arguments to install from the Microsoft Store, or disable this shortcut from Settings > Apps > Advanced app settings > App execution aliases.' },
    { exitCode: 9009, stdout: '', stderr: 'Python was not found; run without arguments to install from the Microsoft Store, or disable this shortcut from Settings > Apps > Advanced app settings > App execution aliases.' },
    { exitCode: 0, stdout: 'Python 3.12.4\n', stderr: '' },
  ];
  const probed = [];
  const winner = await pickWindowsPython(['python3', 'python', 'py'], async (interpreter, args) => {
    probed.push(interpreter + ' ' + args.join(' '));
    return outputs[probed.length - 1];
  });
  assert.equal(winner, 'py');
  assert.deepEqual(probed, ['python3 --version', 'python --version', 'py --version']);
  // Nothing qualifies -> null, so the engine can report a clear actionable error.
  const none = await pickWindowsPython(['python3'], async () => ({ exitCode: 9009, stdout: '', stderr: 'Python was not found' }));
  assert.equal(none, null);
});

test('dashboard fans out real CLI shapes and keeps IDs lossless', async () => {
  const { run, calls } = makeFakeRun(({ kind, script, args }) => {
    if (kind === 'transport' && script === 'workflow.py' && args[0] === 'demand-counts') return ok('{"totalCount":6,"notArrangedCount":1,"partiallyArrangedCount":1,"fullyArrangedCount":4}');
    if (kind === 'transport' && script === 'workflow.py' && args[0] === 'plan-list') return ok('{"content":[{"id":' + PLAN_ID_RAW + ',"planNo":"P1","status":"CONFIRMED"}],"totalElements":1,"totalPages":1,"number":0,"numberOfElements":1}');
    if (kind === 'booking' && args[0] === 'order-statistics') return ok('{"success":true,"data":{"currentMonthOrderCount":6,"releasedTeu":24,"todayPendingWarningAlertCount":35}}');
    if (kind === 'booking' && args[0] === 'order-status-count') return ok('{"success":true,"data":{"totalCount":183,"exceptionCount":24,"inTransitCount":1}}');
    if (kind === 'booking' && args[0] === 'order-search') return ok('{"success":true,"data":{"content":[{"id":' + ORDER_ID_RAW + ',"orderNumber":"BK1","status":"DRAFT"}],"totalElements":1,"totalPages":1,"number":0}}');
    return fail(2, { error: 'UNEXPECTED', message: 'unexpected ' + kind + ' ' + JSON.stringify(args) });
  });
  const engine = createEngine({ python: 'py', env: {}, run });
  const data = await engine.dashboard();
  assert.equal(data.demandCounts.ok, true);
  assert.equal(data.demandCounts.data.totalCount, 6);
  assert.equal(data.recentPlans.ok, true);
  assert.equal(data.recentPlans.data.content[0].id, PLAN_ID_RAW);
  assert.equal(data.recentOrders.data.content[0].id, ORDER_ID_RAW);
  assert.equal(calls.length, 5);
  for (const call of calls) {
    assert.equal(call.python, 'py');
    assert.equal(call.options.cwd.startsWith(SKILLS_ROOT), true);
  }
});

test('plans and planDetail call workflow.py with validated page and exact ID', async () => {
  const { run, calls } = makeFakeRun(({ kind, script, args }) => {
    if (kind === 'transport' && args[0] === 'demand-counts') return ok('{"totalCount":6}');
    if (kind === 'transport' && args[0] === 'plan-list') return ok('{"content":[{"id":' + PLAN_ID_RAW + ',"planNo":"P1"}],"totalElements":1,"totalPages":1,"number":1,"numberOfElements":1}');
    if (kind === 'transport' && args[0] === 'plan-detail') return ok('{"id":' + PLAN_ID_RAW + ',"planNo":"P1","items":[{"itemId":"i1","cargoName":"测试货物"}],"segments":[{"segmentId":"s1","segmentSeq":1}]}');
    return fail(2, { error: 'UNEXPECTED', message: 'unexpected' });
  });
  const engine = createEngine({ python: 'py', env: {}, run });
  const list = await engine.plans({ page: 2 });
  assert.equal(list.page, 2);
  assert.equal(list.result.ok, true);
  assert.equal(list.result.data.content[0].id, PLAN_ID_RAW);
  assert.deepEqual(calls[0].args.slice(1), ['workflow.py', 'plan-list', '--page', '2']);
  const detail = await engine.planDetail({ id: list.result.data.content[0].id });
  assert.equal(detail.result.ok, true);
  assert.equal(detail.result.data.id, PLAN_ID_RAW);
  assert.equal(detail.result.data.items[0].itemId, 'i1');
  assert.deepEqual(calls[2].args.slice(1), ['workflow.py', 'plan-detail', PLAN_ID_RAW]);
  await assert.rejects(() => engine.plans({ page: 0 }), (e) => e instanceof EngineError && e.code === 'INVALID_PARAM');
  await assert.rejects(() => engine.planDetail({ id: '../bad' }), (e) => e instanceof EngineError && e.code === 'INVALID_ID');
});

test('bookings build exact argv arrays with filters and parse structured errors', async () => {
  const { run, calls } = makeFakeRun(({ kind, args }) => {
    if (kind === 'booking' && args[0] === 'order-search') return ok('{"success":true,"data":{"content":[{"id":' + ORDER_ID_RAW + ',"orderNumber":"BK1","status":"EXCEPTION"}],"totalElements":1,"totalPages":1,"number":0}}');
    if (kind === 'booking' && args[0] === 'order-detail') return fail(4, { success: false, error: 'BUSINESS_FAILURE', message: 'TRACKING_NOT_FOUND: 未找到订舱单' });
    return fail(2, { error: 'UNEXPECTED', message: 'unexpected' });
  });
  const engine = createEngine({ python: 'py', env: {}, run });
  const listed = await engine.bookings({ page: 3, size: 15, status: 'EXCEPTION', orderNumber: 'BK1' });
  assert.equal(listed.result.ok, true);
  assert.equal(listed.result.data.content[0].id, ORDER_ID_RAW);
  assert.deepEqual(calls[0].args.slice(1), ['order-search', '--page', '3', '--size', '15', '--status', 'EXCEPTION', '--order-number', 'BK1']);
  const failed = await engine.bookingDetail({ id: ORDER_ID_RAW });
  assert.equal(failed.result.ok, false);
  assert.equal(failed.result.exitCode, 4);
  assert.match(failed.result.message, /TRACKING_NOT_FOUND/);
  await assert.rejects(() => engine.bookings({ page: -1 }), (e) => e.code === 'INVALID_PARAM');
  await assert.rejects(() => engine.bookings({ size: 500 }), (e) => e.code === 'INVALID_PARAM');
});

test('tracking, alerts and exception views use progress/node endpoints with exact IDs', async () => {
  const { run, calls } = makeFakeRun(({ kind, args }) => {
    if (kind === 'booking' && args[0] === 'order-search') return ok('{"success":true,"data":{"content":[{"id":' + ORDER_ID_RAW + ',"orderNumber":"BK1","status":"DRAFT","shipmentId":null},{"id":6200000000000000001,"orderNumber":"BK2","status":"EXPORT_EXECUTION","shipmentId":' + SHIPMENT_ID_RAW + ',"alertTitle":"空箱返场预警","alertLevel":"WARNING"}],"totalElements":2,"totalPages":1,"number":0}}');
    if (kind === 'booking' && args[0] === 'progress-order') return ok('{"success":true,"data":{"bookingOrderId":' + SHIPMENT_ID_RAW + ',"orderNumber":"BK2","overallProgress":50,"status":"IN_PROGRESS","shipmentOverviews":[{"shipmentId":' + SHIPMENT_ID_RAW + ',"shipmentNumber":"BK2-01","nodeSummaries":[{"nodeCode":"DEPARTED","nodeName":"已离港","nodeStatus":"COMPLETED"}]}]}}');
    if (kind === 'booking' && args[0] === 'order-detail') return ok('{"success":true,"data":{"id":6200000000000000001,"orderNumber":"BK2","status":"EXPORT_EXECUTION","statusTimeline":[{"status":"DRAFT","occurredTime":1794797835264}],"shipmentId":' + SHIPMENT_ID_RAW + '}}');
    if (kind === 'booking' && args[0] === 'node-alerts') return ok('{"success":true,"data":{"shipmentNumber":"BK2-01","businessNodes":[{"nodeCode":"DEPARTED","nodeName":"已离港","nodeStatus":"AT_RISK"},{"nodeCode":"BOOKING_CONFIRM","nodeName":"订舱成功","nodeStatus":"COMPLETED"}]}}');
    if (kind === 'booking' && args[0] === 'order-status-count') return ok('{"success":true,"data":{"totalCount":183,"exceptionCount":24,"inTransitCount":1}}');
    if (kind === 'booking' && args[0] === 'order-statistics') return ok('{"success":true,"data":{"todayPendingWarningAlertCount":35}}');
    return fail(2, { error: 'UNEXPECTED', message: 'unexpected ' + kind + ' ' + JSON.stringify(args) });
  });
  const engine = createEngine({ python: 'py', env: {}, run });
  const list = await engine.trackingList({ page: 0, size: 20, orderNumber: 'BK' });
  assert.equal(list.result.ok, true);
  assert.equal(list.result.data.content[1].shipmentId, SHIPMENT_ID_RAW);
  assert.equal(typeof list.result.data.content[1].shipmentId, 'string');
  const progress = await engine.trackingOrder({ id: ORDER_ID_RAW });
  assert.equal(progress.result.ok, true);
  assert.equal(progress.result.data.overallProgress, 50);
  assert.deepEqual(calls.at(-1).args.slice(1), ['progress-order', '--booking-order-id', ORDER_ID_RAW]);
  const ex = await engine.exceptions();
  assert.equal(ex.statusCounts.ok, true);
  assert.equal(ex.candidates.ok, true);
  assert.equal(ex.candidates.data.content.length, 1);
  assert.equal(ex.candidates.data.content[0].orderNumber, 'BK2');
  const ed = await engine.exceptionDetail({ id: '6200000000000000001' });
  assert.equal(ed.detail.ok, true);
  assert.equal(ed.alertNodes.ok, true);
  assert.equal(ed.alertNodes.data.businessNodes.length, 2);
  const alertCall = calls.find((c) => c.args[1] === 'node-alerts');
  assert.ok(alertCall, 'expected a node-alerts call');
  assert.deepEqual(alertCall.args.slice(1), ['node-alerts', '--booking-order-id', '6200000000000000001']);
});

test('schedule search and detail validate parameters, build argv and unwrap CLI data', async () => {
  const { run, calls } = makeFakeRun(({ kind, args }) => {
    if (kind === 'schedule' && args[0] === 'search') return ok('{"success":true,"data":{"content":[{"solutionCode":"SC1","vessel":"EVER LOVELY","voyage":"1254-071E"}],"totalElements":45,"totalPages":5,"number":0}}');
    if (kind === 'schedule' && args[0] === 'detail') return ok('{"success":true,"data":{"solutionCode":"SC1","vessel":"EVER LOVELY","voyage":"1254-071E","transits":[]}}');
    return fail(2, { error: 'UNEXPECTED', message: 'unexpected' });
  });
  const engine = createEngine({ python: 'py', env: {}, run });
  const search = await engine.scheduleSearch({ pol: 'cnsha', pod: 'uslax', etd: '2027-01-05', weeksOut: 2, transit: 'direct', carrier: 'eglv', page: 1, size: 10, sort: 'etd,asc' });
  assert.equal(search.result.ok, true);
  assert.equal(search.result.data.totalElements, 45);
  assert.deepEqual(calls[0].args.slice(1), ['search', '--pol', 'CNSHA', '--pod', 'USLAX', '--etd', '2027-01-05', '--weeks-out', '2', '--transit', 'direct', '--carrier', 'EGLV', '--page', '1', '--size', '10', '--sort', 'etd,asc']);
  const detail = await engine.scheduleDetail({ solutionCode: 'SC1' });
  assert.equal(detail.result.ok, true);
  assert.equal(detail.result.data.vessel, 'EVER LOVELY');
  assert.deepEqual(calls[1].args.slice(1), ['detail', '--solution-code', 'SC1']);
  await assert.rejects(() => engine.scheduleSearch({ pol: 'SHA', pod: 'USLAX' }), (e) => e instanceof EngineError && e.code === 'INVALID_PARAM');
  await assert.rejects(() => engine.scheduleSearch({ pol: 'CNSHA', pod: 'USLAX', etd: '2027/01/05' }), (e) => e.code === 'INVALID_PARAM');
  await assert.rejects(() => engine.scheduleSearch({ pol: 'CNSHA', pod: 'USLAX', weeksOut: 9 }), (e) => e.code === 'INVALID_PARAM');
  await assert.rejects(() => engine.scheduleSearch({ pol: 'CNSHA', pod: 'USLAX', transit: 'bad' }), (e) => e.code === 'INVALID_PARAM');
  await assert.rejects(() => engine.scheduleDetail({ solutionCode: '../../etc' }), (e) => e.code === 'INVALID_PARAM');
});

test('timeout and missing engine conditions are reported, not thrown as raw crashes', async () => {
  const engineTimeout = createEngine({ python: 'py', env: {}, run: async () => ({ exitCode: null, timedOut: true, stdout: '', stderr: '' }) });
  const timed = await engineTimeout.bookings({});
  assert.equal(timed.result.ok, false);
  assert.equal(timed.result.code, 'TIMEOUT');
  assert.match(timed.result.message, /超时/);
  const engineBad = createEngine({ root: '/nonexistent-root', python: 'py', env: {}, run: async () => ok('{}') });
  // status only reads local files; data call returns ENGINE_MISSING rather than throwing
  const bad = await engineBad.bookings({});
  assert.equal(bad.result.ok, false);
  assert.equal(bad.result.code, 'ENGINE_MISSING');
});

test('systemStatus detects credentials without exposing secret values', () => {
  const home = mkdtempSync(join(tmpdir(), 'jusgo-ocean-tms-test-'));
  try {
    mkdirSync(join(home, '.dsh'), { recursive: true });
    mkdirSync(join(home, '.config', 'juslink-4pl-uat'), { recursive: true });
    writeFileSync(join(home, '.dsh', '.credentials.yaml'), 'version: 1\nrefs:\n  JUSGO_BOOKING_UAT_TOKEN: booking-secret\n  JUSGO_SCHEDULE_UAT_TOKEN: schedule-secret\n');
    writeFileSync(join(home, '.config', 'juslink-4pl-uat', 'token'), 'transport-secret\n', { mode: 0o600 });
    const status = systemStatus({ env: {}, home, root: PLUGIN_ROOT });
    assert.equal(status.transport.configured, true);
    assert.equal(status.booking.configured, true);
    assert.equal(status.schedule.configured, true);
    assert.equal(status.sky.configured, false);
    const serialized = JSON.stringify(status);
    assert.equal(serialized.includes('transport-secret'), false);
    assert.equal(serialized.includes('booking-secret'), false);
    assert.equal(serialized.includes('schedule-secret'), false);
    const envStatus = systemStatus({ env: { JUSDA_ICHIAN_API_KEY: 'sky-secret' }, home, root: PLUGIN_ROOT });
    assert.equal(envStatus.sky.configured, true);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('sky key rotates through the DSH credential store without exposure', async () => {
  const home = mkdtempSync(join(tmpdir(), 'jusgo-ocean-tms-test-'));
  try {
    mkdirSync(join(home, '.dsh'), { recursive: true });
    writeFileSync(join(home, '.dsh', '.credentials.yaml'), 'version: 1\nrefs:\n  JUSDA_ICHIAN_API_KEY: sky-store-secret\n');
    const status = systemStatus({ env: {}, home, root: PLUGIN_ROOT });
    assert.equal(status.sky.configured, true);
    assert.equal(status.sky.source, 'credential-store');
    const serialized = JSON.stringify(status);
    assert.equal(serialized.includes('sky-store-secret'), false);
    const calls = [];
    const engine = createEngine({
      python: 'py', env: {}, home, root: PLUGIN_ROOT,
      run: async () => fail(2, { error: 'UNEXPECTED' }),
      fetchImpl: async (url, options) => { calls.push({ url, options }); return { ok: true, status: 200, text: async () => '{}' }; },
    });
    await engine.skySubscriptions({});
    assert.equal(calls.length, 1);
    assert.equal(calls[0].options.headers.Authorization, 'Bearer sky-store-secret');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('sky subscriptions call the fixed UAT gateway with lossless IDs and safe headers', async () => {
  const calls = [];
  const raw = '{"success":true,"data":{"content":[{"id":6095214108161732609,"displayNo":"181AY26C0750501J1","subscriptionNoType":"BOOKING_NO","carrierCode":"MEDU","carrierName":"地中海航运","dataReceivingStatus":"SUCCEED","polFiveCode":"CNYTN","podFiveCode":"HNPCR","milestoneName":"还空箱","eventDesc":"Empty Returned","eventTime":{"time":1789624800000,"timeStr":null,"zone":"UTC-6"}}],"totalElements":1,"totalPages":1,"number":0,"size":10}}';
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, text: async () => raw };
  };
  const engine = createEngine({ python: 'py', env: { JUSDA_ICHIAN_API_KEY: 'sky-test-secret' }, run: async () => fail(2, { error: 'UNEXPECTED' }), fetchImpl });
  const data = await engine.skySubscriptions({ page: 0, size: 10, billNo: '181AY26C0750501J1', containerNo: 'MTSU9646711', quickFilter: 'EXCEPTION' });
  assert.equal(data.result.ok, true);
  assert.equal(data.result.data.content[0].id, '6095214108161732609');
  assert.equal(typeof data.result.data.content[0].id, 'string');
  assert.equal(calls.length, 1);
  const skyConfig = JSON.parse(readFileSync(join(SKILLS_ROOT, 'jusda-ichian-platform', 'references', 'platform-connection.json'), 'utf8'));
  assert.equal(skyConfig.environment, 'uat');
  assert.equal(skyConfig.environments.uat.gateway_base, 'https://uat.jusda.ai/api/');
  assert.equal(calls[0].url, 'https://uat.jusda.ai/api/sky-vigil-service/sea-subscription-record/page-search?page=0&size=10&sort=audit.createdTime%2Cdesc');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.redirect, 'error');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer sky-test-secret');
  assert.equal(calls[0].options.headers.clientId, 'sky_vigil');
  assert.equal(calls[0].options.headers.Accept, 'application/json');
  assert.equal(calls[0].options.headers['Accept-Language'], 'zh-CN');
  assert.deepEqual(JSON.parse(calls[0].options.body), { billNoEq: '181AY26C0750501J1', containerNoIn: ['MTSU9646711'], quickFilterIn: ['EXCEPTION'] });
  const serialized = JSON.stringify(data);
  assert.equal(serialized.includes('sky-test-secret'), false);
  await assert.rejects(() => engine.skySubscriptions({ quickFilter: 'NOT_ALLOWED' }), (e) => e instanceof EngineError && e.code === 'INVALID_PARAM');
  await assert.rejects(() => engine.skySubscriptions({ size: 500 }), (e) => e.code === 'INVALID_PARAM');
});

test('sky subscription detail reads V1/containers/warnings/track/arrival with exact Long ID', async () => {
  const subId = '6095214108161732609';
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    let body = '{"success":true,"data":{}}';
    if (url.endsWith('/containers')) body = '{"success":true,"data":{"containers":[{"containerNo":"MTSU9646711","events":[]}]}}';
    if (url.endsWith('/warning-history')) body = '{"success":true,"data":{"warnings":[]}}';
    if (url.endsWith('/track-detail')) body = '{"success":true,"data":{"ports":[],"voyageSegments":[],"milestones":[]}}';
    if (url.endsWith('/destination-arrival-analysis')) body = '{"success":true,"data":{"arrivalStatus":"UNKNOWN"}}';
    if (url.endsWith('/sea-subscription-record/' + subId)) body = '{"success":true,"data":{"id":' + subId + ',"displayNo":"181AY26C0750501J1","vessel":"MSC OLIVIA","voyage":"UX627A"}}';
    return { ok: true, status: 200, text: async () => body };
  };
  const engine = createEngine({ python: 'py', env: { JUSDA_ICHIAN_API_KEY: 'sky-test-secret' }, run: async () => fail(2, { error: 'UNEXPECTED' }), fetchImpl });
  const data = await engine.skySubscriptionDetail({ id: subId });
  assert.equal(calls.length, 5);
  for (const call of calls) {
    assert.equal(call.url.startsWith('https://uat.jusda.ai/api/sky-vigil-service/sea-subscription-record/'), true);
    assert.equal(call.url.includes(subId), true);
    assert.equal(call.options.method, 'GET');
    assert.equal(call.options.body, undefined);
  }
  const paths = calls.map((c) => c.url.replace('https://uat.jusda.ai/api/sky-vigil-service', '')).sort();
  assert.deepEqual(paths, [
    '/sea-subscription-record/' + subId,
    '/sea-subscription-record/' + subId + '/containers',
    '/sea-subscription-record/' + subId + '/destination-arrival-analysis',
    '/sea-subscription-record/' + subId + '/track-detail',
    '/sea-subscription-record/' + subId + '/warning-history',
  ].sort());
  assert.equal(data.detail.ok, true);
  assert.equal(data.detail.data.id, subId);
  assert.equal(data.containers.ok, true);
  assert.equal(data.warnings.ok, true);
  assert.equal(data.trackDetail.ok, true);
  assert.equal(data.arrival.ok, true);
  await assert.rejects(() => engine.skySubscriptionDetail({ id: '../../etc' }), (e) => e.code === 'INVALID_ID');
});

test('sky missing key, HTTP 401 and business failures are reported without leaking secrets', async () => {
  const home = tempHome();
  try {
    let called = 0;
    const noKeyEngine = createEngine({
      python: 'py', env: {}, home,
      run: async () => fail(2, { error: 'UNEXPECTED' }),
      fetchImpl: async () => { called += 1; return { ok: true, status: 200, text: async () => '{}' }; },
    });
    const missing = await noKeyEngine.skySubscriptions({});
    assert.equal(missing.result.ok, false);
    assert.equal(missing.result.code, 'SKY_KEY_MISSING');
    assert.equal(called, 0);

    const businessEngine = createEngine({
      python: 'py', env: { JUSDA_ICHIAN_API_KEY: 'secret-x' },
      run: async () => fail(2, { error: 'UNEXPECTED' }),
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => '{"success":false,"errorCode":"SUBSCRIPTION_RECORD_IS_NOT_EXIST","message":"订阅不存在"}' }),
    });
    const biz = await businessEngine.skySubscriptions({});
    assert.equal(biz.result.ok, false);
    assert.equal(biz.result.code, 'SUBSCRIPTION_RECORD_IS_NOT_EXIST');
    assert.match(biz.result.message, /订阅不存在/);
    assert.equal(JSON.stringify(biz).includes('secret-x'), false);

    const authEngine = createEngine({
      python: 'py', env: { JUSDA_ICHIAN_API_KEY: 'secret-x' },
      run: async () => fail(2, { error: 'UNEXPECTED' }),
      fetchImpl: async () => ({ ok: false, status: 401, text: async () => '{"success":false,"message":"unauthorized"}' }),
    });
    const auth = await authEngine.skySubscriptions({});
    assert.equal(auth.result.ok, false);
    assert.equal(auth.result.code, 'SKY_AUTH_FAILED');
    assert.match(auth.result.message, /401/);
    assert.equal(JSON.stringify(auth).includes('secret-x'), false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('manifest, display resources and embedded engine skills are complete', () => {
  const pkg = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@juslink/jusgo-ocean-tms');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh.client.platform, 'web');
  assert.match(pkg.engines.dsh, /0\.4\.0-rc\.2/);
  for (const file of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'README.md', 'locale/zh.json', 'locale/en.json']) {
    assert.ok(existsSync(join(PLUGIN_ROOT, file)), 'missing ' + file);
  }
  for (const wrapper of [
    'juslink-4pl-transport-plan/scripts/juslink-4pl-env',
    'jusgo-booking-uat/scripts/jusgo-booking-uat-env',
    'jusgo-schedule-uat/scripts/jusgo-schedule-uat-env',
  ]) {
    assert.ok(existsSync(join(SKILLS_ROOT, wrapper)), 'missing engine wrapper ' + wrapper);
  }
  const scheduleConfig = JSON.parse(readFileSync(join(SKILLS_ROOT, 'jusgo-schedule-uat', 'references', 'platform-connection.json'), 'utf8'));
  assert.equal(scheduleConfig.environment, 'uat');
  assert.equal(scheduleConfig.environments.uat.gateway_base, 'https://uat.jusda.cloud/api/');
  assert.equal(scheduleConfig.token_environment_variable, 'JUSGO_SCHEDULE_UAT_TOKEN');
  assert.equal(existsSync(join(SKILLS_ROOT, 'jusgo-schedule')), false);
  for (const locale of ['zh', 'en']) {
    const messages = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'locale', locale + '.json'), 'utf8'));
    assert.ok(messages.meta.title.length > 2);
    assert.ok(messages.meta.description.length > 50);
  }
  const client = readFileSync(join(PLUGIN_ROOT, 'client.js'), 'utf8');
  assert.ok(client.includes("id: '@juslink/jusgo-ocean-tms'"));
  assert.ok(client.includes('jusgo-ocean-tms'));
  assert.ok(client.includes('工作台'));
  for (const label of ['运输计划', '订舱协同', '在途跟踪', '船期查询', '异常中心', '天眼数据', '订舱进度']) assert.ok(client.includes(label), 'client missing ' + label);
  assert.ok(client.includes("'remote', 'remote:credentials'"), 'client must inject the remote credentials namespace');
  assert.ok(client.includes('remote.credentials.describe'), 'client must read credential metadata via the seam');
  assert.ok(client.includes('ctx.remote.credentials.set'), 'client must write keys via the seam');
  assert.ok(client.includes('ctx.remote.credentials.unset'), 'client must clear stored values via the seam');
  assert.ok(client.includes("type: 'password'"), 'key inputs must not echo values');
  assert.ok(client.includes('配置授权 Key'), 'client must expose the authorization manager');
  assert.ok(client.includes('通用授权'), 'client must expose the generic authorization entry');
  assert.ok(client.includes("'授权 Key'"), 'authorization entry must be collapsed into the topbar');
  assert.ok(client.includes('otms-chip-dot'), 'topbar entry must show a configured/missing dot');
  for (const ref of ['JUSLINK_4PL_UAT_TOKEN', 'JUSGO_BOOKING_UAT_TOKEN', 'JUSGO_SCHEDULE_UAT_TOKEN', 'JUSDA_ICHIAN_API_KEY']) {
    assert.ok(client.includes(ref), 'client missing credential ref ' + ref);
  }
  assert.ok(client.includes('sky_subscriptions'));
  assert.ok(client.includes('sky_subscription_detail'));
  assert.ok(client.includes("'data-page': tab"));
  assert.ok(client.includes('--otms-page-accent'));
  assert.ok(client.includes('--otms-accent: #0071e3'));
  assert.ok(client.includes('--otms-kpi-color'));
  assert.ok(client.includes('backdrop-filter: blur(14px)'));
  assert.equal(client.includes('参考 JusBuddy 的工作台入口'), false);
  assert.equal(client.includes('本版六个页面为实时只读数据视图'), false);
  assert.equal(client.includes('写入类流程请在对话中按 Skill'), false);
  assert.ok(client.includes("h('h2', null, '想查什么？')"));
  assert.ok(client.includes("'AI 助手'"));
  assert.ok(client.includes('function SparkleIcon'));
  assert.ok(client.includes('otms-ai-badge'));
  assert.ok(client.includes('otms-composer-spark'));
  assert.ok(client.includes('border: 1.5px solid color-mix(in srgb, var(--otms-accent) 44%, var(--otms-line))'));
  assert.ok(client.includes('min-height: 56px'));
  assert.ok(client.includes('min-height: 46px'));
  assert.ok(client.includes('box-shadow: 0 6px 16px color-mix(in srgb, var(--otms-accent) 30%, transparent)'));
});
