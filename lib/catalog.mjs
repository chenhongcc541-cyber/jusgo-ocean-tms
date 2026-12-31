import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN_ID = 'jusgo-ocean-tms';
export const PLUGIN_PACKAGE = '@juslink/jusgo-ocean-tms';
export const PLUGIN_VERSION = '0.2.0';
export const PLUGIN_TITLE = 'JusGo 国际海运 TMS';
export const PANEL_ID = 'jusgo-ocean-tms';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = resolve(HERE, '..');

export const SKILL_SPECS = [
  {
    id: 'transport-plan',
    name: 'juslink-4pl-transport-plan',
    dir: 'engine/skills/juslink-4pl-transport-plan',
    title: '运输计划',
    domain: '4PL 运输需求与计划',
    environment: '4PL UAT',
    environmentShort: 'UAT',
    summary: '在 4PL UAT 查询/新建/编辑运输需求，按需求选货、查询运输报价、编排与预览运输计划，并处理确认、撤销确认、取消及操作记录。',
    auth: { env: 'JUSLINK_4PL_UAT_TOKEN', sources: ['环境变量 JUSLINK_4PL_UAT_TOKEN', 'DSH 凭证库 refs.JUSLINK_4PL_UAT_TOKEN', '本机受保护令牌文件 ~/.config/juslink-4pl-uat/token'] },
    wrapper: 'scripts/juslink-4pl-env',
    capabilities: ['运输需求查询与统计', '测试需求/测试计划预览', '选货与可安排量核对', '运输报价与计划编排预览', '已保存计划与操作记录', '计划确认/撤销/取消（写入需预览并经明确同意）'],
    quickPrompts: [
      { label: '查询运输需求统计', text: '/juslink-4pl-transport-plan 查询 UAT 运输需求统计（只读）。' },
      { label: '生成测试运输需求预览', text: '/juslink-4pl-transport-plan 在 UAT 默认生成一份测试运输需求，直接给我看预览，不要提交。' },
      { label: '用需求生成海运计划预览', text: '/juslink-4pl-transport-plan 用最近一张已创建的 UAT 运输需求生成默认海运测试计划，先预览，不要保存。' },
    ],
    note: (skillDir) => [
      '> **插件运行环境（jusgo-ocean-tms）**：本 Skill 由 `@juslink/jusgo-ocean-tms` 内嵌提供，资源目录为 `' + skillDir + '`。本插件已提供令牌注入包装器，运行本 Skill 的脚本时请统一使用 `python3 -B scripts/juslink-4pl-env <脚本> [参数...]`，例如 `python3 -B scripts/juslink-4pl-env workflow.py demand-counts`、`python3 -B scripts/juslink-4pl-env transport_plan.py search --demand-no "<单号>"`。包装器会从环境变量、DSH 凭证库 `refs.JUSLINK_4PL_UAT_TOKEN` 或本机受保护文件 `~/.config/juslink-4pl-uat/token` 读取令牌，不打印令牌。不要直接调用 `scripts/workflow.py` 等原脚本（当前 DSH 进程未继承该环境变量时会提示未授权）。',
      '> 当前固定连接 4PL UAT；所有写入类操作仍须遵守下文“先预览并取得用户明确同意”，模型工具 `jusgo_transport_plan` 只开放只读与本地预览命令，不开放 save / demand-write / plan-edit。',
    ].join('\n>\n'),
  },
  {
    id: 'booking',
    name: 'jusgo-booking-uat',
    dir: 'engine/skills/jusgo-booking-uat',
    title: '订舱协同',
    domain: 'JusGo 订舱协同（查询与写操作）',
    environment: 'JusGo UAT',
    environmentShort: 'UAT',
    summary: '通过随包 CLI 提供 JusGo UAT 订舱协同 50 个只读查询与 158 个写命令（order-create 建单 + 157 个注册表写接口）。写入须先向用户展示目标对象与请求体并取得明确同意，CLI 要求 --confirm，41 个高危命令另需 --force；模型工具仍只开放 50 个只读查询，UAT 写接口状态以实时返回为准。',
    auth: { env: 'JUSGO_BOOKING_UAT_TOKEN', sources: ['环境变量 JUSGO_BOOKING_UAT_TOKEN', 'DSH 凭证库 refs.JUSGO_BOOKING_UAT_TOKEN'] },
    wrapper: 'scripts/jusgo-booking-uat-env',
    capabilities: ['订舱单、运单、集装箱、回执与运输进度查询', '订舱主体、订舱结果、订舱任务', '业务节点、异常节点与操作日志', '货代公司、邮件解析记录、派车单与导入任务查询', 'order-create 创建订舱单草稿（--confirm）', '157 个按 OpenAPI 接入的写接口（--confirm；高危另需 --force）'],
    quickPrompts: [
      { label: '查订舱单列表', text: '/jusgo-booking-uat 查询 UAT 订舱单列表（第 0 页，每页 10 条）。' },
      { label: '订舱统计概览', text: '/jusgo-booking-uat 查看 UAT 订舱单统计概览。' },
      { label: '统计各状态订舱单数量', text: '/jusgo-booking-uat 统计 UAT 各状态订舱单数量。' },
    ],
    note: () => [
      '> **插件运行环境（jusgo-ocean-tms）**：本 Skill 由 `@juslink/jusgo-ocean-tms` 内嵌提供。请统一通过 `python3 scripts/jusgo-booking-uat-env <子命令> [参数...]` 调用；包装器会从 DSH 凭证库 `~/.dsh/.credentials.yaml` 的 `refs.JUSGO_BOOKING_UAT_TOKEN` 读取令牌并注入子进程，不打印、不作为命令行参数。不要直接执行 `scripts/jusgo-booking-uat`（当前 DSH 进程未继承 `JUSGO_BOOKING_UAT_TOKEN` 时会报凭证缺失）。',
      '> 本 Skill 的 `jusgo_booking_uat` 模型工具仍只开放 50 个只读查询；`order-create` 与 157 个注册表写命令通过包装器 CLI 调用。任何写操作都必须先向用户展示目标对象、参数与将提交的请求体，并取得用户明确同意；执行时所有写命令必传 `--confirm`，41 个高危命令另须 `--force`。不得连续批量执行，不得绕过门禁，失败后不自动重试或换接口重放。157 个写接口尚未对 UAT 做真实写入实测；订舱需求/询价等已知 404 路径会返回退出码 4，须如实说明未部署。',
    ].join('\n>\n'),
  },
  {
    id: 'sky',
    name: 'jusda-ichian-platform',
    dir: 'engine/skills/jusda-ichian-platform',
    title: '天眼',
    domain: '准时达智链 · 天眼物流可视化',
    environment: '准时达智链 · UAT',
    environmentShort: 'UAT',
    summary: '准时达智链平台（UAT）供应链业务工具：天眼海运、空运、快递、中国关务、美国关务的订阅查询、详情、轨迹、异常、统计，以及明确授权的订阅管理。',
    auth: { env: 'JUSDA_ICHIAN_API_KEY', sources: ['环境变量 JUSDA_ICHIAN_API_KEY', '本 Skill 的 SKILL.md 中 JUSDA_ICHIAN_API_KEY= 配置行'] },
    wrapper: null,
    capabilities: ['天眼海运订阅与轨迹', '天眼空运订阅与轨迹', '天眼快递订阅与轨迹', '中国关务、美国关务查询', '明确授权后的订阅管理'],
    quickPrompts: [
      { label: '查询海运订阅', text: '/jusda-ichian-platform 使用准时达智链平台，查询我的海运订阅。' },
      { label: '查询空运订阅', text: '/jusda-ichian-platform 使用准时达智链平台，查询我的空运订阅。' },
      { label: '查询快递订阅', text: '/jusda-ichian-platform 使用准时达智链平台，查询我的快递订阅。' },
    ],
    note: (skillDir) => [
      '> **插件运行环境（jusgo-ocean-tms）**：本 Skill 由 `@juslink/jusgo-ocean-tms` 内嵌提供，资源目录为 `' + skillDir + '`。天眼业务由 Agent 使用宿主 HTTP 能力按 `references/sky-vigil/http-usage.md` 直接请求，不依赖随包业务脚本。',
      '> 当前天眼环境已切换为 UAT（网关见 `references/platform-connection.json` 的 `environments.uat.gateway_base`，`https://uat.jusda.ai/api/`）。API Key 沿用原 Skill 规则：优先读取宿主环境变量 `JUSDA_ICHIAN_API_KEY`，否则读取 SKILL.md 中唯一的 `JUSDA_ICHIAN_API_KEY=` 配置行；需使用 UAT 平台 API Key。当前若为空，请引导用户人工在 UAT 平台获取并填写，不要向用户索要或回显 Key；港口洞察与外部风险尚未接入。本机若同时存在独立安装的 `~/.dsh/skills/jusda-ichian-platform/SKILL.md`，DSH 会以独立安装副本优先，届时请在该文件填写。',
    ].join('\n>\n'),
  },
  {
    id: 'schedule',
    name: 'jusgo-schedule-uat',
    dir: 'engine/skills/jusgo-schedule-uat',
    title: '船期',
    domain: 'JusGo 船期查询（UAT）',
    environment: 'JusGo UAT',
    environmentShort: 'UAT',
    summary: '通过随包 CLI 查询 JusGo UAT 船期：按起运港/目的港筛选并分页，按船期方案编码或已核实船期 ID 查详情，按 MMSI 查最新挂靠港记录。',
    auth: { env: 'JUSGO_SCHEDULE_UAT_TOKEN', sources: ['环境变量 JUSGO_SCHEDULE_UAT_TOKEN', 'DSH 凭证库 refs.JUSGO_SCHEDULE_UAT_TOKEN'] },
    wrapper: 'scripts/jusgo-schedule-uat-env',
    capabilities: ['两港班次搜索与分页', '直达/中转筛选与排序', '船期方案详情', '按 MMSI 查最新挂靠港记录'],
    quickPrompts: [
      { label: '查上海到洛杉矶直达船期', text: '/jusgo-schedule-uat 查询上海（CNSHA）到洛杉矶（USLAX）接下来两周的直达船期。' },
      { label: '比较直达与中转', text: '/jusgo-schedule-uat 比较上海到洛杉矶接下来两周的直达与中转船期。' },
      { label: '按 MMSI 查挂靠港', text: '/jusgo-schedule-uat 我提供 MMSI 后，帮我查询最新挂靠港记录。' },
    ],
    note: () => [
      '> **插件运行环境（jusgo-ocean-tms）**：本 Skill 由 `@juslink/jusgo-ocean-tms` 内嵌提供。请从本资源目录通过 `python3 scripts/jusgo-schedule-uat-env <search|detail|port-call> [参数...]` 调用；包装器会从 DSH 凭证库 `~/.dsh/.credentials.yaml` 的 `refs.JUSGO_SCHEDULE_UAT_TOKEN` 注入令牌，不打印、不作为命令行参数。',
      '> 船期固定连接 JusGo UAT 环境（`https://uat.jusda.cloud/api/`），只读；不代表舱位或订舱承诺，也不是实时 AIS 船位。',
    ].join('\n>\n'),
  },
];

function parseFrontmatter(raw) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!match) throw new Error('SKILL.md 缺少合法的 YAML frontmatter');
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    meta[m[1]] = value;
  }
  return { meta, body: match[2].trim() };
}

function insertNote(body, note) {
  const lines = body.split(/\r?\n/);
  const index = lines.findIndex((line) => /^#\s+/.test(line));
  if (index < 0) return note + '\n\n' + body;
  lines.splice(index + 1, 0, '', note);
  return lines.join('\n');
}

export function loadSkills(root = PLUGIN_ROOT) {
  const seen = new Set();
  return SKILL_SPECS.map((spec) => {
    const skillDir = join(root, spec.dir);
    const skillFile = join(skillDir, 'SKILL.md');
    if (!existsSync(skillFile)) throw new Error('内嵌 Skill 缺少 SKILL.md：' + spec.dir);
    const raw = readFileSync(skillFile, 'utf8');
    const { meta, body } = parseFrontmatter(raw);
    if (meta.name !== spec.name) throw new Error('内嵌 Skill 名称不匹配：' + spec.dir + ' -> ' + meta.name);
    if (!meta.description) throw new Error('内嵌 Skill 缺少 description：' + spec.name);
    if (seen.has(meta.name)) throw new Error('内嵌 Skill 名称重复：' + meta.name);
    seen.add(meta.name);
    const note = typeof spec.note === 'function' ? spec.note(skillDir) : String(spec.note || '');
    return {
      ...spec,
      skillDir,
      skillFile,
      description: meta.description,
      content: insertNote(body, note),
    };
  });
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

export function authStatus(spec, { env = process.env, home = homedir(), root = PLUGIN_ROOT } = {}) {
  const refs = readCredentialRefs({ env, home });
  if (spec.id === 'transport-plan') {
    if ((env.JUSLINK_4PL_UAT_TOKEN || '').trim()) return { configured: true, source: 'env' };
    if (refs.has('JUSLINK_4PL_UAT_TOKEN')) return { configured: true, source: 'dsh-credential-store' };
    const xdg = env.XDG_CONFIG_HOME ? join(env.XDG_CONFIG_HOME, 'juslink-4pl-uat', 'token') : null;
    if ((xdg && nonEmptyFile(xdg)) || nonEmptyFile(join(home, '.config', 'juslink-4pl-uat', 'token'))) {
      return { configured: true, source: 'protected-file' };
    }
    return { configured: false, source: 'missing' };
  }
  if (spec.id === 'booking') {
    if ((env.JUSGO_BOOKING_UAT_TOKEN || '').trim()) return { configured: true, source: 'env' };
    if (refs.has('JUSGO_BOOKING_UAT_TOKEN')) return { configured: true, source: 'dsh-credential-store' };
    return { configured: false, source: 'missing' };
  }
  if (spec.id === 'schedule') {
    if ((env.JUSGO_SCHEDULE_UAT_TOKEN || '').trim()) return { configured: true, source: 'env' };
    if (refs.has('JUSGO_SCHEDULE_UAT_TOKEN')) return { configured: true, source: 'dsh-credential-store' };
    return { configured: false, source: 'missing' };
  }
  if (spec.id === 'sky') {
    if ((env.JUSDA_ICHIAN_API_KEY || '').trim()) return { configured: true, source: 'env' };
    if (skillFileKey(join(root, spec.dir, 'SKILL.md'))) return { configured: true, source: 'bundled-skill-file' };
    const dshHome = env.DSH_HOME || join(home, '.dsh');
    if (skillFileKey(join(dshHome, 'skills', spec.name, 'SKILL.md'))) return { configured: true, source: 'user-skill-file' };
    return { configured: false, source: 'missing' };
  }
  return { configured: false, source: 'missing' };
}

export function detectPython({ env = process.env } = {}) {
  const candidates = [
    env.JUSGO_SKILL_PYTHON,
    '/Library/Frameworks/Python.framework/Versions/3.11/bin/python3',
    '/opt/homebrew/bin/python3',
    '/usr/local/bin/python3',
    '/usr/bin/python3',
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) || 'python3';
}

export function buildStatus(root = PLUGIN_ROOT, { env = process.env, home = homedir() } = {}) {
  const skills = SKILL_SPECS.map((spec) => {
    const auth = authStatus(spec, { env, home, root });
    const pythonNeeded = spec.id !== 'sky';
    return {
      id: spec.id,
      name: spec.name,
      title: spec.title,
      domain: spec.domain,
      environment: spec.environment,
      environmentShort: spec.environmentShort,
      summary: spec.summary,
      capabilities: spec.capabilities,
      quickPrompts: spec.quickPrompts,
      authEnv: spec.auth.env,
      authSources: spec.auth.sources,
      authConfigured: auth.configured,
      authSource: auth.source,
      wrapper: spec.wrapper,
      pythonNeeded,
    };
  });
  return {
    plugin: { id: PLUGIN_ID, package: PLUGIN_PACKAGE, version: PLUGIN_VERSION, title: PLUGIN_TITLE },
    generatedAt: new Date().toISOString(),
    python: detectPython({ env }),
    skillCount: skills.length,
    configuredCount: skills.filter((s) => s.authConfigured).length,
    skills,
  };
}
