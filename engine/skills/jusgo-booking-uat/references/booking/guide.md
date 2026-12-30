# 订舱协同查询与写操作指南（UAT）

## 1. 当前数据现状（2026-12-28、2026-12-30 实测）

| 子命令 | UAT 实测 |
| --- | --- |
| `entity-search` | HTTP 200、`success:true`，`totalElements: 0`、`content: []`；带 `keyword`、`status:ENABLED` 同样为空 |
| `entity-dropdown` | HTTP 200、`success:true`，`data: []` |
| `entity-match` | 订舱主体为空，任意条件返回 `{"success":false,"errorCode":"ENTITY_NOT_FOUND","message":"订舱主体不存在"}`，退出码 4；属业务无数据，不是接口故障 |
| `result-search` | HTTP 200、`success:true`，空分页 |
| `supplier-search` | HTTP 200、`success:true`，有供应商数据（`entityType` 含 `FORWARDER`、`CARRIER`） |
| `task-statistics` | HTTP 200、`success:true`，`data: {}` |
| `task-monitor-search` | HTTP 200、`success:true`，空分页 |
| `email-config-search` | HTTP 200、`success:true`，空分页 |
| `order-search` | HTTP 200、`success:true`，有订舱单数据（实测 `totalElements: 179`，如 `BK202612260001`，ID `6223613985134026752`） |
| `order-create` | **未做真实建单实测**。UAT `api-docs` 已暴露 `POST /booking-orders/create`（`BookingOrderDTO`，描述「创建一个新的订舱单，初始状态为草稿」）；CLI 仅通过离线测试（`--confirm` 门禁、默认草稿、`--submit`、69 字段白名单、本地 exit 2 拦截），首次真实建单前须用户确认请求体 |
| 157 个写接口命令 | **未做真实写入实测**。按 `ai-booking-collaboration-api.yaml` 中全部写操作（非 GET、且不属于查询/统计/分页/解析类 POST，排除已单列的 `POST /booking-orders/create`）生成，覆盖 26 个 tag（订舱管理 21、运单管理 17、单证管理 16、订舱需求管理 11、外部数据集成接口 9、预警规则管理 8 等）；其中 41 个高危命令需 `--confirm` + `--force`，38 个属集成/内部/演示类。已知 UAT 404 的 `/booking-requirements/*`、`/booking-inquiry/*`、`/booking-orders/{id}/digital-booking` 等路径调用会返回退出码 4。完整命令、参数与请求体 DTO 见 [写接口命令](write-api.md) |
| `order-detail` | HTTP 200、`success:true`；样例 ID `6191764002315190272` → `BK202611130010`，`status: EXPORT_EXECUTION`，`subStatus: SI_SUBMITTED` |
| `order-status-count` | HTTP 200、`success:true`；无筛选时 `totalCount: 179`（草稿 55、询价中 45、订舱中 10、出口执行 42、在途 1、目的港执行 1、已完成运输 2、异常 23） |
| `order-statistics` | HTTP 200、`success:true`；实测 `currentMonthOrderCount: 3`、`increaseComparedLastMonth: -50.0`、`releasedTeu: 24`、`yearOnYearGrowth: null`、`todayPendingWarningAlertCount: 19` |
| `order-recent-updated` | HTTP 200、`success:true`，分页对象（`limit=3` 时 `totalElements: 91`，首条 `BK202611160002`、`status: EXCEPTION`）；带 `date=2026-12-28` 时为空分页 |
| `order-schedule-prefill` | HTTP 200、`success:true`；传入不存在的编码（如 `TEST`）返回字段全为 `null` 的详情对象，不报错 |
| `receipt-list` | HTTP 200、`success:true`，按货代分组数组；样例订单 `6191764002315190272` 有 1 个货代分组、回执 `6191777385433284609`（`QUOTE`/`PENDING`）；带 `receiptType=ACCEPT` 为空数组 |
| `receipt-count` | HTTP 200、`success:true`，`data` 为整数（样例订单实测 `2`） |
| `receipt-detail` | HTTP 200、`success:true`；样例 `6191764002315190272` + `6191777385433284609` 返回完整回执详情 |
| `progress-statistics` | HTTP 200、`success:true`；样例两个订单返回 `totalBookings: 2`、`completedBookings: 1`、`noShipmentsBookings: 1`；空对象请求返回 `CHECK_PARAMS_ERROR` |
| `progress-batch` | HTTP 200、`success:true`；返回与传入 ID 对应的进度概览数组（无运单的订单 `status: NO_SHIPMENTS`） |
| `progress-order` | HTTP 200、`success:true`；样例 `6191764002315190272` 含 1 条 `shipmentOverviews`；无运单的 `6223613985134026752` 为 `NO_SHIPMENTS` |
| `progress-overview` | `--biz-type SHIPMENT --biz-id 6191800561076813824` 返回进度概览；`--biz-type BOOKING` 返回 `SHIPMENT_NOT_FOUND`（退出码 4），该接口按运单维度查询 |
| `booking-result` | HTTP 200、`success:true`；`--shipment-id 6191800561076813824` 与 `--booking-order-id 6191764002315190272` 返回同一运单（`shipmentId: 6191800561076813824`）的订舱结果：`forwarderName` 货代测试公司1-海能达、`carrierCode: COSCO`、`soNumber/blNumber: OOLU2168202550`、`vesselName: COSCO SHIPPING CARNATION`、`portOfLoading: CNYTN`、`portOfDischarge: USLGB`、`etd: 2026-04-29T00:00:00`、`eta: 2026-06-10T00:00:00`、`mailId: 6193848281224458240`（含 `mailRecord`）；`voyageNumber`、`isDirect`、`transitDays`、`containerCostGroups`、`confirmedReceiptId` 为 `null`。不存在的 `--shipment-id 1` 返回 `SHIPMENT_NOT_FOUND: 运单不存在，ID: 1`；无关联运单的 `--booking-order-id 1` 返回 `SHIPMENT_NOT_FOUND: 订舱单 [1] 下暂无关联运单`（均退出码 4） |
| `shipment-detail` | HTTP 200、`success:true`；`--shipment-id 6191800561076813824` 与 `--booking-order-id 6191764002315190272` 返回同一运单：`id: 6191800561076813824`、`bookingOrderId: 6191764002315190272`、`bookingNumber: BK202611130010`、`shipmentNumber: BK202611130010-01`、`status: BOOKED`、`soNumber/blNumber: OOLU2168202550`、`carrierName` 中远海运（COSCO）、`vesselName: COSCO SHIPPING CARNATION`、`CNYTN → USLGB`、`etd: 2026-04-29`、`eta: 2026-06-10`、`forwarderId: 6190205942799024128`（货代测试公司1-海能达）。`--shipment-id 1` 返回 `SHIPMENT_NOT_FOUND: 运单不存在，ID: 1`（退出码 4）；两项都不传本地 `MISSING_PARAM`（退出码 2） |
| `shipment-full-detail` | HTTP 200、`success:true`；同一运单返回 68 个顶层键的聚合对象，含 `shipperName`/`consigneeName`、`containers[].items`、`transits`、`actualPackingSummary`、`receiptId`、`confirmedReceiptId`、`packingImportFileId` 等 |
| `shipment-list` | HTTP 200、`success:true`；`--status BOOKED --page 0 --size 2` 返回分页对象，`content` 首条 `id: 6064090421491478528`、`BK202605250004-01`、承运人 MAERSK、万达国际物流有限公司、`MAERSK ECHO 121S`、`Shekou Pt → KHSIH`、ETD 2026-03-19；带 `--forwarder-id 6190205942799024128` 返回 `6191800561076813824`；非法 `--status` 本地拦截（退出码 2） |
| `shipment-routes` | HTTP 200、`success:true`；返回 `{portOfLoading,portOfDischarge}` 数组，存在重复组合（如 `CNNBG → USLAX` 两条） |
| `shipment-container-info` | HTTP 200、`success:true`；`summary` 为 `totalGrossWeight: 914.7`、`totalCbm: 3.66`、`totalQuantity: 1344.0`、`containerTypesSummary: 20FR*1`、`currentStatus: 已预订`；`containers` 首条 `containerId: 6191819304314093568`、`containerNo: MTSU9646711`、`preContainerNo: CONT_TEMP_01`、`containerType: COC`、`containerSize: 20FR`、`sealNo: SE100200`、`confirmStatus: PENDING`、`dataSource: IMPORT`；`--shipment-id 1` 返回 `SHIPMENT_NOT_FOUND`；无参本地 `MISSING_PARAM`（服务端直连 `PARAM_MISSING`） |
| `shipment-packing-details` | HTTP 200、`success:true`；`packingImportFileId: 6191819141104214016`、`currentContainerId: 6191819304314093568`、`items.content` 首条 `id: 6191819312904028161`、`itemName: BD505`、`poNo: AF-ZAS20260625`、`quantity: 672.000`、`unit: PCS`、`grossWeight: 470.400000`；`--shipment-id 1` 返回运单不存在，`--booking-order-id 1` 返回 `SHIPMENT_NOT_FOUND: 订舱单 [1] 下暂无关联运单`（退出码 4） |
| `shipment-si-vgm-search` | HTTP 200、`success:true`；`--keyword BK202611130010` 命中 `6191800561076813824`（`soNumber: OOLU2168202550`、`loadingType: LCL`、`forwarderName` 货代测试公司1-海能达） |
| `shipment-document-search` | HTTP 200、`success:true`；`--booking-number BK202611130010` 命中同一运单（`status: BOOKED`） |
| `shipment-node-search` | HTTP 200、`success:true`；`--booking-number BK202611130010` 返回 `shipmentId: 6191800561076813824`、`polCode: CNYTN`/`polName: Yantian`、`podCode: USLGB`/`podName: Long Beach`、`etd`/`eta`、`loadType: LCL`、`nodeInstances`（首条 `nodeCode: BOOKING_CONFIRM`） |
| `open-order-review` | 有货代的订单（`6191764002315190272`）返回复核摘要；未指定货代的订单（`6223613985134026752`）返回 `FORWARDER_NOT_SPECIFIED: 当前未指定货代`（退出码 4） |
| `node-search` | HTTP 200、`success:true`，有业务节点数据（`totalElements: 9848`，如 `bizType: BOOKING`、`nodeCode: DRAFT`） |
| `node-alerts` | `--booking-order-id 6191764002315190272` 返回带节点与预警的聚合对象（含 `shipmentId`、`businessNodes`、`warningAlerts`） |
| `node-operation-logs` | HTTP 200、`success:true`；样例 `BOOKING/6061663077774450688/DRAFT` 为空数组 |
| `exception-nodes` | HTTP 200、`success:true`；样例运单无异常节点，返回空数组 |
| `exception-suggestions` | 节点非异常状态时返回 `INVALID_NODE_STATUS: 节点[订舱成功]当前状态为[已完成]，不是异常状态，无法获取处理建议`（退出码 4）；UAT 当前无异常节点可验证成功分支 |
| `node-definition-search` | HTTP 200、`success:true`，`totalElements: 158`（默认按 `nodeSequence,ASC`） |
| `node-definition-statistics` | HTTP 200、`success:true`；`totalDefinitions: 158`、`activeDefinitions: 158`、`mandatoryNodes: 34`、`optionalNodes: 124`、`fclNodes: 46`、`lclNodes: 0` |
| `node-definition-detail` | 有效 ID `6014157363681530020` 返回 `BOOKING_CONFIRM`（订舱成功）；不存在的 ID（如 `1`）返回 `NODE_DEFINITION_NOT_FOUND`（退出码 4） |
| `forwarder-search` | HTTP 200、`success:true`，`totalElements: 22`（如 `6090611286199595008` 成都富泰通国际货运代理有限公司，`companyType: FORWARDER`） |
| `forwarder-detail` | HTTP 200、`success:true`；样例 `6090611286199595008` 返回详情 |
| `forwarder-detail-by-email` | HTTP 200、`success:true`；样例 `tang_c_c@163.com` 命中同一货代公司 |
| `forwarder-common-emails` | `FORWARDER`、`TRUCKING` 均返回字符串数组（`limit=2` 各 2 个邮箱） |
| `mail-record-search` | HTTP 200、`success:true`；`--processing-status PENDING --page 0 --size 2` 首条 `id: 6196910412517998593`、`mailId: 6196909742502981632`、`mailSubject`「订舱委托确认 - BK202611200004 / Shekou Pt(CNSHK) → Durban(ZADUR) / ETD 2026/12/10」、`mailType: BOOKING_REQUEST`、`senderEmail: c1348308325@163.com`、`receiveTime: 1795157066120`、`processingStatus: PENDING`、`aiConfidenceLevel: HIGH`，含 `extractedData`；`--keyword BK202611200004` 也命中 |
| `mail-record-status-count` | HTTP 200、`success:true`；无筛选返回 `{pendingCount:16, createdCount:1, ignoredCount:1, totalCount:18}`；带 `processingStatus=PENDING` 时 `pendingCount: 16`、`totalCount: 16`（按筛选条件统计） |
| `mail-record-detail` | HTTP 200、`success:true`；`6196910412517998593` 返回完整记录（含 `attachmentInfo` 文件名「海运出口委托书.pdf」、`extractedData`、`mailThread`）；`--id 1` 返回 `MAIL_ANALYSIS_RECORD_NOT_FOUND: 邮件解析记录不存在，ID: 1`（退出码 4） |
| `mail-record-booking-order` | HTTP 200、`success:true`；`6196910412517998593` 返回 `BookingOrderDetailDTO` 形状（`id`/`orderNumber`/`status`/`subStatus` 均为 `null`，含 `shipperInfo`、`consigneeInfo`、`mailAnalysisRecordId: 6196910412517998593`），解析草稿未建单，不当作有效订舱单 |
| `trucking-order-list` | HTTP 200、`success:true`；`--booking-order-id 6191764002315190272` 与 `--shipment-id 6191800561076813824` 返回同一数组：首条 `id: 6193848349943939072`、`truckingOrderNo: PX-20261116-0002`、`status: PENDING_ACCEPT`、`pickupTime: 2026-11-19`、`cutoffTime: 2026-11-20`、`pickupAddress`「LA Furniture Inc. 1234 Commerce St John Smith +1213-555-0199 john@lafurniture.com」，含 `nodes`、司机与地址字段；`--booking-order-id 1` 返回 `SHIPMENT_NOT_FOUND: 订舱单 [1] 下暂无关联运单`（退出码 4）；两项都不传本地 `MISSING_PARAM`（退出码 2） |
| `import-task-detail` | HTTP 200、`success:true`；样例 ID `1` 返回 `{"status":"CREATED","data":"1","progress":null}` |

## 2. 查询语义

### 2.1 订舱代理服务（`booking-digital-agent-service`）

- `entity-search`：订舱主体分页查询，入参 `keyword`、`status`、`bookingMethod` 均可选；请求体为空时传 `{}`。返回分页对象，`content` 是订舱主体列表（`BookingEntitySearchResult`），`totalElements` 是服务端总数。
- `entity-dropdown`：订舱主体下拉数据源，入参与 `entity-search` 相同，返回 `{code,name}` 数组，不分页。
- `entity-match`：按 `code` + `carrierCode` + `bookingMethod` 精确匹配；三项必填。成功返回 `id`、`code`、`name`、`companyCode`、`portalUrl`、`portalAccount`、`portalPassword`（CLI 掩码为 `******`）、`contractNo`；未匹配返回 `ENTITY_NOT_FOUND`。
- `result-search`：订舱结果高级查询。`keyword` 配合 `type` 限定字段；`internalStatus` 是任务内部状态；`createdTimeFrom/To` 为 ISO 8601 时间。
- `supplier-search`：订舱供应商分页查询，`entityType` 区分 `CARRIER` 与 `FORWARDER`；其余字段均为可选筛选。
- `task-statistics`：订舱任务统计概览，筛选条件同 `task-monitor-search`，不分页；UAT 当前返回 `{}`，不要凭空解释字段。
- `task-monitor-search`：订舱任务监控看板分页列表。
- `email-config-search`：邮件订舱配置分页列表；`--enabled` 只接受 `true`/`false`。

### 2.2 订舱单（`ai-booking-collaboration`）

- `order-search`：订舱单分页查询，支持 23 个筛选字段（状态单选/多选、起运港/目的港、ETD 范围、创建/截关时间范围、单号/PO/SO/需求号、货代 ID/邮箱、船公司、负责人、发货方/收货方国家与大洲、分支机构）；`status` 与 `statuses` 可同时出现，按请求原样发送。
- `order-create`：创建订舱单（专用建单写入命令），`POST /booking-orders/create`，请求体为 `BookingOrderDTO` 的 69 个字段（字段表见 [HTTP 合同 3.17](http-api.md)）。仅在用户明确要求新建订舱单时使用：先把将要提交的请求体展示给用户并取得确认，再写入 JSON 文件（或 `--json` 字符串）并以 `order-create --file <路径> --confirm` 执行。默认创建**草稿**（`submit=false`），用户明确要求直接提交时才传 `--submit`。成功返回新订舱单的整数 ID，可用 `order-detail --id <新ID>` 回查；不要在未确认时调用，不要自动重试或批量建单，也不要在失败后不加判断地重复提交。
- `order-detail`：按订舱单 ID 查完整详情（当事人、港口、船名航次、集装箱、中转港、货物明细、货代列表、附件、状态时间线等）。
- `order-status-count`：与 `order-search` 共用 23 个筛选字段与请求体 `BookingOrderSearchDTO`，不分页；返回各状态计数与 `totalCount`。用于“各状态有多少单”。
- `order-statistics`：订舱单统计概览（本月单量、较上月变化、已放舱 TEU、同比增长、当日待处理预警条数）。`yearOnYearGrowth` 在 UAT 为 `null`，按原值转述。
- `order-recent-updated`：最近更新的订舱单，返回分页对象；`date` 为 `YYYY-MM-DD` 日期（不是毫秒时间戳），`limit` 为返回条数（1–200）。带某日 `date` 只匹配该日更新的数据，无数据时返回空分页而非报错。
- `order-schedule-prefill`：按船期方案编码（`solutionCode`）取订舱单预填数据，返回订舱单详情形状。UAT 实测传入不存在编码时返回字段全为 `null` 的对象；当 `id`/`orderNumber` 为 `null` 时说明未匹配到方案，不要当作有效订舱单。
- `open-order-review`：OpenAPI 订舱单复核查询，请求体 `{"id":<订舱单ID>}`，返回复核摘要（单号、截止/接受时间、货主与联系人、货物类型、港口、ETD/ETA、订舱子状态等）。订单未指定货代时返回 `FORWARDER_NOT_SPECIFIED`。

### 2.3 订舱回执

- `receipt-list`：按订舱单 ID 查回执列表，返回按货代分组的数组（`forwarderId`、`forwarderName`、`receipts`）；可选 `receiptType` 过滤（`ACCEPT`/`REJECT`/`QUOTE`/`CONFIRM`/`SPACE_RELEASE`）。
- `receipt-count`：按订舱单 ID 查回执数量，`data` 直接是整数。
- `receipt-detail`：按订舱单 ID + 回执 ID 查回执详情（港口、船期、直达、航程、承运人、费用明细 JSON、回执类型、状态、回复/过期时间、是否可确认等）。

### 2.4 运输进度

- `progress-statistics`：一次查多个订舱单的运输进度汇总（总数、已完成、进行中、延迟、风险、无运单数、平均进度、查询时间）；`--booking-order-ids` 必填，可逗号分隔或重复。
- `progress-batch`：一次查多个订舱单的运输进度概览数组，元素字段与 `progress-order` 相同。
- `progress-order`：单个订舱单的运输进度概览，含 `shipmentOverviews`（按运单展开）、`overallProgress`、各状态节点计数与 `status`（`NO_SHIPMENTS`/`NORMAL`/`IN_PROGRESS`/`AT_RISK`/`DELAYED`/`EXCEPTION`/`COMPLETED`）。
- `progress-overview`：按业务实体查运输节点进度概览（`bizType` + `bizId`）。UAT 实测 `SHIPMENT` + 运单 ID 可用；`BOOKING` 返回 `SHIPMENT_NOT_FOUND`，说明该接口按运单维度查询。

### 2.5 订舱结果（`booking-result`）

- `booking-result`：按运单 ID（`--shipment-id`）或订舱单 ID（`--booking-order-id`）查订舱结果，即船公司放舱/订舱确认后的结果信息：承运人、SO 号、提单号、船名航次、起运港/目的港、ETD/ETA、SI/截关/截港/单证/VGM 截止时间、提单类型、合约号与类型、运费付款方式、按箱型分组的费用明细 `containerCostGroups`，以及关联邮件 `mailRecord`（含 `subject`、`contentText`、`aiSummary`）。
- 两个参数至少传一项，同时传时服务端以 `shipmentId` 为准；两项都不传时 CLI 本地返回 `MISSING_PARAM`（退出码 2，不发请求）。
- 传 `--booking-order-id` 时服务端按其关联运单查询：订舱单没有运单返回 `SHIPMENT_NOT_FOUND: 订舱单 [ID] 下暂无关联运单`（退出码 4）；`--shipment-id` 不存在返回 `SHIPMENT_NOT_FOUND: 运单不存在，ID: ID`（退出码 4）。
- 该结果与 `progress-overview` 同属运单维度；UAT 样例中 `voyageNumber`、`isDirect`、`transitDays`、`containerCostGroups`、`confirmedReceiptId` 为 `null`，按原样转述，不要补造费用或航程。`mailRecord.contentText` 为邮件原文，回复时按需摘要，不整段粘贴。
- 与 A 服务 `result-search` 区分：`result-search` 是订舱任务级的订舱结果分页查询（按订舱方式、任务内部状态、识别/比对字段检索，UAT 当前为空分页）；`booking-result` 是单张运单已确认的放舱结果（SO/BL、船期、截止时间、费用、关联邮件）。用户说“订舱结果列表/查订舱任务结果”用 `result-search`，“这票的 SO 号/截港时间/放舱结果”用 `booking-result`。

### 2.6 运单查询（`shipment-*`）

- `shipment-detail`：按运单 ID（`--shipment-id`）或订舱单 ID（`--booking-order-id`）查运单详情（运单号、状态、SO/BL、承运人、船名航次、港口、ETD/ETA/ATD/ATA、截止时间、收/还柜地址等）。两个参数至少传一项，同时传时服务端以 `shipmentId` 为准；都不传时本地返回 `MISSING_PARAM`（退出码 2，不发请求）。`--shipment-id` 不存在或 `--booking-order-id` 无关联运单返回 `SHIPMENT_NOT_FOUND`（退出码 4）。
- `shipment-full-detail`：参数同 `shipment-detail`，返回运单与订舱单聚合详情，在运单详情上补充收发货方、货物与体积重量、`containers`（装箱明细 `items`、确认状态、VGM）、`transits`、`actualPackingSummary`、`receiptId`、`confirmedReceiptId`、`packingImportFileId` 等；为空字段按原样转述。
- `shipment-list`：运单分页列表，可按 `--status`（`BOOKED`/`LOADED`/`DEPARTED`/`IN_TRANSIT`/`ARRIVED`/`CLEARED`/`DELIVERED`/`CANCELLED`）、`--forwarder-id` 筛选；`status` 非法值本地拦截（退出码 2），不要绕过本地校验直接发请求。
- `shipment-routes`：航线列表，无参数、不分页，返回 `{portOfLoading, portOfDischarge}` 数组；UAT 存在重复组合，按原样转述，不去重。
- `shipment-container-info`：运单集装箱信息页，参数同 `shipment-detail` 并可分页。`summary` 为总重、总体积、总件数、箱型汇总、当前状态；`containers` 为各集装箱的柜号、预配柜号、箱型箱量、封条号、确认状态、数据来源、VGM 与事件。
- `shipment-packing-details`：运单实际装箱明细，参数同 `shipment-detail` 加可选 `--container-id` 与分页。不传 `containerId` 时返回第一个集装箱（`currentContainerId`）的明细；`containers` 为箱列表，`items` 为分页货物行。
- `shipment-si-vgm-search`：SI/VGM 运单选择列表分页查询，可按关键字（运单号/SO 号/柜号/收货人）、收货人、起运港/目的港、船名航次、SO 号、MBL 号、订舱需求单号、SI/VGM 截止时间范围、发货方/收货方国家与大洲、分支机构筛选；`--checked-shipment-numbers` 传已勾选运单号，用于判断是否在本次筛选结果集中。只查询选择列表，不提交或确认 SI/VGM。
- `shipment-document-search`：单证管理运单列表分页查询，可按运单号、订舱单号、起运港/目的港、更新时间范围、单证阶段、预警等级筛选。只查列表，不做单证中心写操作。
- `shipment-node-search`：运单动态追踪节点分页查询，可按订单号、起运港/目的港、ETD/ETA/ATD/ATA 范围与更新时间范围筛选；每条运单含 `nodeInstances`（节点编码、状态、时间等）。

### 2.7 邮件解析记录与派车单

- `mail-record-search`：邮件解析记录分页查询，可按 `keyword`、收件时间范围、AI 置信度等级、处理状态、发件人邮箱筛选；返回主题、邮件类型、发件人、收件时间（毫秒时间戳）、处理状态、AI 置信度、`extractedData` 等。
- `mail-record-status-count`：各处理状态数量统计，筛选字段与 `mail-record-search` 相同，不分页；返回 `pendingCount`、`createdCount`、`ignoredCount`、`totalCount`（按当前筛选条件统计）。
- `mail-record-detail`：按邮件解析记录 ID 查详情（主题、发件人、收件时间、`attachmentInfo`、`extractedData`、`mailThread` 等）；不存在的 ID 返回 `MAIL_ANALYSIS_RECORD_NOT_FOUND`（退出码 4）。
- `mail-record-booking-order`：按邮件解析记录 ID 取对应订舱单，返回 `BookingOrderDetailDTO` 形状（含 `mailAnalysisRecordId`）；解析草稿尚未建单时 `id`/`orderNumber`/`status`/`subStatus` 为 `null`，应说明尚未生成订舱单，不当作有效订舱单。
- `trucking-order-list`：按 `--shipment-id` 或 `--booking-order-id`（至少一项）查派车单数组（派车单号、状态、提柜/截港时间与地址、司机车牌、节点等）；不支持分页；只查询，不创建派车单、不修改派车单状态。

### 2.8 业务节点与节点定义

- `node-search`：业务节点实例分页查询，可按 `bizType`、`bizId`、节点编码/名称（模糊）、节点类别、节点状态（单选/多选）、是否强制、计划/实际/创建时间范围、操作人筛选；默认按 `nodeSequence,ASC`。
- `node-alerts`：查带预警的业务节点聚合结果（运单/订舱单/船名航次/单号/承运人/件重体 + `businessNodes` + `warningAlerts`）；`shipmentId`、`bookingOrderId`、`bizType` 均为可选查询参数，建议至少传一项。
- `node-operation-logs`：查某业务实体某节点的操作日志数组（`bizType`/`bizId`/`nodeCode` 三个路径参数）；无日志时为空数组。
- `exception-nodes`：查业务实体的异常节点数组；无异常节点时为空数组。
- `exception-suggestions`：查异常节点处理建议；节点不在异常状态时返回 `INVALID_NODE_STATUS`（退出码 4），不要当作接口故障。
- `node-definition-search`：业务节点定义分页查询，可按 `cargoType`、`isActive`、`nodeCode`、`nodeName`、`nodeNameEn`、`nodeCategory`、`applicableStage`、`isMandatory` 筛选。
- `node-definition-statistics`：节点定义配置统计（总数、启用/停用、强制/可选、FCL/LCL）。
- `node-definition-detail`：按节点定义 ID 查详情；不存在的 ID 返回 `NODE_DEFINITION_NOT_FOUND`。

### 2.9 货代公司与导入任务

- `forwarder-search`：货代公司分页查询，可按公司名称、联系人、联系电话、邮箱、关键字（模糊）、公司类型（`FORWARDER`/`TRUCKING`）、协作方式（`SYSTEM_BINDING`/`EMAIL_COLLABORATION`）筛选。
- `forwarder-detail`：按货代公司 ID 查详情（含抄送邮箱 `ccEmails`、合作/联系次数、公司编码）。
- `forwarder-detail-by-email`：按邮箱精确查货代公司详情。
- `forwarder-common-emails`：按公司类型（`FORWARDER`/`TRUCKING`）返回常用邮箱字符串数组，`limit` 默认 10。
- `import-task-detail`：按导入任务 ID 查异步导入任务状态（`CREATED`/`SUCCESS`/`EXCEPTION`/`FAULT`）。导入动作本身不在本 skill 范围，此命令只读任务状态。

### 2.10 分页

分页参数 `--page`（≥0，从 0 开始）、`--size`（1–200）、`--sort`（`字段,asc|desc`，可重复）；不传时使用服务端默认值。当前页 `content` 为空时，先看 `totalElements` 是否大于 0，再说明“当前页无记录”或“当前条件下无记录”。

### 2.11 写接口命令（157 个）

- 范围：157 个子命令，按域覆盖订舱管理、运单管理、单证管理、单证预警、租户单证配置、订舱回执管理、派车单管理、业务节点管理、业务节点定义管理、运输异常协作、邮件解析记录管理、货代公司管理、订舱需求管理、询价与报价、预警规则管理、预警事件管理、预警实例管理、预警监测管理（Admin）、预警集成接口、外部数据集成接口、SI/VGM 确认裁决、主数据结构化、IM 订舱对接、OpenAPI 等；完整命令、方法、路径、路径/查询/请求头参数、请求体 DTO 与字段清单见 [写接口命令](write-api.md)，也可用 `<子命令> --help` 查看。
- 执行流程：只在用户明确要求对应写操作时调用；先按 `write-api.md` 与 `--help` 核对参数与 DTO 字段，把目标对象、路径/查询参数与将提交的请求体展示给用户并取得明确同意，再执行。所有写命令必传 `--confirm`（否则本地 `CONFIRM_REQUIRED`，退出码 2，不发请求）；41 个高危命令（HTTP DELETE 及取消/关闭/拒绝/忽略/撤回/中止/合并/重订/解封/批量封版/发送邮件/催办/提醒类）还必须传 `--force`（否则本地 `FORCE_REQUIRED`，退出码 2，不发请求）。不得连续批量执行，不自动重试或换接口重放。
- 参数规则：路径参数与查询参数按 yaml 字段名转 kebab-case（如 `bookingOrderId` → `--booking-order-id`、`isActive` → `--is-active`、`Idempotency-Key` → `--idempotency-key`）；路径参数必填（整数为非负整数，数值为非负数，字符串为 1–128 位不含空白、控制字符或 `/` 的文本并做 URL 编码）；必填查询参数与请求头缺失由参数解析器拦截；布尔查询参数写 `true`/`false`。
- 请求体：有请求体的命令用 `--file <路径>` 或 `--json '<json>'` 二选一（≤1 MiB、UTF-8、拒绝 NaN/Infinity）；无请求体的命令不接受 `--file`/`--json`。JSON 对象顶层字段须属于该接口 DTO 字段白名单且类型匹配（`null` 放行），DTO 的 `required` 字段必填且不能为 `null`；数组型请求体须为非空 JSON 数组，整数元素须为非负整数，对象元素按对应 DTO 校验顶层字段、`required` 与类型（如 `order-confirm` 的 `CostDetail`、`shipment-container-update` 的 `UpdateContainerCommand`、`external-data-node-times-update` 的 `NodeTimeUpdateDTO`）；`shipment-sea-waybill-create` 接受 XML 文本（`--file` 或 `--json` 均可，以 `Content-Type: application/xml` 发送）。本地拦截码：`MISSING_PAYLOAD`、`PAYLOAD_READ_FAILED`、`PAYLOAD_TOO_LARGE`、`INVALID_PAYLOAD`、`EMPTY_PAYLOAD`、`UNKNOWN_FIELD`、`MISSING_FIELD`、`INVALID_FIELD_TYPE`。
- 响应：不做严格形状校验，`data` 原样输出（缺 `data` 时为 `null`）；`success:false` 按业务失败（退出码 4）转述 `errorCode: message`；401/403/`API_KEY_INVALID` 退出码 3；HTTP/网络异常退出码 4/5，不自动重试。
- 集成/内部/演示类 tag（`IM订舱对接`、`预警集成接口`、`预警监测管理（Admin）`、`open-api-for-booking`、`si-vgm-confirmation-controller`、`外部数据集成接口`、`主数据结构化`、`用户接口`、`digital-booking-controller`）非人工业务首选，仅在用户明确要求时调用；已知 UAT 未部署路径（`/booking-requirements/*`、`/booking-inquiry/*`、`/booking-orders/{id}/digital-booking` 等）调用会返回 HTTP 404（退出码 4），如实说明。157 个写接口均未做真实写入实测，首次执行前必须由用户确认目标与请求体。

## 3. 字段口径

- 分页总数以 `totalElements` 为准，不用 `content` 条数重算，不自行截断，不虚构分页。
- `entity-search` 的 `status` 值为 `ENABLED` / `DISABLED`；`bookingMethod` 为 `EDI` / `RPA` / `EMAIL`。
- `entity-match` 的 `portalPassword` 及其他名称含 `password` 的字段由 CLI 在输出前统一替换为 `******`；不展示明文，不在回复中索要账号密码。
- `order-search` 的 `statuses` 是多选数组，`--statuses` 可重复传入；`status` 与 `statuses` 可同时出现，按请求原样发送。
- `createdTimeStart/End` 在订舱单查询中为“毫秒时间戳”，与 `etdStart`、`cyCutoffStart`（ISO 8601）不同；按参数原值发送，不做时区换算。`order-recent-updated` 的 `date` 是日期字符串 `YYYY-MM-DD`，三者不要混用。
- `order-statistics` 的 `yearOnYearGrowth` 在 UAT 为 `null`，表示服务端未给出同比值，不要解释为 0。
- `receipt-count` 返回整数；`receipt-list` 按货代分组，`receipts` 可能为空数组；`receiptType` 服务端枚举含 `CONFIRM`、`SPACE_RELEASE`。
- `progress-statistics` 的 `noShipmentsBookings` 表示无运单的订单数，`averageProgress` 为百分数数值；`progress-order`/`progress-batch` 的 `status` 为 `NO_SHIPMENTS`/`NORMAL`/`IN_PROGRESS`/`AT_RISK`/`DELAYED`/`EXCEPTION`/`COMPLETED`。
- `progress-overview` 按运单（`bizType=SHIPMENT`）查询，`progress` 为百分数数值。
- `booking-result` 的 `billType` 为 `1` 正本 / `3` 电放 / `5` 海运单，`freightPaymentType` 为 `PP` 预付 / `CC` 到付 / `MX` 混合；`containerCostGroups` 为 `null` 表示该运单暂无确认回执费用明细（UAT 样例为 `null`），不要解释为 0 费用；`mailRecord` 来自 `mailId` 关联邮件，`senderEmail`/`subject`/`contentText`/`aiSummary` 按原值转述。
- `order-schedule-prefill` 未匹配到方案时返回字段全 `null` 的对象，不是空结果也不是错误。
- `node-definition-search` 与 `node-definition-detail` 的 `nodeDefId` 在 UAT 实测为 `null`（服务端现状），按原样转述；需要 ID 时可用观测到的真实节点定义 ID（如 `6014157363681530020`）。
- `exception-nodes` 空数组表示该实体当前无异常节点；`exception-suggestions` 仅在节点处于异常状态时返回建议，否则返回 `INVALID_NODE_STATUS`。
- `task-statistics` 返回 `{}` 表示服务端本次无统计数据，不要推断为 0，也不要补造统计字段。
- `booking-result`、`shipment-detail`、`shipment-full-detail`、`shipment-container-info`、`shipment-packing-details`、`trucking-order-list` 同时传 `--shipment-id` 与 `--booking-order-id` 时服务端按运单 ID 优先；两项都不传本地返回 `MISSING_PARAM`（退出码 2，不发请求）。
- `shipment-list` 的 `status` 是运单状态枚举（`BOOKED`/`LOADED`/`DEPARTED`/`IN_TRANSIT`/`ARRIVED`/`CLEARED`/`DELIVERED`/`CANCELLED`），与订舱单状态枚举不同，不要混用；`shipment-routes` 的重复起运港/目的港组合按原样列出，不自行去重。
- `shipment-detail` / `shipment-full-detail` 的 `bookingNumber` 为订舱单号（如 `BK202611130010`）、`shipmentNumber` 为运单号（如 `BK202611130010-01`），回复时区分；`shipment-container-info` 的 `currentStatus` 为中文状态（如 `已预订`），按原值转述；`shipment-packing-details` 顶层是对象，货物行在 `items` 分页对象内，分页总数以 `items.totalElements` 为准，不传 `--container-id` 时默认返回 `currentContainerId` 对应集装箱。
- `shipment-node-search` 每条运单的节点在 `nodeInstances` 数组中，按节点编码与状态转述；`shipment-document-search` 只返回单证列表，不推断单证文件内容。
- 邮件解析记录的 `receiveTime` 为毫秒时间戳，与 `mail-record-search` 的 `receiveTimeStart/End` 筛选参数按原值传递；`processingStatus` 实测值如 `PENDING`/`CREATED`/`IGNORED`，`aiConfidenceLevel` 实测值如 `HIGH`，服务端未定义枚举，按返回值转述。`mail-record-status-count` 按筛选条件统计，未传筛选时 `totalCount` 为全量记录数。`mail-record-booking-order` 的 `id`/`orderNumber` 为 `null` 表示解析草稿尚未生成订舱单。
- `trucking-order-list` 的 `status` 实测值如 `PENDING_ACCEPT`，`pickupTime`/`cutoffTime` 为日期字符串，按原值转述；只查询派车单，不创建或改状态。
- 157 个写接口命令的请求体按各接口 DTO 校验顶层字段：只接受该 DTO 的顶层字段（`UNKNOWN_FIELD`）、`required` 字段必填且不为 `null`（`MISSING_FIELD`）、顶层类型匹配（`INVALID_FIELD_TYPE`，`null` 放行）；嵌套对象与数组内部字段不做逐层校验（对象数组元素除外，按元素 DTO 校验顶层字段/必填/类型）。字段口径、required 与类型以 [写接口命令](write-api.md) 第 4 节与各命令 `--help` 为准，不自行补造字段值或 ID。
- `order-create` 的请求体字段来源参考 UAT 样例订舱单（`order-detail --id 6191764002315190272`，`BK202611130010`）：`shipperName`/`shipperInfo` 为拼接后的长字符串，`forwarderId` 如 `6190205942799024128`，`portOfLoading`/`portOfDischarge` 用五字码（如 `CNSHK`/`ZADUR`），`etd`/`eta` 为 `YYYY-MM-DDTHH:MM:SS`（如 `2026-11-26T00:00:00`），`loadingType` 如 `LCL`/`FCL`，`cargoType` 如 `CAT_BATTERY`，`tradeTerms` 如 `CIF`，`polServiceType`/`podServiceType` 如 `CY`；`cargoItems[]` 含 `itemName`/`quantity`/`unit`/`hsCode` 等，`containers[]` 含 `containerNumber`/`containerType`/`quantity` 等，`shipperAddress` 为地址对象。请求体只接受 69 个顶层字段且顶层类型须匹配（`null` 放行），字段值不做业务必填校验（服务端校验失败按退出码 4 转述）；`submit` 默认 `false`（草稿），传 `--submit` 才为 `true`；仅在用户确认请求体后执行，真实建单结果以服务端返回为准。

## 4. 空结果与异常

- `success:true` 且 `content: []` / `data: []`：说明当前筛选条件下无记录；带 `keyword` 时先核对关键字范围，再向用户确认是否放宽，不推断全库无数据。
- `success:false`（如 `ENTITY_NOT_FOUND`、`FORWARDER_NOT_SPECIFIED`、`INVALID_NODE_STATUS`、`SHIPMENT_NOT_FOUND`、`NODE_DEFINITION_NOT_FOUND`、`MAIL_ANALYSIS_RECORD_NOT_FOUND`、`PARAM_MISSING`、`CHECK_PARAMS_ERROR`、鉴权失败）：不是空结果。按退出码分类：3 为鉴权问题（核对 UAT Key，生产 Key 在 UAT 无效），4 为业务/HTTP 失败，5 为网络、重定向或响应结构异常。
- 退出码 2 为本地参数/配置/凭证问题（未发 HTTP 请求）。令牌缺失或格式错误时在本地停止。
- `order-create` 的本地拦截（退出码 2、未发请求）：未传 `--confirm` → `CONFIRM_REQUIRED`；未传 `--file`/`--json` 或两者同传 → `MISSING_PAYLOAD`；文件不可读 → `PAYLOAD_READ_FAILED`、超过 1 MiB → `PAYLOAD_TOO_LARGE`；非法 JSON → `INVALID_PAYLOAD`、空对象 → `EMPTY_PAYLOAD`；非 69 字段之一 → `UNKNOWN_FIELD`；顶层类型不符 → `INVALID_FIELD_TYPE`；请求体 `submit:true` 但未传 `--submit` → `SUBMIT_FLAG_REQUIRED`。以上均按本地参数错误处理，不向 UAT 发请求。
- 157 个写接口命令的本地拦截（退出码 2、未发请求）：未传 `--confirm` → `CONFIRM_REQUIRED`；高危命令未传 `--force` → `FORCE_REQUIRED`；`--file`/`--json` 缺失或同传 → `MISSING_PAYLOAD`；文件不可读 → `PAYLOAD_READ_FAILED`、超过 1 MiB → `PAYLOAD_TOO_LARGE`；非法 JSON（含 NaN/Infinity）→ `INVALID_PAYLOAD`、空对象或空数组 → `EMPTY_PAYLOAD`；未知字段（含数组元素内）→ `UNKNOWN_FIELD`；缺少 DTO `required` 或为 `null` → `MISSING_FIELD`；类型不符（含数组元素类型）→ `INVALID_FIELD_TYPE`；XML 请求体为空 → `EMPTY_PAYLOAD`；缺必填路径/查询/请求头参数或参数格式不符由参数解析器拦截（退出码 2）。
- 不依次重试，不切换环境、账号或服务；遇到 404/500 如实报告并附上错误信息。
