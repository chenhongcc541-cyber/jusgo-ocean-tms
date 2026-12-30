import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLUGIN_ROOT, SKILL_SPECS, buildStatus, detectPython } from './catalog.mjs';
import { parseJsonLossless } from './engine.mjs';

// Model tools that were originally provided by the standalone skill hub are now part of ocean TMS.
export const TOOL_NAMES = {
  transport: 'jusgo_transport_plan',
  booking: 'jusgo_booking_uat',
  schedule: 'jusgo_schedule',
  status: 'jusgo_skill_hub_status',
};

export const TRANSPORT_COMMANDS = {
  'workflow.py': ['test-demand-preview', 'test-plan-preview', 'demand-list', 'demand-counts', 'demand-detail', 'plan-list', 'plan-detail', 'demand-logs', 'plan-logs', 'quote'],
  'transport_plan.py': ['search', 'preview'],
  'master_data.py': ['companies', 'addresses', 'dictionary'],
};

export const BOOKING_COMMANDS = [
  'entity-search', 'entity-dropdown', 'entity-match', 'result-search',
  'supplier-search', 'task-statistics', 'task-monitor-search', 'email-config-search',
  'order-search', 'order-detail', 'order-status-count', 'order-statistics', 'order-recent-updated',
  'order-schedule-prefill', 'receipt-list', 'receipt-count', 'receipt-detail',
  'progress-statistics', 'progress-batch', 'progress-order', 'progress-overview',
  'booking-result', 'shipment-detail', 'shipment-full-detail', 'shipment-list', 'shipment-routes',
  'shipment-container-info', 'shipment-packing-details', 'shipment-si-vgm-search',
  'shipment-document-search', 'shipment-node-search', 'open-order-review',
  'node-search', 'node-alerts', 'node-operation-logs',
  'exception-nodes', 'exception-suggestions', 'node-definition-search',
  'node-definition-statistics', 'node-definition-detail', 'forwarder-search',
  'forwarder-detail', 'forwarder-detail-by-email', 'forwarder-common-emails',
  'mail-record-search', 'mail-record-status-count', 'mail-record-detail',
  'mail-record-booking-order', 'trucking-order-list', 'import-task-detail',
];

// Write commands live in the Skill CLI, not in the read-only model tool. They
// require explicit user consent plus the CLI's --confirm gate (and --force for
// high-risk operations), so expose the names for tests/documentation only.
const bookingRegistry = JSON.parse(readFileSync(fileURLToPath(new URL(
  '../engine/skills/jusgo-booking-uat/scripts/write-registry.json', import.meta.url)), 'utf8'));
export const BOOKING_WRITE_COMMANDS = [
  'order-create', ...bookingRegistry.commands.map((item) => item.command),
];

export const SCHEDULE_COMMANDS = ['search', 'detail', 'port-call'];

const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 60000;
const MAX_TEXT = 200000;

function truncate(text, max = MAX_TEXT) {
  if (typeof text !== 'string') return '';
  return text.length > max ? text.slice(0, max) + '\n…[已截断]' : text;
}

function invalid(detail) {
  return { state: 'invalid', detail };
}

export function validateArgs(args) {
  if (args === undefined || args === null) return { ok: true, args: [] };
  if (!Array.isArray(args)) return { ok: false, detail: 'args 必须是字符串数组。' };
  if (args.length > 80) return { ok: false, detail: 'args 数量过多（最多 80 个）。' };
  const out = [];
  for (const item of args) {
    if (typeof item !== 'string') return { ok: false, detail: 'args 的每一项都必须是字符串。' };
    if (item.length > 4000) return { ok: false, detail: '单个参数长度不能超过 4000 字符。' };
    if (item.includes('\u0000')) return { ok: false, detail: '参数不能包含 NUL 字符。' };
    out.push(item);
  }
  return { ok: true, args: out };
}

export function parseMaybeJson(text) {
  if (typeof text !== 'string') return undefined;
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return parseJsonLossless(trimmed);
  } catch {
    return undefined;
  }
}

function runProcess(python, args, { cwd, timeoutMs = TIMEOUT_MS, env = process.env } = {}) {
  return new Promise((resolve) => {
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
      resolve(payload);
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

function buildResult(run, meta) {
  if (run.timedOut) return { state: 'timeout', detail: '命令执行超时，结果未确认；请勿自动重试写入类操作。', skill: meta.skill, command: meta.command };
  if (run.spawnError) return { state: 'unavailable', detail: '无法启动 Python 或技能脚本：' + run.spawnError, skill: meta.skill, command: meta.command };
  if (run.overflow) return { state: 'error', detail: '命令输出超过 4 MB 已中止，请缩小查询范围（如减小 size）。', skill: meta.skill, command: meta.command };
  const parsedOut = parseMaybeJson(run.stdout);
  const parsedErr = parseMaybeJson(run.stderr);
  if (run.exitCode === 0) {
    const result = { state: 'ok', skill: meta.skill, environment: meta.environment, command: meta.command, exitCode: 0 };
    if (parsedOut !== undefined && parsedOut !== null) result.result = parsedOut;
    else if (run.stdout.trim()) result.text = truncate(run.stdout);
    return result;
  }
  const result = { state: 'error', skill: meta.skill, environment: meta.environment, command: meta.command, exitCode: run.exitCode };
  if (run.signal) result.signal = run.signal;
  if (parsedErr !== undefined && parsedErr !== null) result.error = parsedErr;
  else if (run.stderr.trim()) result.errorText = truncate(run.stderr.trim(), 8000);
  if (parsedOut !== undefined && parsedOut !== null) result.result = parsedOut;
  else if (run.stdout.trim()) result.stdoutText = truncate(run.stdout);
  return result;
}

const OUTPUT_SCHEMA = {
  schema: { type: 'object', required: ['state'], additionalProperties: true, properties: { state: { type: 'string' } } },
  render: (_args, result) => [{ type: 'text', text: JSON.stringify(result, null, 2) }],
};

const CLI_PRESENT = (domain) => (args) => ({ card: 'generic', kind: 'read', title: 'JusGo · ' + domain + ' · ' + (args?.command || '查询') });

function skillByKey(key) {
  const spec = SKILL_SPECS.find((s) => s.id === key);
  if (!spec) throw new Error('未知技能：' + key);
  return spec;
}

export function createDomainTools({ root = PLUGIN_ROOT, python = detectPython(), run = runProcess, env = process.env } = {}) {
  const transport = skillByKey('transport-plan');
  const booking = skillByKey('booking');
  const schedule = skillByKey('schedule');
  const transportCommands = Object.entries(TRANSPORT_COMMANDS).flatMap(([script, commands]) => commands.map((command) => ({ script, command })));
  const transportByCommand = new Map(transportCommands.map((item) => [item.command, item.script]));

  return [
    {
      name: TOOL_NAMES.transport,
      description: 'JusGo 4PL UAT 运输计划/运输需求只读与本地预览执行器。先加载 Skill juslink-4pl-transport-plan 并遵循其完整流程与边界。仅开放只读或本地预览命令：test-demand-preview、test-plan-preview、demand-list、demand-counts、demand-detail、plan-list、plan-detail、demand-logs、plan-logs、quote（workflow.py）、search、preview（transport_plan.py）、companies、addresses、dictionary（master_data.py）。写入类命令（save、demand-write、plan-edit、plan-action）被禁用；需要写入时按 Skill 说明先预览并取得用户明确同意，通过 Skill 目录的包装器执行。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['command'],
        properties: {
          command: { type: 'string', enum: [...transportByCommand.keys()], description: '允许的 CLI 子命令名；脚本由插件自动匹配。' },
          args: { type: 'array', items: { type: 'string' }, description: '传给该子命令的原始参数数组（不含 command 本身），例如 ["--demand-no","NICHOLE1229001"]；preview 可传本机草稿的绝对路径。参数按数组直接传给脚本，不经过 shell。' },
        },
      },
      output: OUTPUT_SCHEMA,
      presentCall: CLI_PRESENT(transport.title),
      isConcurrencySafe: () => true,
      async execute(args, execution = {}) {
        if (execution?.signal?.aborted) return { state: 'cancelled', detail: '请求已取消。' };
        const command = args?.command;
        const script = transportByCommand.get(command);
        if (!script) return invalid('不支持的运输计划命令；只允许只读或预览命令，写入命令已禁用。');
        const checked = validateArgs(args?.args);
        if (!checked.ok) return invalid(checked.detail);
        const skillDir = join(root, transport.dir);
        const wrapper = join(skillDir, 'scripts', 'juslink-4pl-env');
        const runResult = await run(python, [wrapper, script, command, ...checked.args], { cwd: skillDir, env });
        return buildResult(runResult, { skill: transport.name, environment: transport.environment, command: script + ' ' + command });
      },
    },
    {
      name: TOOL_NAMES.booking,
      description: 'JusGo UAT 订舱协同只读查询执行器（50 个只读子命令，含运单、集装箱、邮件解析记录与派车单查询）。先加载 Skill jusgo-booking-uat，按其工作流、参数说明与公共规则调用。本工具仅开放只读查询；order-create 建单及 157 个写接口须按 Skill 通过 CLI 包装器执行：先展示目标对象与请求体并取得用户明确同意，再传 --confirm（高危另传 --force）。不给本工具传入写入命令。通过插件内嵌的令牌包装器调用原 CLI；保留单号前导零与连字符。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['command'],
        properties: {
          command: { type: 'string', enum: BOOKING_COMMANDS, description: '订舱协同只读子命令名。' },
          args: { type: 'array', items: { type: 'string' }, description: '传给该子命令的原始参数数组（不含 command 本身），例如 ["--page","0","--size","10"] 或 ["--booking-order-id","<ID>"]。不经过 shell。' },
        },
      },
      output: OUTPUT_SCHEMA,
      presentCall: CLI_PRESENT(booking.title),
      isConcurrencySafe: () => true,
      async execute(args, execution = {}) {
        if (execution?.signal?.aborted) return { state: 'cancelled', detail: '请求已取消。' };
        const command = args?.command;
        if (!BOOKING_COMMANDS.includes(command)) return invalid('不支持的订舱协同子命令；本工具只开放 50 个只读查询子命令。写入命令请按 Skill 通过 CLI，先展示目标对象与请求体并取得用户明确同意，再传 --confirm（高危另传 --force）。');
        const checked = validateArgs(args?.args);
        if (!checked.ok) return invalid(checked.detail);
        const skillDir = join(root, booking.dir);
        const wrapper = join(skillDir, 'scripts', 'jusgo-booking-uat-env');
        const runResult = await run(python, [wrapper, command, ...checked.args], { cwd: skillDir, env });
        return buildResult(runResult, { skill: booking.name, environment: booking.environment, command: 'jusgo-booking-uat ' + command });
      },
    },
    {
      name: TOOL_NAMES.schedule,
      description: 'JusGo UAT 环境船期只读查询执行器（jusgo-schedule-uat）。先加载 Skill jusgo-schedule-uat 并遵循其口径。仅开放 search（两港班次分页搜索）、detail（按方案编码或船期 ID 查详情）、port-call（按 9 位 MMSI 查最新挂靠港记录）。只读，不订舱、不修改、不调用天眼或实时 AIS。通过插件内嵌的 UAT 令牌包装器调用原 CLI。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['command'],
        properties: {
          command: { type: 'string', enum: SCHEDULE_COMMANDS, description: '船期只读子命令名。' },
          args: { type: 'array', items: { type: 'string' }, description: '传给该子命令的原始参数数组（不含 command 本身），例如 ["--pol","CNSHA","--pod","USLAX","--etd","2027-01-05","--weeks-out","2","--transit","direct"]。不经过 shell。' },
        },
      },
      output: OUTPUT_SCHEMA,
      presentCall: CLI_PRESENT(schedule.title),
      isConcurrencySafe: () => true,
      async execute(args, execution = {}) {
        if (execution?.signal?.aborted) return { state: 'cancelled', detail: '请求已取消。' };
        const command = args?.command;
        if (!SCHEDULE_COMMANDS.includes(command)) return invalid('不支持的船期子命令；只允许 search、detail、port-call。');
        const checked = validateArgs(args?.args);
        if (!checked.ok) return invalid(checked.detail);
        const skillDir = join(root, schedule.dir);
        const wrapper = join(skillDir, 'scripts', 'jusgo-schedule-uat-env');
        const runResult = await run(python, [wrapper, command, ...checked.args], { cwd: skillDir, env });
        return buildResult(runResult, { skill: schedule.name, environment: schedule.environment, command: 'jusgo-schedule-uat ' + command });
      },
    },
    {
      name: TOOL_NAMES.status,
      description: '查看 JusGo 国际海运 TMS 插件内嵌的四个 Skill（运输计划、订舱协同、船期、天眼）、所属环境、能力清单与授权配置状态。只读本机状态，不发起业务网络请求、不返回令牌明文。用户询问技能是否安装、授权是否已配置或应使用哪个业务域时使用。',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: OUTPUT_SCHEMA,
      presentCall: () => ({ card: 'generic', kind: 'read', title: 'JusGo · 技能与授权状态' }),
      isConcurrencySafe: () => true,
      async execute() {
        return { state: 'ok', ...buildStatus(root, { env, home: homedir() }) };
      },
    },
  ];
}
