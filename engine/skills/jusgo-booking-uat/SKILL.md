---
name: jusgo-booking-uat
description: 通过随包 CLI 查询并操作 JusGo UAT 环境订舱协同，共 208 个子命令：50 个实测可通的只读查询（booking-digital-agent-service 的订舱主体/订舱结果/供应商/任务统计与监控/邮件订舱配置，与 ai-booking-collaboration 的订舱单、回执、运输进度、订舱结果、运单、节点与节点定义、货代公司、邮件解析记录、派车单、导入任务等查询），以及 158 个写命令（创建订舱单 order-create；另有 157 个按 ai-booking-collaboration-api.yaml 全量接入的写接口，覆盖订舱单提交/确认/取消/撤回/重订/合并/更新、回执提交与修改、运单创建/关联/状态/阶段/集装箱、派车单、业务节点、节点定义、邮件解析记录、货代公司、单证上传/封版/发送/催办/预警、单证配置、预警规则/事件/实例、订舱需求、询价、SI/VGM 裁决、外部数据与集成回调）。所有写命令须传 --confirm，41 个高危命令另须 --force，请求体按对应 DTO 顶层字段白名单与必填字段本地校验；157 个写接口尚未对 UAT 做真实写入实测，集成/内部/演示类接口仅在用户明确要求时使用。不用于提单与单证中心（sharp-tdoc 未部署）、EDI、PDF 预览、xlsx 导出与船期查询。
---

# JusGo 订舱协同查询与写操作（UAT）

| 项目 | 说明 |
| --- | --- |
| 执行入口 | 随包 `scripts/jusgo-booking-uat`，需要 Python 3.8+，不额外安装依赖 |
| 业务范围 | 订舱协同 208 个子命令：50 个只读查询 + 158 个写命令（建单命令 `order-create` + 157 个写接口命令，见 [写接口命令](references/booking/write-api.md)） |
| 接入环境 | UAT；见 [连接配置](references/platform-connection.md) |
| 鉴权 | 从宿主安全环境变量 `JUSGO_BOOKING_UAT_TOKEN` 读取 UAT Bearer 令牌；见 [凭证配置](references/get-token.md) |

## 工作流

1. 识别用户意图：处理下表 50 类订舱协同只读查询、`order-create` 创建订舱单，以及 [写接口命令](references/booking/write-api.md) 中的 157 个写命令。提单与单证中心（`sharp-tdoc` 未部署）、EDI、PDF 预览、xlsx 导出、船期等一律说明不在本 skill 范围。
2. 按需读取 [业务指南](references/booking/guide.md)、[HTTP 合同](references/booking/http-api.md)、[写接口命令](references/booking/write-api.md) 和 [CLI 用法](references/cli-usage.md)。
3. 通过随包 CLI 执行对应子命令。未安装 Python、无法执行命令、令牌缺失或权限失败时如实报告。不切换环境或账号，不绕过 CLI 改发其他请求，不改用船期技能。
4. 用户明确要求新建订舱单时：先整理并将要提交的 `BookingOrderDTO` 请求体（发货方/收货方、起运港/目的港、货代、货物、ETD 等）展示给用户确认，再写入 JSON 文件并用 `order-create --file <路径> --confirm` 执行；默认仅创建草稿（`submit=false`），只有用户明确要求直接提交时才传 `--submit`。不得在用户未要求时主动建单，也不得自动循环重试建单。
5. 用户明确要求其他写操作（提交/确认/取消/删除/启停/更新/发送/催办/导入等）时：先在 [写接口命令](references/booking/write-api.md) 找到对应子命令并用 `--help` 核对路径参数、查询参数与请求体 DTO 字段；把目标对象、参数与将提交的请求体展示给用户并取得明确同意后再执行。所有写命令必传 `--confirm`，41 个高危命令（HTTP DELETE 及取消/关闭/拒绝/忽略/撤回/中止/合并/重订/解封/批量封版/发送邮件/催办/提醒类）还必须传 `--force`；不得连续批量执行，不得绕过门禁，失败后不自动重试或换接口重放。标注为集成/内部/演示类的接口非人工业务首选，仅在用户明确要求时调用；157 个写命令均未对 UAT 做真实写入实测，已知 404 路径（`/booking-requirements/*`、`/booking-inquiry/*`、`/booking-orders/{id}/digital-booking` 等）调用会返回退出码 4，如实说明未部署。
6. 检查退出码并按 [公共规则](references/common-rules.md) 解读 JSON。空结果只描述当前条件下无数据，不推断全库无数据。

## A. 订舱代理服务（`booking-digital-agent-service`，8 个）

| 用户意图 | 子命令 | 关键参数与区分 |
| --- | --- | --- |
| 查订舱主体列表（分页） | `entity-search` | 可选 `--keyword`、`--status`（ENABLED/DISABLED）、`--booking-method`（EDI/RPA/EMAIL）；分页 |
| 要订舱主体下拉选项 | `entity-dropdown` | 可选 `--keyword`、`--status`、`--booking-method`；返回 `code`/`name` 列表，不分页 |
| 按订舱主体代码 + 船东代码 + 订舱方式匹配 | `entity-match` | `--code`、`--carrier-code`、`--booking-method` 三项必填；UAT 当前无主体数据，返回 `ENTITY_NOT_FOUND`（退出码 4） |
| 查订舱结果 | `result-search` | `--keyword`、`--type`、`--booking-method`、`--internal-status`、`--created-time-from`、`--created-time-to`；分页 |
| 查订舱供应商 | `supplier-search` | `--entity-type`（CARRIER/FORWARDER）及 `--name`、`--code`、`--country`、`--state`、`--city`、`--contact`、`--email`；分页 |
| 看订舱任务统计概览 | `task-statistics` | `--keyword`、`--type`、`--task-status`、`--created-time-from`、`--created-time-to`；不分页 |
| 查订舱任务监控看板列表 | `task-monitor-search` | 与 `task-statistics` 同样筛选条件，另加分页 |
| 查邮件订舱配置 | `email-config-search` | `--supplier-type`、`--supplier-keyword`、`--site`、`--enabled`（true/false）；分页 |

## B. 订舱协同服务（`ai-booking-collaboration`，200 个：42 个只读查询 + 158 个写命令）

| 用户意图 | 子命令 | 关键参数与区分 |
| --- | --- | --- |
| 查订舱单列表（分页） | `order-search` | 状态 `--status`/`--statuses`、`--port-of-loading`/`--port-of-discharge`、`--etd-start/--etd-end`、`--created-time-start/--created-time-end`、`--order-number`、`--po-number`、`--so-number`、`--forwarder-id`、`--forwarder-email`、`--requirement-no`、`--carrier-name`、`--cy-cutoff-start/--cy-cutoff-end`、`--responsible-person`、`--shipper-country-code`、`--shipper-continent-name`、`--consignee-country-code`、`--consignee-continent-name`、`--branch`；分页 |
| 创建订舱单（写操作，默认草稿） | `order-create` | `--file <json>` 或 `--json '<json>'` 二选一传入 `BookingOrderDTO`（69 个字段，未知字段与类型不符本地拦截）；`--confirm` 必传，否则本地退出码 2 不发请求；默认 `submit=false` 仅创建草稿，用户明确要求直接提交才传 `--submit`；成功返回新订舱单 ID（整数），可再用 `order-detail --id <ID>` 回查 |
| 看某一订舱单详情 | `order-detail` | `--id` 必填（订舱单 ID） |
| 统计各状态订舱单数量 | `order-status-count` | 筛选条件同 `order-search`，不分页，返回各状态计数与 `totalCount` |
| 看订舱单统计概览 | `order-statistics` | 无参数；返回本月单量、同比环比、已放舱 TEU、当日待处理预警数 |
| 查最近更新的订舱单 | `order-recent-updated` | 可选 `--date YYYY-MM-DD`、`--limit`（1–200）；返回分页对象 |
| 按船期方案编码取订舱单预填数据 | `order-schedule-prefill` | `--solution-code` 必填；返回订舱单详情形状，未匹配时字段全为 `null` |
| 查订舱回执列表 | `receipt-list` | `--booking-order-id` 必填；可选 `--receipt-type`（ACCEPT/REJECT/QUOTE/CONFIRM/SPACE_RELEASE）；按货代分组 |
| 查订舱回执数量 | `receipt-count` | `--booking-order-id` 必填；`data` 为整数 |
| 看某条回执详情 | `receipt-detail` | `--booking-order-id`、`--receipt-id` 均必填 |
| 多个订舱单运输进度统计 | `progress-statistics` | `--booking-order-ids` 必填，可逗号分隔或重复 |
| 多个订舱单运输进度批量查询 | `progress-batch` | `--booking-order-ids` 必填，可逗号分隔或重复；返回数组 |
| 单个订舱单运输进度 | `progress-order` | `--booking-order-id` 必填 |
| 业务实体节点进度概览 | `progress-overview` | `--biz-type`、`--biz-id` 必填；UAT 实测 `SHIPMENT` + 运单 ID 可用，`BOOKING` 返回 `SHIPMENT_NOT_FOUND` |
| 查运单或订舱单的订舱结果（订舱确认） | `booking-result` | `--shipment-id` 或 `--booking-order-id` 至少传一项，同时传时运单 ID 优先；返回承运人、SO/BL、船名航次、港口、ETD/ETA 与各截止时间、按箱型分组的费用 `containerCostGroups`、关联邮件 `mailRecord`；ID 不存在或订舱单无关联运单返回 `SHIPMENT_NOT_FOUND`（退出码 4） |
| 查运单详情 | `shipment-detail` | `--shipment-id` 或 `--booking-order-id` 至少一项，同时传时运单 ID 优先；返回单号、状态、SO/BL、承运人、船名航次、港口、ETD/ETA/ATD/ATA、截止时间、收/还柜地址；不存在返回 `SHIPMENT_NOT_FOUND` |
| 查运单与订舱单聚合详情 | `shipment-full-detail` | 参数同 `shipment-detail`；在运单详情上补充收发货方、货物与体积重量、`containers`（装箱明细 `items`、确认状态、VGM）、`transits`、`actualPackingSummary`、`receiptId`、`confirmedReceiptId`、`packingImportFileId` 等 |
| 查运单列表（分页） | `shipment-list` | 可选 `--status`（BOOKED/LOADED/DEPARTED/IN_TRANSIT/ARRIVED/CLEARED/DELIVERED/CANCELLED）、`--forwarder-id`；分页 |
| 查航线列表 | `shipment-routes` | 无参数；返回 `{portOfLoading, portOfDischarge}` 数组（UAT 存在重复的起运港/目的港组合，按原样转述） |
| 查运单集装箱信息页 | `shipment-container-info` | `--shipment-id` 或 `--booking-order-id` 至少一项；可选分页；返回 `summary`（总重/体积/件数/箱型汇总/当前状态）与 `containers`（柜号、箱型箱量、封条、确认状态、VGM、事件） |
| 查运单实际装箱明细 | `shipment-packing-details` | `--shipment-id` 或 `--booking-order-id` 至少一项；可选 `--container-id`（不传返回第一个集装箱）与分页；返回 `containers` 与分页货物行 `items` |
| SI/VGM 运单选择列表 | `shipment-si-vgm-search` | `--keyword`、`--consignee-name`、`--pol`/`--pod`、`--vessel-voyage`、`--so-number`、`--mbl-number`、`--booking-number`、SI/VGM 截止时间范围、发货方/收货方国家与大洲、`--branch`、`--checked-shipment-numbers`（可重复）；分页 |
| 单证管理列表搜索 | `shipment-document-search` | `--shipment-number`、`--booking-number`、`--pol`/`--pod`、`--update-time-start/--update-time-end`、`--stage`、`--alert-level`；分页；只查列表，不含单证中心写操作 |
| 运单动态追踪节点查询 | `shipment-node-search` | `--booking-number`、`--port-of-loading/--port-of-discharge`、ETD/ETA/ATD/ATA 与更新时间范围；分页；每条运单含 `nodeInstances` |
| OpenAPI 订舱单复核 | `open-order-review` | `--id` 必填；未指定货代的订单返回 `FORWARDER_NOT_SPECIFIED`（退出码 4） |
| 查业务节点实例 | `node-search` | `--biz-type`、`--biz-id`、`--node-code`、`--node-name`、`--node-category`、`--node-status`、`--node-statuses`、`--is-mandatory`、计划/实际/创建时间范围、`--operator-user-name`；分页 |
| 查带预警的业务节点 | `node-alerts` | 可选 `--shipment-id`、`--booking-order-id`、`--biz-type`；建议至少传一项 |
| 查节点操作日志 | `node-operation-logs` | `--biz-type`、`--biz-id`、`--node-code` 均必填；返回数组 |
| 查业务实体异常节点 | `exception-nodes` | `--biz-type`、`--biz-id` 必填；无异常时返回空数组 |
| 查异常节点处理建议 | `exception-suggestions` | `--biz-type`、`--biz-id`、`--node-code` 均必填；节点非异常状态返回 `INVALID_NODE_STATUS`（退出码 4） |
| 查业务节点定义列表 | `node-definition-search` | `--cargo-type`、`--is-active`、`--node-code`、`--node-name`、`--node-name-en`、`--node-category`、`--applicable-stage`、`--is-mandatory`；分页，默认按 `nodeSequence,ASC` |
| 看业务节点定义配置统计 | `node-definition-statistics` | 无参数；返回定义总数、启用数、强制/可选节点数、FCL/LCL 数 |
| 看某一节点定义详情 | `node-definition-detail` | `--node-def-id` 必填；UAT 实测返回体中 `nodeDefId` 为 `null` |
| 查货代公司列表 | `forwarder-search` | `--company-name`、`--contact-person`、`--contact-phone`、`--email`、`--keyword`、`--company-type`（FORWARDER/TRUCKING）、`--collaboration-mode`（SYSTEM_BINDING/EMAIL_COLLABORATION）；分页 |
| 看货代公司详情 | `forwarder-detail` | `--id` 必填（货代公司 ID） |
| 按邮箱查货代公司详情 | `forwarder-detail-by-email` | `--email` 必填 |
| 查货代常用邮箱 | `forwarder-common-emails` | `--company-type`（FORWARDER/TRUCKING）必填，可选 `--limit`；`data` 为字符串数组 |
| 查邮件解析记录列表 | `mail-record-search` | `--keyword`、`--receive-time-start/--receive-time-end`、`--ai-confidence-level`、`--processing-status`、`--sender-email`；分页 |
| 统计邮件解析记录各状态数量 | `mail-record-status-count` | 筛选条件同 `mail-record-search`，不分页；返回 `pendingCount`/`createdCount`/`ignoredCount`/`totalCount` |
| 看邮件解析记录详情 | `mail-record-detail` | `--id` 必填；返回主题/发件人/收件时间、`extractedData` 抽取字段与置信度、`attachmentInfo`、`mailThread` 等；不存在返回 `MAIL_ANALYSIS_RECORD_NOT_FOUND`（退出码 4） |
| 按邮件解析记录取订舱单 | `mail-record-booking-order` | `--id` 必填；返回该记录对应的订舱单详情形状（解析草稿，未建单时 `id`/`orderNumber` 为 `null`，含 `mailAnalysisRecordId`） |
| 查派车单列表 | `trucking-order-list` | `--shipment-id` 或 `--booking-order-id` 至少一项；返回数组（`truckingOrderNo`、`status`、提柜/截港时间与地址、司机车牌、节点等）；只查询，不创建或改状态 |
| 查导入任务状态 | `import-task-detail` | `--id` 必填（导入任务 ID，由导入类写接口返回） |

## C. 写接口命令（157 个，按域）

完整命令、方法、路径、参数与请求体 DTO 见 [写接口命令](references/booking/write-api.md)；所有写命令必须 `--confirm`，标 `需 --force` 的 41 个高危命令还必须 `--force`。均未对 UAT 做真实写入实测。

| 域（tag） | 命令数 | 说明 |
| --- | --- | --- |
| 订舱管理 | 21 | 订舱单提交/确认/取消/撤回/重订/合并/更新、状态与时间线、导入、子对象删除 |
| 运单管理 | 17 | 运单创建/关联/状态/阶段/装柜/集装箱确认/海运单 XML 创建/导入 |
| 单证管理 | 16 | 单证上传、封版/解封、发送、催办、分析、确认状态 |
| 订舱需求管理 | 11 | 需求创建/修改/接单/取消/关闭/忽略/报价（UAT 此前探测 404） |
| 外部数据集成接口 | 9 | 船期/节点时间/截止时间更新（集成类） |
| 预警规则管理 | 8 | 预警规则模板与规则项维护、导入、启停 |
| 业务节点定义管理 | 6 | 节点定义增删改、复制、排序、启停 |
| 邮件解析记录管理 | 6 | 邮件解析记录增删改、忽略 |
| 租户单证配置 | 6 | 单证类型配置增删改、排序、启停 |
| 用户接口 | 6 | person 演示接口（集成/演示类） |
| open-api-for-booking | 5 | OpenAPI 拒绝接单/单证审核/创建运单/回写（集成类） |
| 预警事件管理 | 5 | 预警事件增删、已读、关闭、解决 |
| 预警集成接口 | 5 | 预警事件回调（集成类） |
| 预警监测管理（Admin） | 4 | 预警扫描（Admin，内部维护） |
| digital-booking-controller | 3 | 数字人订舱（集成类，UAT 此前探测 404） |
| 业务节点管理 | 3 | 节点初始化、状态与时间更新 |
| 单证预警 | 3 | 单证预警创建、处理、关闭 |
| 派车单管理 | 3 | 派车单创建与状态更新 |
| 货代公司管理 | 3 | 货代公司增删改 |
| 订舱回执管理 | 3 | 回执提交、修改、费用更新 |
| 询价与报价 | 3 | 询价/报价/接受报价（UAT 此前探测 404） |
| 预警实例管理 | 3 | 预警触发、确认、解决 |
| si-vgm-confirmation-controller | 2 | SI/VGM 确认裁决（集成类） |
| 主数据结构化 | 2 | AI 结构化解析与别名回写（集成类） |
| IM订舱对接 | 2 | IM 订舱回调（集成类） |
| 运输异常协作 | 2 | 标记/解决异常节点 |

本 skill 提供 50 个只读查询与 158 个写命令（`order-create` + 157 个写接口），写命令均须 `--confirm`、41 个高危命令另须 `--force`，不预取、不循环查询、不自动重试。原 `sharp-tdoc` 的 `POST /booking-entity-configs/search` 在 UAT 未部署（2026-12-23、12-26、12-28 实测 404），已从本 skill 移除；50 个只读查询均为 2026-12-28、2026-12-30 实测可通的接口。装箱单导出 `GET /shipments/packing-details/export` 返回 xlsx 二进制，未纳入。`order-create` 按 `ai-booking-collaboration-api.yaml` 的 `BookingOrderDTO` 与 UAT `api-docs` 实现（UAT 已暴露 `POST /booking-orders/create`），尚未做真实建单实测；157 个写接口命令按同一 yaml 的写操作全量生成（`scripts/write-registry.json`），同样未做真实写入实测，首次执行前须由用户确认目标对象与请求体。

## 结果展示形式（HTML 交付）

- 查询、分析、对比、统计、报告类结果，默认生成一个自包含 HTML 页面并作为交付物展示，不需要用户在对话中额外要求“按 HTML 展示”；用户明确要求其他形式（Markdown 表格、纯文本等）时以当次要求为准。
- 页面标准：单文件、内联样式与脚本、不引用任何外部网络资源（无 CDN）、自适应布局（320px 起无横向溢出）、兼容浅色与深色主题、界面与内容使用中文；数据需注明来源环境（JusGo UAT）、查询时间与时间口径。
- 简短确认、进度同步、纯代码/命令片段等轻量回复保持普通文本，不为它们生成页面；拿不准时优先按 HTML 处理。
- 本节只改变结果的组织与展示方式，不改变数据边界与写入门禁：空结果如实展示，写入仍必须先预览并取得用户明确同意，页面不回显令牌。
