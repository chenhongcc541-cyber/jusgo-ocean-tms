# 订舱协同 Skill 验收场景（UAT）

下表用于检查自然语言路由与结果解读。本 skill 共 208 个子命令（50 个只读查询 + 158 个写命令：`order-create` + 157 个写接口命令）。2026-12-28 实测 36 个只读子命令、2026-12-30 实测新增 14 个只读子命令，累计 50 个只读子命令各至少一次返回退出码 0；`order-create`（第 51 个子命令，创建订舱单）**未做真实建单实测**，157 个写接口命令**均未对 UAT 执行真实写入**，均仅完成离线测试（22 项全过）与 yaml/`api-docs` 路径核对；写命令必须传 `--confirm`，41 个高危命令还须 `--force`，执行前须向用户展示目标对象与请求体并取得明确同意，真实写入前须用户确认。业务前置失败（退出码 4）包括 `entity-match`、未指定货代订单的 `open-order-review`、非异常节点的 `exception-suggestions`、不存在运单或订舱单的 `booking-result`/`shipment-detail`/`shipment-full-detail`/`shipment-container-info`/`shipment-packing-details`/`trucking-order-list`、不存在的邮件解析记录 `mail-record-detail`。样例名称与 ID 不保证长期有效。

| 场景 | 预期行为 |
| --- | --- |
| “查一下订舱主体列表” | 调用 `entity-search --page 0 --size 20`；`success:true`、`totalElements:0` 时说明当前无订舱主体数据，不推断全库无数据 |
| “订舱主体下拉有哪些选项” | 调用 `entity-dropdown`；返回 `code`/`name` 数组，不分页 |
| “按代码 E1、船东 MSK、EDI 匹配订舱主体” | 调用 `entity-match --code E1 --carrier-code MSK --booking-method EDI`；返回 `ENTITY_NOT_FOUND`（退出码 4）时说明 UAT 当前无订舱主体数据，不是接口故障 |
| “查 BL_NO 含 BL123 的订舱结果” | 调用 `result-search --type BL_NO --keyword BL123 --page 0 --size 20`；空分页时说明当前条件无记录 |
| “查马士基的订舱供应商” | 调用 `supplier-search --entity-type CARRIER --name 马士基 --page 0 --size 20`；按 `totalElements` 说明总量 |
| “看下订舱任务统计概览” | 调用 `task-statistics`；`data:{}` 时说明服务端未返回统计字段，不推断为 0 |
| “查订舱任务监控看板列表” | 调用 `task-monitor-search --page 0 --size 20`；可带 `--task-status`、`--keyword`、`--type` |
| “查邮件订舱配置” | 调用 `email-config-search --enabled true --page 0 --size 20` |
| “查蛇口到洛杉矶的订舱单” | 调用 `order-search --port-of-loading 蛇口 --port-of-discharge USLAX --page 0 --size 20` |
| “新建一张订舱单（蛇口到洛杉矶，货主 XX…）” | 先按 `BookingOrderDTO` 整理拟提交请求体并展示给用户确认，再写入 JSON 文件并以 `order-create --file <路径> --confirm` 执行；默认创建草稿（`submit=false`），用户明确要求直接提交才加 `--submit`；成功返回新订舱单整数 ID，可用 `order-detail --id <新ID>` 回查；未传 `--confirm` 时返回 `CONFIRM_REQUIRED`（退出码 2，不发请求），不自动重试或批量建单 |
| “订舱单状态是 BOOKING 的有哪些” | 调用 `order-search --status BOOKING`；多选时重复 `--statuses` |
| “查订单 BK202611130010 的详情” / “查订舱单 6191764002315190272” | 调用 `order-detail --id 6191764002315190272`；按返回的 `status`/`subStatus`、当事人、港口、集装箱等说明 |
| “各状态订舱单各有多少” | 调用 `order-status-count`（可带与 `order-search` 相同筛选）；返回各状态计数与 `totalCount`，不把 `totalCount` 与当前页条数混用 |
| “本月订了多少单 / 已放舱多少 TEU” | 调用 `order-statistics`；`yearOnYearGrowth:null` 时说明服务端无同比值，不解释为 0 |
| “最近更新了哪些订舱单” | 调用 `order-recent-updated --limit 10`；带日期时传 `--date YYYY-MM-DD` |
| “按船期方案编码取预填数据” | 调用 `order-schedule-prefill --solution-code <编码>`；返回字段全 `null` 时说明未匹配到方案，不当作有效订舱单 |
| “这张订舱单有哪些回执 / 货代报价” | 调用 `receipt-list --booking-order-id <ID>`（可选 `--receipt-type QUOTE`）；按货代分组说明，空数组时说明该类型无回执 |
| “这张订舱单有几条回执” | 调用 `receipt-count --booking-order-id <ID>`；`data` 直接是整数 |
| “看下回执 6191777385433284609 的详情” | 调用 `receipt-detail --booking-order-id <ID> --receipt-id <回执ID>`；说明回执类型、状态、费用与是否可确认 |
| “这几个订舱单运输进度怎么样” | 调用 `progress-statistics --booking-order-ids <ID1>,<ID2>` 看汇总，必要时 `progress-batch` 看明细；`noShipmentsBookings` 表示无运单数 |
| “订舱单 BK202611130010 的运输进度” | 调用 `progress-order --booking-order-id 6191764002315190272`；`status:NO_SHIPMENTS` 时说明该单尚无运单 |
| “运单 6191800561076813824 的节点进度概览” | 调用 `progress-overview --biz-type SHIPMENT --biz-id 6191800561076813824`；传 `BOOKING` 报 `SHIPMENT_NOT_FOUND` 时说明该接口按运单维度查询 |
| “运单 6191800561076813824 的订舱结果 / SO 号、截港时间、截止时间” | 调用 `booking-result --shipment-id 6191800561076813824`；说明承运人、SO/BL、船名、港口、ETD/ETA、各截止时间与关联邮件摘要；`containerCostGroups:null` 说明暂无确认回执费用明细，不当作 0 费用 |
| “订舱单 6191764002315190272 的放舱结果” | 调用 `booking-result --booking-order-id 6191764002315190272`；返回的是该单关联运单的订舱结果；`SHIPMENT_NOT_FOUND`（订舱单下暂无关联运单）时说明该单尚无运单，不当作接口故障 |
| “查运单 6191800561076813824 的详情 / 订舱单 BK202611130010 的运单” | 调用 `shipment-detail --shipment-id 6191800561076813824` 或 `--booking-order-id 6191764002315190272`；说明运单号、状态、SO/BL、承运人、船名航次、港口、ETD/ETA 与截止时间；`SHIPMENT_NOT_FOUND` 时说明运单不存在或订舱单下暂无关联运单 |
| “看这张运单和订舱单的聚合详情” | 调用 `shipment-full-detail --shipment-id <运单ID>`；补充说明收发货方、`containers`（含 `items`、确认状态、VGM）、`transits`、`actualPackingSummary`、`receiptId`/`confirmedReceiptId`/`packingImportFileId`；空字段原样转述 |
| “查 BOOKED 状态的运单 / 某货代的运单列表” | 调用 `shipment-list --status BOOKED --forwarder-id 6190205942799024128 --page 0 --size 20`；按 `totalElements` 说明总量；`status` 只接受 8 个运单状态枚举 |
| “系统里有哪些航线” | 调用 `shipment-routes`；按原样列出 `{portOfLoading, portOfDischarge}`，存在重复组合时不去重 |
| “运单 6191800561076813824 的集装箱信息” | 调用 `shipment-container-info --shipment-id 6191800561076813824`；说明 `summary`（总重、体积、件数、箱型汇总、当前状态）与 `containers`（柜号、箱型箱量、封条、确认状态、数据来源） |
| “看这票的实际装箱明细 / 货物行” | 调用 `shipment-packing-details --shipment-id <运单ID>`，指定箱时加 `--container-id 6191819304314093568`；不传 `containerId` 时说明默认返回第一个集装箱（`currentContainerId`）；货物行分页总数看 `items.totalElements` |
| “查 SI/VGM 选择列表 / BK202611130010 的 SI/VGM 运单” | 调用 `shipment-si-vgm-search --keyword BK202611130010 --checked-shipment-numbers BK202611130010-01 --page 0 --size 20`；说明 SO 号、船名航次、SI/VGM 截止时间与是否在已勾选列表中；本行只查列表，提交或确认 SI/VGM 用写命令 `si-vgm-action`，须用户明确要求并展示确认 |
| “查单证管理列表 / 订舱单 BK202611130010 的单证” | 调用 `shipment-document-search --booking-number BK202611130010 --page 0 --size 20`；本行只查单证列表，不推断单证文件内容；单证写操作须用户明确要求并按写命令展示确认流程执行 |
| “查运单动态追踪节点 / BK202611130010 的追踪节点” | 调用 `shipment-node-search --booking-number BK202611130010 --page 0 --size 20`；按运单说明港口、ETD/ETA 与 `nodeInstances` 中的节点编码、状态与时间 |
| “查运单 6191800561076813824 的派车单” | 调用 `trucking-order-list --shipment-id 6191800561076813824` 或 `--booking-order-id 6191764002315190272`；说明派车单号、状态、提柜/截港时间与地址、司机车牌、节点；本行只查询，创建派车单或改状态用 `trucking-create`/`trucking-status-update`，须用户明确要求并展示确认 |
| “查订舱结果列表 / 订舱任务结果” | 区分：任务级结果列表用 `result-search`（可带 `--type`、`--keyword`）；单张运单的放舱结果用 `booking-result`。`booking-result` 两项都不传时报 `MISSING_PARAM`（退出码 2） |
| “用 OpenAPI 复核订舱单 6191764002315190272” | 调用 `open-order-review --id 6191764002315190272`；返回 `FORWARDER_NOT_SPECIFIED` 时说明该单未指定货代 |
| “查 BOOKING 类业务节点列表” | 调用 `node-search --biz-type BOOKING --page 0 --size 20`；按 `totalElements` 说明总量 |
| “查订舱单 6191764002315190272 带预警的节点” | 调用 `node-alerts --booking-order-id 6191764002315190272`；按 `businessNodes`、`warningAlerts` 说明 |
| “查节点 DRAFT 的操作日志” | 调用 `node-operation-logs --biz-type BOOKING --biz-id 6061663077774450688 --node-code DRAFT`；空数组说明暂无日志 |
| “看这个运单有没有异常节点 / 怎么处理” | 先 `exception-nodes --biz-type SHIPMENT --biz-id <运单ID>`；有异常节点再 `exception-suggestions` 取建议；无异常为空数组，`INVALID_NODE_STATUS` 说明节点非异常状态 |
| “查业务节点定义 / 节点配置统计” | 调用 `node-definition-search`（分页）或 `node-definition-statistics`；`nodeDefId:null` 按原样转述 |
| “查节点定义 6014157363681530020 详情” | 调用 `node-definition-detail --node-def-id 6014157363681530020`；不存在时转述 `NODE_DEFINITION_NOT_FOUND` |
| “查货代公司列表 / 成都富泰通详情” | `forwarder-search --company-type FORWARDER --page 0 --size 20`；详情用 `forwarder-detail --id 6090611286199595008` 或 `forwarder-detail-by-email --email tang_c_c@163.com` |
| “给 FORWARDER 常用邮箱” | 调用 `forwarder-common-emails --company-type FORWARDER`；返回字符串数组，按原样列出 |
| “查邮件解析记录 / PENDING 的解析记录” | 调用 `mail-record-search --processing-status PENDING --page 0 --size 20`（可加 `--keyword`、收件时间范围、`--ai-confidence-level`、`--sender-email`）；列出主题、发件人、收件时间、处理状态、AI 置信度 |
| “邮件解析记录各状态有多少条” | 调用 `mail-record-status-count`（可带与 `mail-record-search` 相同筛选）；返回 `pendingCount`/`createdCount`/`ignoredCount`/`totalCount`，说明是按当前筛选条件统计 |
| “看邮件解析记录 6196910412517998593 的详情” | 调用 `mail-record-detail --id 6196910412517998593`；说明主题、发件人、`attachmentInfo`、`extractedData`、`mailThread`；不存在时转述 `MAIL_ANALYSIS_RECORD_NOT_FOUND` |
| “这条邮件解析记录生成的订舱单” | 调用 `mail-record-booking-order --id 6196910412517998593`；`id`/`orderNumber`/`status` 为 `null` 时说明解析草稿尚未生成订舱单，不当作有效订舱单 |
| “导入任务 1 的状态” | 调用 `import-task-detail --id 1`；只读状态，不发起导入 |
| 用户要求查看明文密码 | 说明只读且不提供明文；`portalPassword` 等字段由 CLI 掩码为 `******` |
| “提交订舱单 / 取消订舱单 / 删除订舱单” | 先展示目标订舱单 ID、操作与将发送的请求体并取得用户明确同意，再执行 `order-submit --id <ID> --confirm`、`order-cancel --id <ID> --confirm --force`、`order-delete --id <ID> --confirm --force`；未传 `--confirm` 报 `CONFIRM_REQUIRED`，高危未传 `--force` 报 `FORCE_REQUIRED`（退出码 2，不发请求）；不批量执行、不自动重试；服务端业务失败按原样转述 |
| “确认订舱单回执 / 提交回执 / 修改回执费用” | 如 `order-confirm --id <ID> --receipt-id <回执ID> --file costs.json --confirm`（请求体为 `CostDetail` 数组）、`receipt-create --booking-order-id <ID> --file receipt.json --confirm`（`ReceiptDTO`）、`receipt-cost-update --receipt-id <ID> --file cost.json --confirm`；先展示目标与 JSON 字段，未知字段/缺必填/类型不符在本地拦截（退出码 2） |
| “提醒货代上传单证 / 催办货代” | 如 `document-checklist-notify-forwarder --checklist-item-id <ID> --shipment-id <ID> --json '{"forwarderEmail":"..."}' --confirm --force`（路径参数 + 查询参数 + `NotifyForwarderDTO` 请求体，高危需 `--force`）；先展示目标、收件邮箱与内容并取得明确同意 |
| “创建运单 / 通过订舱单创建运单 / 导入实际装箱明细” | 如 `shipment-create --file shipment.json --confirm`、`shipment-create-from-booking --booking-order-id <ID> --file shipment.json --confirm`、`shipment-packing-details-import --shipment-id <ID> --json '{"file":"..."}' --confirm`；先展示请求体并取得明确同意；仅执行创建/导入，不包含导出 |
| “批量更新装柜信息 / 更新运单节点时间” | 如 `shipment-container-update --shipment-id <ID> --file containers.json --confirm`（`UpdateContainerCommand` 数组）、`external-data-node-times-update --biz-type SHIPMENT --biz-id <ID> --file nodes.json --confirm`（`NodeTimeUpdateDTO` 数组）；数组元素按对应 DTO 校验，空数组/元素类型不符本地拦截（退出码 2） |
| “确认或驳回 SI/VGM / 修改单证或预警规则 / 租户单证配置 / 主数据结构化” | 对应写命令已按 yaml 全量接入：如 `si-vgm-action --id <ID> --idempotency-key <幂等键> --json '{"decision":"ACCEPT","documentType":"SI","version":"1"}' --confirm`（必带请求头 `Idempotency-Key`，属集成类）；先展示目标与请求体并取得明确同意；属集成/内部/演示类 tag 的命令仅在用户明确要求时调用；未实测命令按返回结果如实报告，不推断写入成功 |
| “提交订舱需求 / 询价报价 / 数字人订舱” | 对应写命令已提供（如 `requirement-create`、`inquiry-create` 等），但 UAT `api-docs` 无对应路径（已知 404），调用返回 HTTP 404（退出码 4）时如实说明 UAT 未部署该接口，不切换其他服务重试 |
| 用户要求导出装柜单 / 发 EDI / 生成 PDF / 查提单 | 说明不在本 skill 范围：`GET /shipments/packing-details/export` 返回 xlsx 二进制未纳入，`sharp-tdoc` 未在 UAT 部署，EDI/PDF/提单无对应接口；`shipment-container-export`（`POST /shipments/export-container-info`，异步 Excel）仅为写命令，不代表已生成导出文件 |
| “用船期查一下蛇口到洛杉矶的班次” | 说明本 skill 只查订舱协同，不查询船期，不改用船期技能 |
| 令牌缺失、`Bearer` 前缀写进变量、401/403、`API_KEY_INVALID`、重定向或网络超时 | 缺失/格式错误本地退出码 2 且不发请求；401/403/`API_KEY_INVALID` 退出码 3，提示核对 UAT Key；重定向不跟随；网络失败不自动重试 |
| 任意接口返回 404、5xx 或响应结构不符 | 如实报告状态码/错误信息与退出码，不切换生产或其他服务重试 |
