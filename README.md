# JusGo 国际海运 TMS（DSH 插件）

`@juslink/jusgo-ocean-tms` 是参考 **JusBuddy**（`@juslink/agent-center-ui`）的“独立 Bundle → 侧栏工作台入口 → 原话发起对话 → 业务数据视图”模式搭建的国际海运 TMS 插件：六个页面与四个模型工具保持只读，对话中的运输计划与订舱 Skill 支持经明确用户确认后通过受控 CLI 写入。它把运输计划、订舱协同、在途跟踪、船期查询、异常中心汇总到一个插件中，同时**合并了原 `jusgo-skill-hub` 的全部能力**：在插件内注册四个 Skill、向模型提供四个工具，并在侧栏只保留一个入口。数据由插件内嵌四个 Skill 的 CLI 包装器与天眼 UAT 只读接口实时查询获得。

同一个仓库还包含独立的本地业务协同台 [`workbench/`](workbench/README.md)：由一个 HTML 前端和一个本地 Python 桥接服务组成，把「运输计划 → 船期推荐 → 订舱草稿预览与受控创建 → 订舱追踪」连成单页流程。它复用本仓库的 `engine/skills`，不注册进 DSH 的六个只读页面；查询/统计仍由 DSH 插件提供，业务协同从同仓库的 `workbench/` 启动。对方克隆本仓库一个地址即可同时获得两种能力。

本插件是独立插件包，保留现有 `v9-tms-plugin`（国际海空 TMS V9）不变；原独立技能工作台 `jusgo-skill-hub` 已合并进本插件并从 profile 移除，不再需要单独安装或启用。工作台和对话中的 `/skill-name ...` 指令均由本插件自身注册的四个 Skill 提供。

## 页面与能力

侧栏入口 **「JusGo 国际海运 TMS」**（`sidebar.panellist` id `jusgo-ocean-tms`，排序 8；主面板 `main` key `jusgo-ocean-tms`）。顶栏 6 个一级页面：

| 页面 | 数据来源（只读） | 内容 |
| --- | --- | --- |
| 工作台 | 4PL UAT + JusGo UAT | 工作台输入框/快捷指令（新建 DSH 对话并发送原话）、4PL 需求与计划总数、订舱单总量/本月单量/已放舱 TEU/异常单量/当日待处理预警、四个数据源授权状态、最近运输计划与最近订舱单 |
| 运输计划 | 4PL UAT `workflow.py demand-counts / plan-list / plan-detail` | 需求统计、计划分页列表、计划详情（货物行、运输段、箱量、时间） |
| 订舱协同 | JusGo UAT `order-search / order-detail` | 订单号/状态筛选、分页列表、订舱单详情（状态时间线、箱型箱量、货代/报价状态、预警等） |
| 在途跟踪 | 可切换：**天眼海运**（准时达智链 UAT，`sky-vigil-service` 只读接口）或 **JusGo 订舱进度**（UAT `order-search / progress-order`） | 顶部「在途跟踪数据源」分段开关：天眼数据展示订阅列表（按提单/订舱号精确、箱号精确、快捷筛选 EXCEPTION/ETA/AWAITING_LOADING/AWAITING_PICKUP）、选中订阅的 V1 详情、集装箱事件、关键里程碑（实际/预计/原预计含时区）、航段船名航次、预警历史、到港分析摘要；订舱进度展示订舱单列表、关联运单判定、逐运单进度与节点明细。天眼未配置 Key 时默认展示订舱进度，仍可切换到「天眼数据（未配置）」；Key 可在工作台「配置授权 Key」中保存 |
| 船期查询 | JusGo UAT `search / detail`（独立 `jusgo-schedule-uat` 包，`https://uat.jusda.cloud/api/`） | 起运港/目的港五字码、开船日期、周数窗口、直达/中转、船公司筛选；分页船期表；方案详情（船名航次、ETD/ETA/ATD/ATA、截点、共舱、中转） |
| 异常中心 | JusGo UAT `order-status-count / order-statistics / order-search / order-detail / node-alerts` | 异常/预警概览、带 `alertTitle` 或 `EXCEPTION` 状态的候选订舱单、订单详情与状态时间线、风险/异常节点（AT_RISK/DELAYED/EXCEPTION/OVERDUE） |

- **只读边界**：DSH 插件的六个页面和客户端接口只调用只读 CLI，不包含创建、修改、确认、提交、取消、发信、导入导出等页面操作。对话中的 Skill 支持受控写入：4PL 测试需求/计划创建与确认；订舱协同已更新为 50 个只读查询和 158 个写命令（`order-create` + 157 个注册表写接口）。订舱写入须先在对话中展示目标对象、参数与请求体并取得用户明确同意，CLI 执行时必传 `--confirm`，41 个高危命令另传 `--force`；157 个通用写接口尚未在 UAT 做真实写入实测。同仓 `workbench/` 是独立的业务协同前端，只开放“创建订舱单草稿”的二次确认单次写入，见下方说明。
- **天眼**：数据源为准时达智链 **UAT** 开放平台（`https://uat.jusda.ai/api/`，配置在 `references/platform-connection.json` 的 `environment: uat`），需要 UAT API Key `JUSDA_ICHIAN_API_KEY`。未配置时在途跟踪默认展示 JusGo 订舱/节点进度，并如实标注天眼未配置、不伪造轨迹；已配置时默认优先展示天眼海运订阅/轨迹数据，也可手动切换回订舱进度。
- **配置授权 Key（右上角入口）**：工作台顶栏「UAT」旁提供「授权 Key」按钮，默认收起，点击弹出配置窗口；按钮带状态点，缺少 Key 时显示橙色点与缺少数量。窗口内除四个数据源（4PL 运输计划 `JUSLINK_4PL_UAT_TOKEN`、订舱协同 `JUSGO_BOOKING_UAT_TOKEN`、船期 `JUSGO_SCHEDULE_UAT_TOKEN`、天眼 `JUSDA_ICHIAN_API_KEY`）的逐项管理外，还提供「通用授权」：一个 Key 可「填充缺少的源」（只补缺失项，不覆盖不同值）或「应用到全部」（覆盖所有已存值，有明确提示）。经 DSH 官方凭据接缝 `ctx.remote.credentials` 的 `describe / set / unset` 读写本机凭证存储（`refs.*`）：界面显示已配置状态、来源类别和脱敏预览，绝不显示或回传值本身；输入框为密码类型。保存后无需重启，下一次查询即生效（包装器每次调用重新读取凭证库，天眼 Key 的 Host 读取顺序为环境变量 → DSH 凭证库 → SKILL.md 配置行）。轮换用「输入新值 + 保存」，回退到环境/文件层用「清除存储值」；凭据服务不可用时优雅降级为提示，不影响查询页其他功能。
- **HTML 交付默认（随插件内置）**：四个内嵌 Skill 均带有「结果展示形式（HTML 交付）」一节——查询、分析、对比、统计报告类结果默认生成自包含 HTML 页面（单文件、无外部资源、320px 起自适应、兼容深浅色、中文、注明来源与时间口径）并作为交付物展示，用户无需在对话中额外要求；轻量回复保持文本。该默认只随 TMS Skill 生效，不改变数据边界与写入门禁；安装本插件即获得，无需用户另配全局指令。
- **环境固定（当前全部为 UAT）**：运输计划 = 4PL UAT；订舱协同 = JusGo UAT 查询与 Skill CLI 受控写操作（订舱需求/询价等已知 404 路径仍不可用）；船期 = JusGo UAT 只读（`jusgo-schedule-uat`，`https://uat.jusda.cloud/api/`）；天眼 = 准时达智链 UAT（`https://uat.jusda.ai/api/`）；不提供环境/账号切换。
- **合并后的模型工具**：`jusgo_transport_plan`（4PL UAT 只读/预览，写入命令被拒绝）、`jusgo_booking_uat`（订舱 50 个只读子命令，写入命令不在其白名单）、`jusgo_schedule`（UAT 船期 `search/detail/port-call`）、`jusgo_skill_hub_status`（四个 Skill 的授权与来源状态）。工具与工作台均不回显令牌明文；订舱写命令由 Skill CLI 包装器执行，写入前必须取得用户明确同意并传 `--confirm`（高危另传 `--force`）。

## 视觉配色

- 采用 **Apple 风格的极简主题**：大面积留白、中性浅灰底色、白色圆角卡片、细分隔线与轻微阴影；不再使用大块渐变、彩色底纹或装饰性光斑。
- 字体优先 `-apple-system / SF Pro / PingFang SC`，标题负字距、数值近似等宽；主操作色为单一系统蓝 `#0071e3`，主按钮、输入框聚焦环、加载指示与进度条保持一致。
- 分段导航与分段式数据源切换采用类似 iOS/macOS Segmented Control 的浅灰胶囊底 + 白色选中滑块；激活页签前有一枚小型页面识别色点。
- 颜色只做克制点缀：KPI 卡片保持白底，仅在标签前用小色点区分（蓝/紫/青/橙/粉/靛）；里程碑左侧 3px 色条区分节点；成功/警告/错误/信息徽章保留语义色。
- **AI 输入区突出显示**：首页 Hero 增加「AI 助手」星芒徽标与淡蓝色顶部光晕；输入框为独立白底大圆角卡片（1.5px 蓝色描边 + 柔和蓝色投影 + 聚焦蓝色外环），左侧带星芒图标，字号 15px、最小高度 56px；发送按钮加大到 46px 高并带星芒图标与蓝色投影，移动端按钮占满整行。
- 弹窗使用圆角 20px + 半透明背景模糊（backdrop blur）；表格无彩色表头，仅用留白、细线与悬停浅灰区分层级。使用 `color-mix(...)` 与 DSH 主题令牌混合，兼容浅色/深色主题。样式位于 `src/styles.css`，构建进 `client.js`。

## 本地业务协同台（`workbench/`）

- 入口：`workbench/index.html`（单文件前端，无 CDN/外部资源） + `workbench/bridge.py`（Python 标准库本地桥接，只监听 `127.0.0.1`）。说明见 [`workbench/README.md`](workbench/README.md)。
- 启动：在仓库根目录运行 `python3 -X utf8 workbench/bridge.py --port 8787`，打开 `http://127.0.0.1:8787/`。桥接会自动把仓库根目录识别为 Skill 引擎，因此不需要另装一个 Git 仓库；也可用 `JUSGO_TMS_PLUGIN_DIR` 指定引擎目录。
- 功能：读取 4PL 计划、查询/排序 JusGo 船期、用 `order-schedule-prefill` 带入所选船期、以服务端预览生成 `BookingOrderDTO`、同页展示订舱状态时间线与 JusGo 运输进度/节点。当前 ADALV→CNNDS 船期 UAT 为 0 条时，页面会如实显示空结果，并允许直接按计划进入订舱。
- 写入：`POST /api/booking/preview` 只读生成预览并保存内存提案；`POST /api/booking/commit` 必须携带当前页面 `X-Workbench-Token`、`proposalId` 与 `confirmed:true`，服务端只执行一次 `order-create --file <临时文件> --confirm`（`submit:false`，仅 DRAFT）。同提案不能重复提交，失败不自动重试；不调用 `order-submit`、订舱需求或修改计划接口。
- 验证：`workbench/tests/test_bridge.py` 使用模拟 Skill CLI 覆盖字段映射、大整数 ID、预览只读、单次提交与失败不重试。`workbench/bridge.py` 另有真实 UAT 只读联调；前端已在浏览器中验证空船期、选船期、预览、确认弹窗、模拟建单成功、自动追踪及 320–1440px 响应式布局。

## Host 数据层与路由

- `index.js`：注入 `skills`、`tools`、`connection`；注册四个内嵌 Skill（`ctx.skills.register`）、四个模型工具（`ctx.tools.register`），并注册同源 `POST /api/jusgo.ocean-tms`（必须带 `x-jusgo-ocean-tms: 1`）。请求体 `{action, params}`；成功 `{ok:true,data}`，参数/业务错误 `{ok:false,error,code}`。
- `lib/catalog.mjs`：四个 Skill 的内嵌规格、frontmatter 解析、运行环境说明注入、授权状态检测；`lib/tools.mjs`：四个模型工具定义、只读命令白名单、参数校验与无 shell 子进程执行，并导出订舱写入命令名单供 Skill 测试核对，不向模型工具开放。
- `lib/engine.mjs`：封装三个 CLI 包装器调用（`engine/skills/` 内嵌 4PL / 订舱 / 船期 Skill，天眼仅做状态检测）；无 shell 直接 `spawn` 参数数组；超时 60 秒、输出上限 8 MB；结构化错误保留退出码与脱敏消息。
- **大整数 ID 无损**：CLI stdout 在 `JSON.parse` 前把超过 15 位的整数 token 转为十进制字符串，`id / shipmentId / plan id` 等不会因 JavaScript `Number` 丢失精度；再传给详情/进度接口时原样使用字符串。
- 路由动作：`status`、`dashboard`、`plans`、`plan_detail`、`demands`、`bookings`、`booking_detail`、`tracking_list`、`tracking_order`、`exceptions`、`exception_detail`、`schedule_search`、`schedule_detail`、`sky_subscriptions`、`sky_subscription_detail`。所有参数经校验：ID 为正整数、分页范围、五字码、日期格式、周数 1–8、直达/中转枚举、船公司代码、方案编码字符集。
- 客户端通过 `src/client.js` + `src/styles.css` 构建为 `client.js`，注册 `main` 与 `sidebar.panellist` 槽位，使用 DSH 主题变量 `--dsw-alias-*`；工作台“发起对话”使用当前 DSH 客户端 `sessions.create / using / beginSubmission / prompt` 与 `uiWorkspace.openSession`，失败时把指令填回输入框并尝试复制到剪贴板。

## 授权与依赖

- 插件内嵌 `engine/skills/` 的四个 Skill 目录同时用于 Skill 注册、模型工具与页面数据引擎，直接在子进程中调用其包装器：
  - 运输计划：`engine/skills/juslink-4pl-transport-plan/scripts/juslink-4pl-env`，令牌顺序：DSH 凭证库 `refs.JUSLINK_4PL_UAT_TOKEN` → 本机受保护文件 `~/.config/juslink-4pl-uat/token`（0600）→ 环境变量 `JUSLINK_4PL_UAT_TOKEN`（仅前两者都不存在时）。
  - 订舱协同：`engine/skills/jusgo-booking-uat/scripts/jusgo-booking-uat-env`，优先 DSH 凭证库 `refs.JUSGO_BOOKING_UAT_TOKEN`，仅凭证库无值时回退环境变量 `JUSGO_BOOKING_UAT_TOKEN`（避免继承旧环境变量覆盖最新凭证）。
  - 船期（UAT）：`engine/skills/jusgo-schedule-uat/scripts/jusgo-schedule-uat-env`，优先 DSH 凭证库 `refs.JUSGO_SCHEDULE_UAT_TOKEN`，仅凭证库无值时回退环境变量 `JUSGO_SCHEDULE_UAT_TOKEN`；不读取生产变量 `JUSGO_SCHEDULE_PROD_TOKEN`。
  - 天眼：不调用 Python 脚本；由 Host `lib/engine.mjs` 使用 Node `fetch` 直接请求天眼契约中的只读端点（`page-search` 及 V1 详情、containers、warning-history、track-detail、destination-arrival-analysis）。Key 按顺序取自环境变量 `JUSDA_ICHIAN_API_KEY` → DSH 凭证库 `refs.JUSDA_ICHIAN_API_KEY`（可由工作台「配置授权 Key」写入，每次调用重新读取）→ 独立/内嵌 `jusda-ichian-platform/SKILL.md` 配置行；网关与服务名读取 `platform-connection.json`（当前 `environment: uat`，`https://uat.jusda.ai/api/` + `sky-vigil-service`），请求带 `Authorization: Bearer <Key>`、`clientId: sky_vigil`、`json`，`redirect: 'error'`，不跟随重定向、不打印 Key；仅调用只读接口，不调用 subscribe/resubscribe/cancel/share/update-booking-no 等写入。
- 令牌只在子进程环境中注入，不打印、不作为命令行参数传递、不出现在路由响应中；状态检测仅返回 `configured` 与来源类别。
- 运行需要 Python 3.9+。macOS/Linux 默认查找 `/usr/bin/python3` 等常见路径；Windows 按 `py`（python.org 安装包自带启动器）→ `python` → `python3` 顺序探测，并自动跳过微软商店的 `python3` 占位符（其输出 "Python was not found…" 不会作为数据返回）；也可以用环境变量 `JUSGO_SKILL_PYTHON` / `JUSGO_TMS_PYTHON` 指定解释器。全部探测失败时接口返回 `PYTHON_NOT_FOUND` 与中文安装指引，60 秒后自动重试探测，无需重启。
- 本插件自身注册四个 Skill，对话“发起对话”不依赖任何其他技能插件；原 `jusgo-skill-hub` 已停用并移除，其源码目录仅作历史备份保留。

## 构建与测试

```sh
NODE="$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"
"$NODE" build.mjs                     # src/ -> client.js
"$NODE" --check index.js && "$NODE" --check lib/engine.mjs && "$NODE" --check lib/catalog.mjs && "$NODE" --check lib/tools.mjs && "$NODE" --check client.js
"$NODE" --test tests/*.test.mjs       # 离线：engine 13 项 + 合并后的 Skill 注册/工具/授权/清单 12 项 + 授权 Key 配置卡 1 项（共 26 项）
(cd engine/skills/jusgo-booking-uat && python3 -B validation/test_cli.py)  # 订舱 CLI 离线 22 项
python3 -X utf8 -B workbench/tests/test_bridge.py  # 本地协同台离线测试（模拟 CLI，不写 UAT）
```

## 已知边界与后续

- DSH 插件仍面向“只读 TMS 工作台 + Skill 受控写入”；订舱写命令只在 `workbench/` 的应用层流程中经过预览、勾选核对与弹窗二次确认后执行 `order-create` 草稿写入，其他写命令仍按 Skill 的 CLI 流程执行——先向用户展示目标与请求体并取得明确同意，再传 `--confirm`（高危另传 `--force`）。157 个通用写接口和 `order-create` 部署/权限状态以 UAT 实时返回为准，现有 Skill 的门禁与防重规则不能被绕过。
- 船期时间字段按接口返回原值展示，未做时区换算；航班/班次不承诺舱位，不代表订舱承诺。
- 在途跟踪支持天眼数据与订舱进度切换：天眼当前指向 **UAT** 网关（`https://uat.jusda.ai/api/`），使用 UAT API Key；已通过契约测试与 UAT 只读接口验证。天眼订阅与 JusGo 订舱不做自动单号关联，不假设两者属于同一来源/租户；天眼详情字段对未知 DTO 做自适应展示，实际字段以接口返回为准。
- 工作台只读数据由 4PL UAT、JusGo UAT 订舱、JusGo UAT 船期与准时达智链 UAT 天眼实时返回；UAT 数据含测试数据，不代表生产业务现状。
- DSH 插件页面的可视化验证仍受本机 CUA 屏幕录制/辅助功能权限限制；已通过构建、语法、槽位注册、路由接口真实只读联调与自动化测试验证。`workbench/` 本地协同台则已通过无头浏览器截图与交互脚本验证。
