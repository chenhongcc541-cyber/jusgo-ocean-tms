import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = resolve(HERE, '..');
export const SKILLS_ROOT = join(PLUGIN_ROOT, 'engine', 'skills');
export const PLUGIN_ID = 'jusgo-ocean-tms';
export const PLUGIN_PACKAGE = '@juslink/jusgo-ocean-tms';
export const PLUGIN_VERSION = '0.2.0';
export const PLUGIN_TITLE = 'JusGo 国际海运 TMS';

const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 60000;

export class EngineError extends Error {
  constructor(message, code = 'ENGINE_ERROR') {
    super(message);
    this.name = 'EngineError';
    this.code = code;
  }
}

/** Parse JSON while converting integers beyond Number.MAX_SAFE_INTEGER into strings so IDs stay lossless. */
export function parseJsonLossless(text) {
  if (typeof text !== 'string') throw new Error('JSON input must be a string');
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      let j = i;
      if (text[j] === '-') j += 1;
      while (j < text.length && text[j] >= '0' && text[j] <= '9') j += 1;
      let isInteger = true;
      if (j < text.length && (text[j] === '.' || text[j] === 'e' || text[j] === 'E')) {
        isInteger = false;
        while (j < text.length && /[0-9+\-.eE]/.test(text[j])) j += 1;
      }
      const token = text.slice(i, j);
      const digits = token.startsWith('-') ? token.slice(1) : token;
      if (isInteger && digits.length > 15) out += '"' + token + '"';
      else out += token;
      i = j - 1;
      continue;
    }
    out += ch;
  }
  return JSON.parse(out);
}

/** Ordered Python interpreter candidates: env overrides, platform-specific paths/names. */
export function pythonCandidates({ env = process.env, platform = process.platform } = {}) {
  const list = [env.JUSGO_SKILL_PYTHON, env.JUSGO_TMS_PYTHON]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter(Boolean);
  if (platform === 'win32') {
    // The Microsoft Store `python3` alias is a stub; the py launcher from python.org comes first.
    list.push('py', 'python', 'python3');
  } else {
    list.push(
      '/Library/Frameworks/Python.framework/Versions/3.11/bin/python3',
      '/opt/homebrew/bin/python3',
      '/usr/local/bin/python3',
      '/usr/bin/python3',
    );
  }
  return list;
}

export function detectPython({ env = process.env, platform = process.platform } = {}) {
  const explicit = [env.JUSGO_SKILL_PYTHON, env.JUSGO_TMS_PYTHON]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter(Boolean);
  if (explicit.length) return explicit[0];
  const candidates = pythonCandidates({ env, platform });
  const onDisk = candidates.find((candidate) => /[\\/]/.test(candidate) && existsSync(candidate));
  if (onDisk) return onDisk;
  return candidates.find((candidate) => !/[\\/]/.test(candidate)) || 'python3';
}

/**
 * Probe candidates by executing `--version` and keep the first real Python 3.
 * Rejects the Microsoft Store alias, whose stub prints "Python was not found"
 * and exits non-zero. Returns null when nothing qualifies.
 */
export async function pickWindowsPython(candidates, run, timeoutMs = 15000) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const result = await run(candidate, ['--version'], { timeoutMs });
    const text = String((result && result.stdout) || '') + String((result && result.stderr) || '');
    if (result && !result.timedOut && !result.spawnError && result.exitCode === 0 && /Python\s3\./.test(text)) {
      return candidate;
    }
  }
  return null;
}

export function readCredentialRefs({ env = process.env, home = homedir() } = {}) {
  const dshHome = env.DSH_HOME || join(home, '.dsh');
  const path = join(dshHome, '.credentials.yaml');
  const refs = new Map();
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return refs;
  }
  let inRefs = false;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (!line.startsWith(' ') && !line.startsWith('\t')) {
      inRefs = line.trim() === 'refs:';
      continue;
    }
    if (!inRefs) continue;
    const m = /^\s+([A-Za-z0-9_.-]+):\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    if (value) refs.set(m[1], value);
  }
  return refs;
}

function nonEmptyFile(path) {
  try {
    if (!statSync(path).isFile()) return false;
    return readFileSync(path, 'utf8').trim().length > 0;
  } catch {
    return false;
  }
}

function skillFileKey(path) {
  try {
    const text = readFileSync(path, 'utf8');
    const m = /^[ \t]*JUSDA_ICHIAN_API_KEY[ \t]*=[ \t]*([^\r\n]*)/m.exec(text);
    return Boolean(m && m[1].trim());
  } catch {
    return false;
  }
}

/** Resolve the Tianyan API key without exposing it. Environment, then the DSH credential store, then Skill files. */
export function readSkyKey({ env = process.env, home = homedir(), root = PLUGIN_ROOT } = {}) {
  const fromEnv = (env.JUSDA_ICHIAN_API_KEY || '').trim();
  if (fromEnv) return { key: fromEnv, source: 'env' };
  const storedRefs = readCredentialRefs({ env, home });
  const fromStore = (storedRefs.get('JUSDA_ICHIAN_API_KEY') || '').trim();
  if (fromStore) return { key: fromStore, source: 'credential-store' };
  const dshHome = env.DSH_HOME || join(home, '.dsh');
  const candidates = [
    ['user-skill-file', join(dshHome, 'skills', 'jusda-ichian-platform', 'SKILL.md')],
    ['bundled-skill-file', join(root, 'engine', 'skills', 'jusda-ichian-platform', 'SKILL.md')],
  ];
  for (const [source, path] of candidates) {
    try {
      const text = readFileSync(path, 'utf8');
      const m = /^[ \t]*JUSDA_ICHIAN_API_KEY[ \t]*=[ \t]*([^\r\n]*)/m.exec(text);
      let value = m ? m[1].trim() : '';
      if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) value = value.slice(1, -1);
      if (value) return { key: value, source };
    } catch {}
  }
  return null;
}

export function readSkyConfig(root = PLUGIN_ROOT) {
  const path = join(root, 'engine', 'skills', 'jusda-ichian-platform', 'references', 'platform-connection.json');
  const config = JSON.parse(readFileSync(path, 'utf8'));
  const environment = typeof config.environment === 'string' ? config.environment : 'prod';
  const envConfig = config.environments && config.environments[environment];
  const gatewayBase = envConfig && typeof envConfig.gateway_base === 'string' ? envConfig.gateway_base.trim() : '';
  const service = config.services && typeof config.services.VIGIL_BASE === 'string' ? config.services.VIGIL_BASE.trim() : '';
  if (!/^https:\/\//.test(gatewayBase) || !service || /[\/?#]/.test(service)) {
    throw new EngineError('天眼连接配置无效：缺少可信 HTTPS 网关或服务名。', 'SKY_CONFIG_INVALID');
  }
  return {
    environment,
    gatewayBase,
    service,
    header: config.api_key_header || 'Authorization',
    prefix: config.api_key_prefix || 'Bearer ',
    clientId: 'sky_vigil',
  };
}

export function systemStatus({ env = process.env, home = homedir(), root = PLUGIN_ROOT } = {}) {
  const refs = readCredentialRefs({ env, home });
  const transportEnv = Boolean((env.JUSLINK_4PL_UAT_TOKEN || '').trim());
  const transportRef = refs.has('JUSLINK_4PL_UAT_TOKEN');
  const xdg = env.XDG_CONFIG_HOME ? join(env.XDG_CONFIG_HOME, 'juslink-4pl-uat', 'token') : null;
  const transportFile = Boolean((xdg && nonEmptyFile(xdg)) || nonEmptyFile(join(home, '.config', 'juslink-4pl-uat', 'token')));
  const booking = Boolean((env.JUSGO_BOOKING_UAT_TOKEN || '').trim()) || refs.has('JUSGO_BOOKING_UAT_TOKEN');
  const schedule = Boolean((env.JUSGO_SCHEDULE_UAT_TOKEN || '').trim()) || refs.has('JUSGO_SCHEDULE_UAT_TOKEN');
  const dshHome = env.DSH_HOME || join(home, '.dsh');
  const skyKey = readSkyKey({ env, home, root });
  return {
    python: detectPython({ env }),
    transport: { configured: transportEnv || transportRef || transportFile, source: transportEnv ? 'env' : transportRef ? 'dsh-credential-store' : transportFile ? 'protected-file' : 'missing' },
    booking: { configured: booking, source: booking ? 'env-or-store' : 'missing' },
    schedule: { configured: schedule, source: schedule ? 'env-or-store' : 'missing' },
    sky: { configured: Boolean(skyKey), source: skyKey ? skyKey.source : 'missing' },
  };
}

export function validateId(value, label = 'ID') {
  const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== 'string' || !/^[1-9][0-9]{0,19}$/.test(text)) {
    throw new EngineError(label + ' 必须是正整数 ID。', 'INVALID_ID');
  }
  return text;
}

function integerInRange(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new EngineError(label + ' 必须是 ' + min + ' 到 ' + max + ' 之间的整数。', 'INVALID_PARAM');
  }
  return value;
}

function optionalText(value, max, label) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') throw new EngineError(label + ' 必须是文本。', 'INVALID_PARAM');
  const text = value.trim();
  if (text.length > max || /[\u0000-\u001f]/.test(text)) throw new EngineError(label + ' 格式无效。', 'INVALID_PARAM');
  return text;
}

function runProcess(python, args, { cwd, timeoutMs = DEFAULT_TIMEOUT_MS, env = process.env } = {}) {
  return new Promise((resolvePromise) => {
    let stdout = '';
    let stderr = '';
    let bytes = 0;
    let settled = false;
    let overflow = false;
    let timer;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolvePromise(payload);
    };
    let child;
    try {
      child = spawn(python, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      finish({ exitCode: null, stdout: '', stderr: '', spawnError: String(error?.message || error) });
      return;
    }
    const collect = (target) => (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_OUTPUT_BYTES) {
        overflow = true;
        try { child.kill('SIGKILL'); } catch {}
        return;
      }
      if (target === 'out') stdout += chunk.toString('utf8');
      else stderr += chunk.toString('utf8');
    };
    child.stdout.on('data', collect('out'));
    child.stderr.on('data', collect('err'));
    child.on('error', (error) => finish({ exitCode: null, stdout, stderr, spawnError: String(error?.message || error) }));
    child.on('close', (code, signal) => finish({ exitCode: code, signal, stdout, stderr, overflow }));
    timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      finish({ exitCode: null, stdout, stderr, timedOut: true });
    }, timeoutMs);
  });
}

function parseMaybe(text) {
  if (typeof text !== 'string' || !text.trim()) return undefined;
  try {
    return parseJsonLossless(text);
  } catch {
    return undefined;
  }
}

function normalizeRun(run, meta) {
  if (run.timedOut) return { ok: false, code: 'TIMEOUT', message: '查询超时，请稍后重试。' };
  if (run.spawnError) return { ok: false, code: 'UNAVAILABLE', message: '无法启动 Python 或 Skill 脚本：' + run.spawnError };
  if (run.overflow) return { ok: false, code: 'OUTPUT_TOO_LARGE', message: '查询结果超过 8 MB 已中止，请缩小查询范围。' };
  const parsedOut = parseMaybe(run.stdout);
  const parsedErr = parseMaybe(run.stderr);
  if (run.exitCode !== 0) {
    let message = '查询失败（退出码 ' + run.exitCode + '）。';
    if (parsedErr && typeof parsedErr === 'object') {
      const raw = parsedErr.message || parsedErr.error || parsedErr.errorCode || '';
      message = String(raw || message);
      if (parsedErr.error && !String(raw).includes(parsedErr.error)) message = parsedErr.error + '：' + message;
    } else if (run.stderr.trim()) {
      message = run.stderr.trim().slice(0, 500);
    }
    return { ok: false, code: (parsedErr && (parsedErr.errorCode || parsedErr.error)) || 'CLI_ERROR', exitCode: run.exitCode, message, detail: parsedErr || undefined };
  }
  if (parsedOut === undefined) {
    return { ok: false, code: 'INVALID_OUTPUT', message: 'Skill CLI 返回了无法解析的输出。', raw: (run.stdout || '').slice(0, 500) };
  }
  if (parsedOut && typeof parsedOut === 'object' && parsedOut.success === false) {
    return { ok: false, code: parsedOut.errorCode || parsedOut.error || 'BUSINESS_FAILURE', message: parsedOut.message || parsedOut.error || '业务查询失败。', detail: parsedOut };
  }
  const data = parsedOut && typeof parsedOut === 'object' && parsedOut.success === true && Object.prototype.hasOwnProperty.call(parsedOut, 'data') ? parsedOut.data : parsedOut;
  return { ok: true, data, meta };
}

export function createEngine({ root = PLUGIN_ROOT, python = detectPython(), env = process.env, run = runProcess, home = homedir(), fetchImpl = globalThis.fetch } = {}) {
  const skillsRoot = join(root, 'engine', 'skills');
  const WINDOWS = process.platform === 'win32';
  let resolvedPython = null;
  let pythonProbeFailedAt = 0;

  // On Windows the default interpreter name can hit the Microsoft Store stub,
  // so probe candidates once and cache the first real Python 3. Other platforms
  // keep the previous behavior (no probe, no extra CLI calls).
  async function pythonFor() {
    if (!WINDOWS || resolvedPython) return resolvedPython || python;
    if (pythonProbeFailedAt && Date.now() - pythonProbeFailedAt < 60000) return null;
    const candidates = [];
    const seen = new Set();
    for (const candidate of [python, ...pythonCandidates({ env })]) {
      if (candidate && !seen.has(candidate)) {
        seen.add(candidate);
        candidates.push(candidate);
      }
    }
    const winner = await pickWindowsPython(candidates, run);
    if (winner) {
      resolvedPython = winner;
      return winner;
    }
    pythonProbeFailedAt = Date.now();
    return null;
  }

  async function call(kind, args) {
    const map = {
      transport: { cwd: join(skillsRoot, 'juslink-4pl-transport-plan'), wrapper: 'scripts/juslink-4pl-env' },
      booking: { cwd: join(skillsRoot, 'jusgo-booking-uat'), wrapper: 'scripts/jusgo-booking-uat-env' },
      schedule: { cwd: join(skillsRoot, 'jusgo-schedule-uat'), wrapper: 'scripts/jusgo-schedule-uat-env' },
    };
    const target = map[kind];
    if (!target) throw new EngineError('未知的数据引擎：' + kind);
    const wrapper = join(target.cwd, target.wrapper);
    if (!existsSync(wrapper)) return { ok: false, code: 'ENGINE_MISSING', message: '插件内嵌 Skill 引擎缺失：' + wrapper };
    const interpreter = await pythonFor();
    if (!interpreter) {
      return {
        ok: false,
        code: 'PYTHON_NOT_FOUND',
        message: '未找到可用的 Python 3。请在 Windows 安装 Python 3.9+（python.org 安装包，勾选 py 启动器），或设置环境变量 JUSGO_SKILL_PYTHON 指向 python.exe；稍后重试即可，无需重启 DSH。',
      };
    }
    const result = await run(interpreter, [wrapper, ...args], { cwd: target.cwd, env });
    return normalizeRun(result, { kind, args });
  }

  const transportWorkflow = (args) => call('transport', ['workflow.py', ...args]);
  const booking = (args) => call('booking', args);
  const schedule = (args) => call('schedule', args);

  async function skyRequest(path, { method = 'GET', body, query, timeoutMs = 30000 } = {}) {
    const keyInfo = readSkyKey({ env, home, root });
    if (!keyInfo) {
      return {
        ok: false,
        code: 'SKY_KEY_MISSING',
        message: '未配置天眼 API Key（JUSDA_ICHIAN_API_KEY）：请在已安装的天眼 SKILL.md 中填写，或通过环境变量提供后再试。',
      };
    }
    let config;
    try {
      config = readSkyConfig(root);
    } catch (error) {
      return { ok: false, code: error.code || 'SKY_CONFIG_INVALID', message: error.message || '天眼连接配置无效。' };
    }
    let url = config.gatewayBase.replace(/\/+$/, '') + '/' + config.service + (path.startsWith('/') ? path : '/' + path);
    if (query && Object.keys(query).length) url += '?' + new URLSearchParams(query).toString();
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Language': 'zh-CN', clientId: config.clientId };
    headers[config.header] = config.prefix + keyInfo.key;
    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timeoutLike = error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      return {
        ok: false,
        code: timeoutLike ? 'SKY_TIMEOUT' : 'SKY_NETWORK',
        message: timeoutLike ? '天眼查询超时，请稍后重试。' : '天眼网络连接失败或超时，请检查本机网络与网关配置。',
      };
    }
    let text = '';
    try {
      text = await response.text();
    } catch {
      return { ok: false, code: 'SKY_INVALID_OUTPUT', message: '无法读取天眼响应。' };
    }
    const parsed = parseMaybe(text);
    if (!response.ok) {
      if (response.status === 401) {
        return { ok: false, code: 'SKY_AUTH_FAILED', status: 401, message: '天眼身份认证失败（HTTP 401）：请核对 JUSDA_ICHIAN_API_KEY 是否为有效的 UAT 环境 Key。' };
      }
      if (response.status === 403) {
        return { ok: false, code: 'SKY_FORBIDDEN', status: 403, message: '天眼接口权限不足（HTTP 403）：请核对当前账号/租户的海运订阅权限。' };
      }
      const detail = parsed && typeof parsed === 'object' ? parsed.message || parsed.errorMsg || parsed.errorCode || parsed.error : '';
      return {
        ok: false,
        code: 'SKY_HTTP_' + response.status,
        status: response.status,
        message: '天眼查询失败（HTTP ' + response.status + '）' + (detail ? '：' + String(detail).slice(0, 300) : '。'),
      };
    }
    if (parsed === undefined) return { ok: false, code: 'SKY_INVALID_OUTPUT', message: '天眼返回了无法解析的响应。' };
    if (parsed && typeof parsed === 'object' && parsed.success === false) {
      const code = parsed.errorCode || parsed.code || parsed.error || 'BUSINESS_FAILURE';
      const message = parsed.message || parsed.errorMsg || code;
      return { ok: false, code: String(code), message: String(message) };
    }
    const data = parsed && typeof parsed === 'object' && parsed.success === true && Object.prototype.hasOwnProperty.call(parsed, 'data') ? parsed.data : parsed;
    return { ok: true, data, environment: config.environment };
  }

  async function dashboard() {
    const [demandCounts, bookingStats, bookingStatusCounts, recentPlans, recentOrders] = await Promise.all([
      transportWorkflow(['demand-counts']),
      booking(['order-statistics']),
      booking(['order-status-count']),
      transportWorkflow(['plan-list', '--page', '1']),
      booking(['order-search', '--page', '0', '--size', '5']),
    ]);
    return {
      generatedAt: new Date().toISOString(),
      status: systemStatus({ env, home, root }),
      demandCounts,
      bookingStats,
      bookingStatusCounts,
      recentPlans,
      recentOrders,
    };
  }

  async function plans(params = {}) {
    const page = integerInRange(params.page === undefined ? 1 : params.page, 1, 9999, 'page');
    const [result, demandCounts] = await Promise.all([
      transportWorkflow(['plan-list', '--page', String(page)]),
      transportWorkflow(['demand-counts']),
    ]);
    return { page, result, demandCounts };
  }

  async function planDetail(params = {}) {
    const id = validateId(params.id, '计划 ID');
    return { id, result: await transportWorkflow(['plan-detail', id]) };
  }

  async function demands(params = {}) {
    const page = integerInRange(params.page === undefined ? 1 : params.page, 1, 9999, 'page');
    const result = await transportWorkflow(['demand-list', '--page', String(page)]);
    return { page, result };
  }

  async function bookings(params = {}) {
    const page = integerInRange(params.page === undefined ? 0 : params.page, 0, 9999, 'page');
    const size = integerInRange(params.size === undefined ? 10 : params.size, 1, 100, 'size');
    const orderNumber = optionalText(params.orderNumber, 128, '订舱单号');
    const status = optionalText(params.status, 64, '状态');
    const args = ['order-search', '--page', String(page), '--size', String(size)];
    if (status) args.push('--status', status);
    if (orderNumber) args.push('--order-number', orderNumber);
    return { query: { page, size, status, orderNumber }, result: await booking(args) };
  }

  async function bookingDetail(params = {}) {
    const id = validateId(params.id, '订舱单 ID');
    return { id, result: await booking(['order-detail', '--id', id]) };
  }

  async function trackingList(params = {}) {
    const page = integerInRange(params.page === undefined ? 0 : params.page, 0, 9999, 'page');
    const size = integerInRange(params.size === undefined ? 50 : params.size, 1, 100, 'size');
    const orderNumber = optionalText(params.orderNumber, 128, '订舱单号');
    const args = ['order-search', '--page', String(page), '--size', String(size)];
    if (orderNumber) args.push('--order-number', orderNumber);
    const result = await booking(args);
    return { query: { page, size, orderNumber }, result, status: systemStatus({ env, home, root }) };
  }

  async function trackingOrder(params = {}) {
    const id = validateId(params.id, '订舱单 ID');
    return { id, result: await booking(['progress-order', '--booking-order-id', id]) };
  }

  async function alerts(params = {}) {
    const id = validateId(params.bookingOrderId, '订舱单 ID');
    return { bookingOrderId: id, result: await booking(['node-alerts', '--booking-order-id', id]) };
  }

  async function exceptions() {
    const [statusCounts, stats, orders] = await Promise.all([
      booking(['order-status-count']),
      booking(['order-statistics']),
      booking(['order-search', '--page', '0', '--size', '50']),
    ]);
    let candidates = { ok: false, code: 'CASELIST_FAILED', message: '无法读取订舱单预警列表。' };
    if (orders.ok) {
      const rows = Array.isArray(orders.data?.content) ? orders.data.content : [];
      const filtered = rows.filter((row) => row && (row.alertTitle || row.alertLevel || row.status === 'EXCEPTION'));
      candidates = { ok: true, data: { ...orders.data, content: filtered, sourceRowCount: rows.length } };
    } else {
      candidates = orders;
    }
    return { statusCounts, stats, candidates };
  }

  async function exceptionDetail(params = {}) {
    const id = validateId(params.id, '订舱单 ID');
    const [detail, alertNodes] = await Promise.all([
      booking(['order-detail', '--id', id]),
      booking(['node-alerts', '--booking-order-id', id]),
    ]);
    return { id, detail, alertNodes };
  }

  async function scheduleSearch(params = {}) {
    const pol = optionalText(params.pol, 10, '起运港').toUpperCase();
    const pod = optionalText(params.pod, 10, '目的港').toUpperCase();
    if (!/^[A-Z0-9]{5}$/.test(pol) || !/^[A-Z0-9]{5}$/.test(pod)) throw new EngineError('起运港和目的港必须是 5 位港口代码（例如 CNSHA、USLAX）。', 'INVALID_PARAM');
    const args = ['search', '--pol', pol, '--pod', pod];
    const etd = optionalText(params.etd, 10, '开船日期');
    if (etd) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(etd) || Number.isNaN(Date.parse(etd + 'T00:00:00Z'))) throw new EngineError('开船日期格式应为 YYYY-MM-DD。', 'INVALID_PARAM');
      args.push('--etd', etd);
    }
    const weeksOut = params.weeksOut === undefined || params.weeksOut === '' ? 4 : Number(params.weeksOut);
    integerInRange(weeksOut, 1, 8, 'weeksOut');
    args.push('--weeks-out', String(weeksOut));
    const transit = optionalText(params.transit, 10, '直达/中转');
    if (transit) {
      if (!['direct', 'transit'].includes(transit)) throw new EngineError('直达/中转筛选只能是 direct 或 transit。', 'INVALID_PARAM');
      args.push('--transit', transit);
    }
    const carrier = optionalText(params.carrier, 10, '船公司').toUpperCase();
    if (carrier) {
      if (!/^[A-Z0-9]{1,10}$/.test(carrier)) throw new EngineError('船公司代码格式无效。', 'INVALID_PARAM');
      args.push('--carrier', carrier);
    }
    const page = integerInRange(params.page === undefined ? 0 : params.page, 0, 999, 'page');
    const size = integerInRange(params.size === undefined ? 10 : params.size, 1, 50, 'size');
    args.push('--page', String(page), '--size', String(size));
    const sort = optionalText(params.sort, 20, '排序');
    if (sort) {
      if (!['etd,asc', 'etd,desc'].includes(sort)) throw new EngineError('排序只能是 etd,asc 或 etd,desc。', 'INVALID_PARAM');
      args.push('--sort', sort);
    }
    return { query: { pol, pod, etd, weeksOut, transit, carrier, page, size, sort }, result: await schedule(args) };
  }

  async function scheduleDetail(params = {}) {
    const solutionCode = optionalText(params.solutionCode, 100, '方案编码');
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(solutionCode)) throw new EngineError('方案编码格式无效。', 'INVALID_PARAM');
    return { solutionCode, result: await schedule(['detail', '--solution-code', solutionCode]) };
  }

  async function skySubscriptions(params = {}) {
    const page = integerInRange(params.page === undefined ? 0 : params.page, 0, 9999, 'page');
    const size = integerInRange(params.size === undefined ? 10 : params.size, 1, 50, 'size');
    const billNo = optionalText(params.billNo, 128, '提单号/订舱号');
    const containerNo = optionalText(params.containerNo, 64, '箱号');
    const quickFilter = optionalText(params.quickFilter, 32, '快捷筛选');
    const allowedQuick = ['EXCEPTION', 'ETA', 'AWAITING_LOADING', 'AWAITING_PICKUP'];
    if (quickFilter && !allowedQuick.includes(quickFilter)) {
      throw new EngineError('天眼快捷筛选只支持 EXCEPTION、ETA、AWAITING_LOADING、AWAITING_PICKUP。', 'INVALID_PARAM');
    }
    const body = {};
    if (billNo) body.billNoEq = billNo;
    if (containerNo) body.containerNoIn = [containerNo];
    if (quickFilter) body.quickFilterIn = [quickFilter];
    const query = { page: String(page), size: String(size), sort: 'audit.createdTime,desc' };
    const result = await skyRequest('/sea-subscription-record/page-search', { method: 'POST', body, query });
    return { query: { page, size, billNo, containerNo, quickFilter }, result };
  }

  async function skySubscriptionDetail(params = {}) {
    const id = validateId(params.id, '天眼订阅 ID');
    const base = '/sea-subscription-record/' + encodeURIComponent(id);
    const [detail, containers, warnings, trackDetail, arrival] = await Promise.all([
      skyRequest(base),
      skyRequest(base + '/containers'),
      skyRequest(base + '/warning-history'),
      skyRequest(base + '/track-detail'),
      skyRequest(base + '/destination-arrival-analysis'),
    ]);
    return { id, detail, containers, warnings, trackDetail, arrival };
  }

  return {
    dashboard, plans, planDetail, demands, bookings, bookingDetail, trackingList, trackingOrder, alerts, exceptions, exceptionDetail,
    scheduleSearch, scheduleDetail, skySubscriptions, skySubscriptionDetail,
    status: () => systemStatus({ env, home, root }),
  };
}
