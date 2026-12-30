# 订舱协同 CLI 用法（UAT）

解压后保留整个 `jusgo-booking-uat/`。以下命令从该目录执行，样例参数只演示语法，不代表 UAT 环境有对应记录。无需向 Agent 提供凭证内容，配置方式见 [凭证说明](get-token.md)。

```bash
python3 scripts/jusgo-booking-uat --help

# A. 订舱代理服务（booking-digital-agent-service，8 个）
python3 scripts/jusgo-booking-uat entity-search --keyword 马士基 --status ENABLED --booking-method EDI --page 0 --size 20 --sort audit.createdTime,desc
python3 scripts/jusgo-booking-uat entity-dropdown --booking-method EDI
python3 scripts/jusgo-booking-uat entity-match --code ENTITY_CODE --carrier-code CARRIER_CODE --booking-method EDI
python3 scripts/jusgo-booking-uat result-search --type BL_NO --keyword BL123 --page 0 --size 20
python3 scripts/jusgo-booking-uat supplier-search --entity-type CARRIER --name 马士基 --page 0 --size 20
python3 scripts/jusgo-booking-uat task-statistics --task-status BOOKING_FAILED
python3 scripts/jusgo-booking-uat task-monitor-search --keyword ONE --type CARRIER_NAME --page 0 --size 20
python3 scripts/jusgo-booking-uat email-config-search --enabled true --page 0 --size 20

# B. 订舱协同服务（ai-booking-collaboration，200 个：42 个只读查询 + 158 个写命令）
python3 scripts/jusgo-booking-uat order-search --status BOOKING --port-of-loading 蛇口 --port-of-discharge USLAX --requirement-no REQ1 --shipper-country-code CN --branch 深圳分公司 --page 0 --size 20

# 写操作：创建订舱单（默认草稿；必须加 --confirm，否则本地退出码 2 不发请求）
python3 scripts/jusgo-booking-uat order-create --file order.json --confirm
python3 scripts/jusgo-booking-uat order-create --json '{"portOfLoading":"CNSHK","portOfDischarge":"USLAX","shipperName":"测试货主"}' --confirm

# 写接口命令（157 个，完整命令/参数/请求体 DTO 见 booking/write-api.md；均未做真实写入实测）
python3 scripts/jusgo-booking-uat order-submit --id 6191764002315190272 --confirm
python3 scripts/jusgo-booking-uat order-delete --id 6191764002315190272 --confirm --force
python3 scripts/jusgo-booking-uat receipt-create --booking-order-id 6191764002315190272 --file receipt.json --confirm
python3 scripts/jusgo-booking-uat document-config-active --id 1 --is-active false --confirm
python3 scripts/jusgo-booking-uat order-confirm --id 6191764002315190272 --receipt-id 6191777385433284609 --file costs.json --confirm
python3 scripts/jusgo-booking-uat si-vgm-action --id 6191800561076813824 --idempotency-key IDEMPOTENCY_KEY --json '{"decision":"ACCEPT","documentType":"SI","version":"1"}' --confirm
python3 scripts/jusgo-booking-uat shipment-sea-waybill-create --file manifest.xml --confirm
python3 scripts/jusgo-booking-uat order-delete --help

python3 scripts/jusgo-booking-uat order-detail --id 6191764002315190272
python3 scripts/jusgo-booking-uat order-status-count --statuses DRAFT --statuses EXCEPTION
python3 scripts/jusgo-booking-uat order-statistics
python3 scripts/jusgo-booking-uat order-recent-updated --date 2026-12-28 --limit 10
python3 scripts/jusgo-booking-uat order-schedule-prefill --solution-code SOLUTION_CODE
python3 scripts/jusgo-booking-uat receipt-list --booking-order-id 6191764002315190272 --receipt-type QUOTE
python3 scripts/jusgo-booking-uat receipt-count --booking-order-id 6191764002315190272
python3 scripts/jusgo-booking-uat receipt-detail --booking-order-id 6191764002315190272 --receipt-id 6191777385433284609
python3 scripts/jusgo-booking-uat progress-statistics --booking-order-ids 6223613985134026752,6191764002315190272
python3 scripts/jusgo-booking-uat progress-batch --booking-order-ids 6223613985134026752 --booking-order-ids 6191764002315190272
python3 scripts/jusgo-booking-uat progress-order --booking-order-id 6191764002315190272
python3 scripts/jusgo-booking-uat progress-overview --biz-type SHIPMENT --biz-id 6191800561076813824
python3 scripts/jusgo-booking-uat booking-result --shipment-id 6191800561076813824
python3 scripts/jusgo-booking-uat booking-result --booking-order-id 6191764002315190272
python3 scripts/jusgo-booking-uat shipment-detail --shipment-id 6191800561076813824
python3 scripts/jusgo-booking-uat shipment-full-detail --booking-order-id 6191764002315190272
python3 scripts/jusgo-booking-uat shipment-list --status BOOKED --forwarder-id 6190205942799024128 --page 0 --size 20
python3 scripts/jusgo-booking-uat shipment-routes
python3 scripts/jusgo-booking-uat shipment-container-info --shipment-id 6191800561076813824 --page 0 --size 20
python3 scripts/jusgo-booking-uat shipment-packing-details --shipment-id 6191800561076813824 --container-id 6191819304314093568 --page 0 --size 20
python3 scripts/jusgo-booking-uat shipment-si-vgm-search --keyword BK202611130010 --checked-shipment-numbers BK202611130010-01 --page 0 --size 20
python3 scripts/jusgo-booking-uat shipment-document-search --booking-number BK202611130010 --page 0 --size 20
python3 scripts/jusgo-booking-uat shipment-node-search --booking-number BK202611130010 --page 0 --size 20
python3 scripts/jusgo-booking-uat open-order-review --id 6191764002315190272
python3 scripts/jusgo-booking-uat node-search --biz-type BOOKING --node-status IN_PROGRESS --page 0 --size 20 --sort nodeSequence,ASC
python3 scripts/jusgo-booking-uat node-alerts --booking-order-id 6191764002315190272
python3 scripts/jusgo-booking-uat node-operation-logs --biz-type BOOKING --biz-id 6061663077774450688 --node-code DRAFT
python3 scripts/jusgo-booking-uat exception-nodes --biz-type SHIPMENT --biz-id 6191800561076813824
python3 scripts/jusgo-booking-uat exception-suggestions --biz-type SHIPMENT --biz-id 6191800561076813824 --node-code BOOKING_CONFIRM
python3 scripts/jusgo-booking-uat node-definition-search --node-category BOOKING --is-active true --page 0 --size 20
python3 scripts/jusgo-booking-uat node-definition-statistics
python3 scripts/jusgo-booking-uat node-definition-detail --node-def-id 6014157363681530020
python3 scripts/jusgo-booking-uat forwarder-search --company-type FORWARDER --collaboration-mode EMAIL_COLLABORATION --page 0 --size 20
python3 scripts/jusgo-booking-uat forwarder-detail --id 6090611286199595008
python3 scripts/jusgo-booking-uat forwarder-detail-by-email --email tang_c_c@163.com
python3 scripts/jusgo-booking-uat forwarder-common-emails --company-type FORWARDER --limit 10
python3 scripts/jusgo-booking-uat mail-record-search --processing-status PENDING --page 0 --size 20
python3 scripts/jusgo-booking-uat mail-record-status-count
python3 scripts/jusgo-booking-uat mail-record-detail --id 6196910412517998593
python3 scripts/jusgo-booking-uat mail-record-booking-order --id 6196910412517998593
python3 scripts/jusgo-booking-uat trucking-order-list --booking-order-id 6191764002315190272
python3 scripts/jusgo-booking-uat import-task-detail --id 1
```

- 共 208 个子命令：前 8 个走 `booking-digital-agent-service`，后 200 个（`order-search` 起）走 `ai-booking-collaboration`；其中 50 个为只读查询、158 个为写命令（`order-create` + 157 个写接口命令，后者完整清单见 [写接口命令](booking/write-api.md)）。
- 分页通用参数：`--page`（0–999999，从 0 开始）、`--size`（1–200）；`--sort` 可重复，格式 `字段,asc|desc`。不传时请求不携带对应参数，使用服务端默认值。`shipment-routes`、`shipment-detail`、`shipment-full-detail`、`mail-record-detail`、`mail-record-booking-order` 不接受分页参数；`shipment-list`、`mail-record-search`、`shipment-si-vgm-search`、`shipment-document-search`、`shipment-node-search`、`shipment-container-info`、`shipment-packing-details` 支持分页。
- 枚举参数在本地校验，取值见各子命令 `--help` 与 [HTTP 合同](booking/http-api.md)；`--statuses`（订舱单状态）、`--node-statuses`（节点状态）、`--checked-shipment-numbers`（已勾选运单号）可重复。`shipment-list` 的 `--status` 为运单状态枚举（`BOOKED`/`LOADED`/`DEPARTED`/`IN_TRANSIT`/`ARRIVED`/`CLEARED`/`DELIVERED`/`CANCELLED`）。
- 必填参数：`entity-match` 的 `--code`、`--carrier-code`、`--booking-method`；`order-detail`/`open-order-review`/`forwarder-detail`/`import-task-detail` 的 `--id`；`order-schedule-prefill` 的 `--solution-code`；`receipt-list`/`receipt-count` 的 `--booking-order-id`；`receipt-detail` 的 `--booking-order-id` + `--receipt-id`；`progress-order` 的 `--booking-order-id`；`progress-statistics`/`progress-batch` 的 `--booking-order-ids`（逗号分隔或重复传入）；`progress-overview` 的 `--biz-type` + `--biz-id`；`booking-result`、`shipment-detail`、`shipment-full-detail`、`shipment-container-info`、`shipment-packing-details`、`trucking-order-list` 的 `--shipment-id` 或 `--booking-order-id`（至少一项，同时传时两项都放查询串、服务端按运单 ID 优先；都不传本地返回 `MISSING_PARAM`、退出码 2、不发请求）；`mail-record-detail`/`mail-record-booking-order` 的 `--id`；`node-operation-logs` 的 `--biz-type` + `--biz-id` + `--node-code`；`exception-nodes` 的 `--biz-type` + `--biz-id`；`exception-suggestions` 的 `--biz-type` + `--biz-id` + `--node-code`；`node-definition-detail` 的 `--node-def-id`；`forwarder-detail-by-email` 的 `--email`；`forwarder-common-emails` 的 `--company-type`；`order-create` 的 `--file` 或 `--json`（二选一）与 `--confirm`；157 个写接口命令的必填路径参数、查询参数、请求头与 `--confirm`（高危另 `--force`）以各自 `--help` 为准。
- `order-create` 写命令：请求体为 `BookingOrderDTO` JSON 对象（69 个字段，见 [HTTP 合同](booking/http-api.md) 3.17），`--file` 路径（≥1 MiB 拒绝，UTF-8）与 `--json` 字符串二选一；空对象、非法 JSON、未知字段、字段类型不符均在本地拦截（退出码 2，不发请求）。必须加 `--confirm`，否则返回 `CONFIRM_REQUIRED`（退出码 2，不发请求）。默认写入 `"submit": false` 仅创建草稿；只有传 `--submit` 才写入 `"submit": true` 直接提交，若 JSON 中写 `"submit": true` 但未传 `--submit` 会被本地拦截（`SUBMIT_FLAG_REQUIRED`）。成功时 `data` 为新订舱单 ID（非负整数）。
- 157 个写接口命令（`booking/write-api.md`）：参数按 yaml 字段名转 kebab-case（如 `bookingOrderId` → `--booking-order-id`、`isActive` → `--is-active`、`Idempotency-Key` → `--idempotency-key`）；路径参数必填（整数为非负整数，字符串为 1–128 位不含空白、控制字符或 `/` 并做 URL 编码）；必填查询参数与请求头由 argparse 强制。所有写命令必须 `--confirm`，否则 `CONFIRM_REQUIRED`；41 个高危命令（HTTP DELETE 及取消/关闭/拒绝/忽略/撤回/中止/合并/重订/解封/批量封版/发送邮件/催办/提醒类）还必须 `--force`，否则 `FORCE_REQUIRED`；两者均退出码 2、不发请求。
- 写接口请求体：有请求体的命令用 `--file <路径>` 或 `--json '<json>'` 二选一（≤1 MiB、UTF-8、拒绝 NaN/Infinity），无请求体的命令不接受这两个参数；JSON 对象顶层字段须在对应 DTO 白名单内、`required` 字段必填且不为 `null`、顶层类型匹配（`null` 放行）；数组请求体须非空，整数元素为非负整数，对象元素按 DTO 校验（如 `order-confirm` 的 `CostDetail`、`shipment-container-update` 的 `UpdateContainerCommand`、`external-data-node-times-update` 的 `NodeTimeUpdateDTO`）；`shipment-sea-waybill-create` 接受 XML 文本并以 `Content-Type: application/xml` 发送。本地拦截码：`MISSING_PAYLOAD`、`PAYLOAD_READ_FAILED`、`PAYLOAD_TOO_LARGE`、`INVALID_PAYLOAD`、`EMPTY_PAYLOAD`、`UNKNOWN_FIELD`、`MISSING_FIELD`、`INVALID_FIELD_TYPE`。
- 写接口响应不做严格形状校验：`data` 原样输出，缺 `data` 时为 `null`；`success:false` 按业务失败（退出码 4）转述 `errorCode: message`；鉴权失败退出码 3；HTTP/网络异常退出码 4/5，不自动重试。
- `--enabled`、`--is-mandatory`、`--is-active` 只接受 `true`/`false`（`1`/`0` 等价）；`--date` 只接受 `YYYY-MM-DD` 且须是有效日期；`--limit` 为 1–200。
- 只读查询的路径参数 `--biz-type`、`--node-code`（以及 `--company-type`）只接受 1–64 位字母、数字、下划线、点或短横线，避免拼出异常路径；写接口命令的字符串路径参数接受 1–128 位不含空白、控制字符或 `/` 的文本并做 URL 编码。
- `--keyword` 等文本参数为 1–128 字符的单行非空文本，首尾空格自动去除；时间与 ID 参数按原样发送，不做时区换算或补零。
- 成功时 stdout 输出一行 `{"success":true,"data":...}`，退出码为 0；合法空结果也为 0。失败时 stderr 输出脱敏的 JSON 错误；参数错误由参数解析器直接提示（退出码 2）。不会自动重试。
- 名称含 `password` 的响应字段（如 `portalPassword`）在输出前替换为 `******`。

| 退出码 | 含义 |
| --- | --- |
| `0` | 成功（含合法空结果） |
| `2` | 参数、连接配置或凭证缺失/格式错误（含所有写命令的 `--confirm`/`--force`、请求体校验与本地拦截码） |
| `3` | HTTP 401/403 或等价业务鉴权错误（含 `API_KEY_INVALID`） |
| `4` | 其他 HTTP/业务错误（含 404、`ENTITY_NOT_FOUND`、`FORWARDER_NOT_SPECIFIED`、`INVALID_NODE_STATUS`、`SHIPMENT_NOT_FOUND`、`NODE_DEFINITION_NOT_FOUND`、`MAIL_ANALYSIS_RECORD_NOT_FOUND`、`PARAM_MISSING`、`CHECK_PARAMS_ERROR`） |
| `5` | 网络异常、重定向、响应过大或响应结构不符 |

`--help` 不读取凭证，不能证明服务连通；退出码 0 只代表本次请求成功。具体结果解读见 [业务指南](booking/guide.md)。
