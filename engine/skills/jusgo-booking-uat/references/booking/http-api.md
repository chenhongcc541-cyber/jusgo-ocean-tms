# 订舱协同接口 HTTP 合同（UAT）

来源：2026-12-28、2026-12-30 在 UAT 网关 `https://uat.jusda.cloud/api/` 实测 HTTP 200 的 50 个只读接口。接口路径与字段定义取自 `GET /api/<service>/v3/api-docs`（`booking-digital-agent-service` 69 个路径、`ai-booking-collaboration` 208 个路径），并核对 `ai-booking-collaboration-api.yaml`（OpenAPI 3，244 个路径 / 261 个 operation，25 个 tag，请求/响应 schema 完整）。写入命令：`order-create`（`POST /booking-orders/create`，第 51 个子命令）按 yaml 的 `BookingOrderDTO` 与 UAT `api-docs` 实现，UAT 已暴露该路径，但**尚未做真实建单实测**（仅离线测试与 api-docs 核对）；另有 157 个写接口命令按同一 yaml 的写操作全量接入，方法、路径、参数与请求体 DTO 见 [写接口命令](write-api.md)，均**未做真实写入实测**。服务基址与网关拼接见 [连接配置](../platform-connection.md)。

## 1. 请求公共约定

| 项目 | 约定 |
| --- | --- |
| 网关 | `https://uat.jusda.cloud/api/` |
| 服务基址 A | `https://uat.jusda.cloud/api/booking-digital-agent-service`（8 个接口） |
| 服务基址 B | `https://uat.jusda.cloud/api/ai-booking-collaboration`（200 个接口：42 个只读查询 + 158 个写命令） |
| 鉴权 | `Authorization: Bearer <UAT 令牌>`，另带 `clientId: jus_go` |
| 内容类型 | 有 JSON 请求体时 `Content-Type: application/json`；XML 请求体（`shipment-sea-waybill-create`）用 `Content-Type: application/xml`；响应 `Accept: application/json` |
| 请求体 | 查询条件放 JSON 请求体；无筛选条件传 `{}`；GET 请求不发送请求体 |
| 分页参数 | 走 URL 查询串：`page`（从 0 开始）、`size`（1–200）、`sort`（`字段,asc|desc`，可重复），均可选，不传用服务端默认值 |
| 响应封装 | `{"success":true,"data":...}` 或 `{"success":false,"errorCode":"...","message":"...","errorType":"..."}` |
| 响应形状 | `page`：Spring 分页对象（`content` 对象数组 + `totalElements` 非负整数）；`list`：对象数组；`strings`：字符串数组；`dict`：对象；`int`：非负整数（`receipt-count`、`order-create` 返回的新订舱单 ID）；`raw`：157 个写接口命令不做形状校验，`data` 原样输出（缺 `data` 为 `null`） |

## 2. 接口清单（50 个只读查询 + `order-create` 写入；其余 157 个写接口命令见 [写接口命令](write-api.md)）

| 子命令 | 服务 | 方法 | 路径 | URL 查询参数 | 请求体 | 200 `data` 形状 |
| --- | --- | --- | --- | --- | --- | --- |
| `entity-search` | A | POST | `/api/v1/booking-entities/search` | `page`、`size`、`sort` | `BookingEntitySearchQuery` | 分页对象 `BookingEntitySearchResult` |
| `entity-dropdown` | A | POST | `/api/v1/booking-entities/dropdown` | 无 | `BookingEntitySearchQuery` | `BookingEntityDropdownResult[]` |
| `entity-match` | A | GET | `/api/v1/booking-entities/match` | `code`、`carrierCode`、`bookingMethod`（均必填） | 无 | `BookingEntityMatchResult` |
| `result-search` | A | POST | `/api/v1/booking-results/search` | `page`、`size`、`sort` | `BookingResultSearchQuery` | 分页对象 `BookingResultListOutput` |
| `supplier-search` | A | POST | `/api/v1/booking-suppliers/search` | `page`、`size`、`sort` | `BookingSupplierSearchQuery` | 分页对象 `BookingSupplierResult` |
| `task-statistics` | A | POST | `/api/v1/booking-tasks/statistics` | 无 | `MonitorSearchQuery` | 对象（UAT 实测为 `{}`，文档未定义响应字段） |
| `task-monitor-search` | A | POST | `/api/v1/booking-tasks/monitor/search` | `page`、`size`、`sort` | `MonitorSearchQuery` | 分页对象 `TaskMonitorListOutput` |
| `email-config-search` | A | POST | `/api/v1/booking-email-configs/search` | `page`、`size`、`sort` | `BookingEmailConfigSearchQuery` | 分页对象 `BookingEmailConfigResult` |
| `order-search` | B | POST | `/booking-orders/search` | `page`、`size`、`sort`（默认 `audit.createdTime,DESC`） | `BookingOrderSearchDTO` | 分页对象 `BookingOrderListDTO` |
| `order-create`（写入） | B | POST | `/booking-orders/create` | 无 | `BookingOrderDTO`（见 3.17） | 非负整数（新订舱单 ID，`ApiResultLong`） |
| `order-detail` | B | GET | `/booking-orders/{id}` | 无 | 无 | `BookingOrderDetailDTO` |
| `order-status-count` | B | POST | `/booking-orders/status-count` | 无 | `BookingOrderSearchDTO` | `BookingOrderStatusCountDTO` |
| `order-statistics` | B | GET | `/booking-orders/statistics` | 无 | 无 | `BookingOrderStatisticsDTO` |
| `order-recent-updated` | B | GET | `/booking-orders/recent-updated` | `date`（`YYYY-MM-DD`）、`limit`（1–200） | 无 | 分页对象 `BookingOrderListDTO` |
| `order-schedule-prefill` | B | GET | `/booking-orders/schedule-prefill` | `solutionCode`（必填） | 无 | `BookingOrderDetailDTO`（未匹配时字段全 `null`） |
| `receipt-list` | B | GET | `/booking-orders-receipt/{bookingOrderId}/list` | `receiptType`（可选） | 无 | `ReceiptForwarderGroupDTO[]` |
| `receipt-count` | B | GET | `/booking-orders-receipt/{bookingOrderId}/count` | 无 | 无 | 非负整数（`ApiResultLong`） |
| `receipt-detail` | B | GET | `/booking-orders-receipt/{bookingOrderId}/{receiptId}` | 无 | 无 | `ReceiptDetailDTO` |
| `progress-statistics` | B | POST | `/tracking-progress/booking-orders/transport-progress/statistics` | 无 | `BatchBookingProgressDTO` | `ProgressStatisticsSummary` |
| `progress-batch` | B | POST | `/tracking-progress/booking-orders/transport-progress/batch` | 无 | `BatchBookingProgressDTO` | `BookingProgressOverview[]` |
| `progress-order` | B | GET | `/tracking-progress/booking-order/{bookingOrderId}/transport-progress` | 无 | 无 | `BookingProgressOverview` |
| `progress-overview` | B | GET | `/tracking-progress/business-nodes/{bizType}/{bizId}/progress-overview` | 无 | 无 | 运输节点进度概览对象（字段见本节 `progress-overview`） |
| `booking-result` | B | GET | `/shipments/booking-result` | `shipmentId`、`bookingOrderId`（二选一，至少一项，同时传时 `shipmentId` 优先） | 无 | `BookingResultDTO` |
| `shipment-detail` | B | GET | `/shipments/detail` | `shipmentId`、`bookingOrderId`（至少一项，同时传时 `shipmentId` 优先） | 无 | 运单详情对象（见 4.1） |
| `shipment-full-detail` | B | GET | `/shipments/full-detail` | `shipmentId`、`bookingOrderId`（至少一项，同时传时 `shipmentId` 优先） | 无 | 运单与订舱单聚合详情对象（见 4.1） |
| `shipment-list` | B | GET | `/shipments/list` | `status`（运单状态枚举）、`forwarderId`、`page`、`size`、`sort` | 无 | 分页对象（元素为运单列表项） |
| `shipment-routes` | B | GET | `/shipments/routes` | 无 | 无 | `{portOfLoading,portOfDischarge}[]` |
| `shipment-container-info` | B | GET | `/shipments/container-info` | `shipmentId`、`bookingOrderId`（至少一项）、`page`、`size`、`sort` | 无 | 集装箱信息页对象（`summary`、`containers`，见 4.1） |
| `shipment-packing-details` | B | GET | `/shipments/packing-details` | `shipmentId`、`bookingOrderId`（至少一项）、`containerId`、`page`、`size`、`sort` | 无 | 实际装箱明细对象（`containers`、`items` 分页，见 4.1） |
| `shipment-si-vgm-search` | B | POST | `/shipments/si-vgm/search` | `page`、`size`、`sort`（默认 `etd,ASC`） | `SiVgmShipmentSearchDTO` | 分页对象（元素为 SI/VGM 运单选择项） |
| `shipment-document-search` | B | POST | `/shipments/documents/search` | `page`、`size`、`sort` | `DocumentListSearchQuery` | 分页对象（元素为单证列表项） |
| `shipment-node-search` | B | POST | `/shipments/booking-nodes/search` | `page`、`size`、`sort`（默认 `audit.createdTime,DESC`） | `ShipmentBookingNodeQueryDTO` | 分页对象（元素含 `nodeInstances`） |
| `open-order-review` | B | POST | `/open/booking-order/review` | 无 | `OpenApiBookingOrderQueryDTO` | `OpenApiBookingOrderDTO` |
| `node-search` | B | POST | `/business-nodes/search` | `page`、`size`、`sort`（默认 `nodeSequence,ASC`） | `BusinessNodeSearchDTO` | 分页对象 `BusinessNodeOutputDTO` |
| `node-alerts` | B | GET | `/business-nodes/nodes-with-alerts` | `shipmentId`、`bookingOrderId`、`bizType`（均可选） | 无 | `BusinessNodeWithAlertResult` |
| `node-operation-logs` | B | GET | `/business-nodes/{bizType}/{bizId}/nodes/{nodeCode}/operation-logs` | 无 | 无 | `NodeOperationLogOutputDTO[]` |
| `exception-nodes` | B | GET | `/business-nodes/{bizType}/{bizId}/exception-nodes` | 无 | 无 | `ExceptionNodeInfo[]` |
| `exception-suggestions` | B | GET | `/business-nodes/{bizType}/{bizId}/nodes/{nodeCode}/exception-suggestions` | 无 | 无 | `ExceptionSuggestionResult` |
| `node-definition-search` | B | POST | `/business-node-definitions/search` | `page`、`size`、`sort`（默认 `nodeSequence,ASC`） | `BusinessNodeDefinitionSearchDTO` | 分页对象 `BusinessNodeDefinitionOutputDTO` |
| `node-definition-statistics` | B | GET | `/business-node-definitions/statistics` | 无 | 无 | `ConfigurationStatistics` |
| `node-definition-detail` | B | GET | `/business-node-definitions/{nodeDefId}` | 无 | 无 | `BusinessNodeDefinitionOutputDTO` |
| `forwarder-search` | B | POST | `/forwarder-companies/page-search` | `page`、`size`（默认 20）、`sort` | `ForwarderCompanySearchDTO` | 分页对象 `ForwarderCompanyListDTO` |
| `forwarder-detail` | B | GET | `/forwarder-companies/detail/{id}` | 无 | 无 | `ForwarderCompanyDetailDTO` |
| `forwarder-detail-by-email` | B | GET | `/forwarder-companies/detail/by-email` | `email`（必填） | 无 | `ForwarderCompanyDetailDTO` |
| `forwarder-common-emails` | B | GET | `/forwarder-companies/common-emails/{companyType}` | `limit`（默认 10） | 无 | `string[]` |
| `mail-record-search` | B | POST | `/mail-analysis-records/page-search` | `page`、`size`、`sort`（默认 `audit.createdTime,DESC`） | `MailAnalysisRecordSearchQuery` | 分页对象（元素为邮件解析记录） |
| `mail-record-status-count` | B | POST | `/mail-analysis-records/status-count` | 无 | `MailAnalysisRecordSearchQuery` | `{pendingCount,createdCount,ignoredCount,totalCount}` |
| `mail-record-detail` | B | GET | `/mail-analysis-records/{id}` | 无 | 无 | 邮件解析记录详情对象（见 4.2） |
| `mail-record-booking-order` | B | GET | `/mail-analysis-records/{id}/booking-order` | 无 | 无 | `BookingOrderDetailDTO` 形状（含 `mailAnalysisRecordId`，未建单时 `id`/`orderNumber`/`status` 为 `null`） |
| `trucking-order-list` | B | GET | `/trucking-orders/list` | `shipmentId`、`bookingOrderId`（至少一项，同时传时 `shipmentId` 优先） | 无 | 派车单数组（见 4.3） |
| `import-task-detail` | B | GET | `/import-tasks/{id}` | 无 | 无 | `ImportTaskOutPutDTO` |

其他写接口命令：`ai-booking-collaboration` 的其余 157 个写操作（`POST`/`PUT`/`DELETE`，不含查询/统计/分页类 POST 与 `POST /booking-orders/create`）已按 `ai-booking-collaboration-api.yaml` 全量接入为写接口命令，方法、路径、参数、请求体 DTO 与本地校验见 [写接口命令](write-api.md)。这些命令均未做真实写入实测；此前只读探测返回 404 的路径（`/booking-requirements/*`、`/booking-inquiry/*`、`/booking-orders/{id}/digital-booking` 等）对应写命令调用会返回 HTTP 404（退出码 4）。不在本 skill 范围：`GET /shipments/packing-details/export`（导出装柜单，返回 xlsx 二进制，CLI 仅解析 JSON）、提单与单证中心（`sharp-tdoc` 未部署）、仅返回业务错误且未纳入只读的 `POST /booking-orders/forwarder/search` 与 `GET /booking-orders/{bookingOrderId}/container-details`、无写操作的 404 只读路径（`/operation-logs*`、`/booking-orders/{id}/fulfillment-progress`、`/shipments/si-vgm/branches`）。原 `sharp-tdoc` 的 `POST /booking-entity-configs/search` 未在 UAT 部署，已移除。

## 3. 各接口入参字段

### 3.1 `BookingEntitySearchQuery`（`entity-search`、`entity-dropdown`）

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `keyword` | `--keyword` | string | 关键词，服务端模糊匹配；1–128 字符单行文本 |
| `status` | `--status` | string | `ENABLED` 启用、`DISABLED` 禁用 |
| `bookingMethod` | `--booking-method` | string | `EDI`、`RPA`、`EMAIL` |

### 3.2 `entity-match` 查询参数

| 参数 | CLI 参数 | 必填 | 说明 |
| --- | --- | --- | --- |
| `code` | `--code` | 是 | 订舱主体代码 |
| `carrierCode` | `--carrier-code` | 是 | 船东代码 |
| `bookingMethod` | `--booking-method` | 是 | `EDI`、`RPA`、`EMAIL` |

响应 `BookingEntityMatchResult`：`id`、`code`、`name`、`companyCode`、`portalUrl`、`portalAccount`、`portalPassword`（CLI 输出时掩码为 `******`）、`contractNo`。未匹配时返回 `{"success":false,"errorCode":"ENTITY_NOT_FOUND","message":"订舱主体不存在","errorType":"BIZ"}`（退出码 4）。

### 3.3 `BookingResultSearchQuery`（`result-search`）

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `keyword` | `--keyword` | string | 全字段关键词 |
| `type` | `--type` | string | 关键词限定字段：`ALL`、`ENTRY_TIME`、`BOOKING_REFERENCE_NO`、`BOOKING_NO`、`CARRIER_NAME`、`EXEC_PATH`、`BL_NO`、`CONTRACT_NO`、`POL`、`POD`、`VESSEL`、`VOYAGE`、`ETD`、`ETA`、`BOOKING_PARTY`、`SHIPPER`、`CONSIGNEE`、`CNTR_TYPE_QTY`、`CARGO_TYPE`、`CARGO_DESC`、`CY_CUTOFF`、`VGM_CUTOFF`、`SI_CUTOFF`、`CUSTOMS_CUTOFF`、`COMPARISON_RESULT`、`TASK_STATUS_LABEL` |
| `bookingMethod` | `--booking-method` | string | `EDI`、`RPA`、`EMAIL` |
| `internalStatus` | `--internal-status` | string | `PENDING`、`PROCESSING`、`WAITING_FEEDBACK`、`RESULT_RECOGNIZING`、`RESULT_MATCHING`、`RESULT_DIFF`、`BOOKING_SUCCESS`、`BOOKING_FAILED` |
| `createdTimeFrom` | `--created-time-from` | string | 创建时间起（ISO 8601） |
| `createdTimeTo` | `--created-time-to` | string | 创建时间止（ISO 8601） |

### 3.4 `BookingSupplierSearchQuery`（`supplier-search`）

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `entityType` | `--entity-type` | string | `CARRIER`、`FORWARDER` |
| `name` | `--name` | string | 供应商名称 |
| `code` | `--code` | string | 供应商代码 |
| `country` | `--country` | string | 国家/地区代码 |
| `state` | `--state` | string | 州/省 |
| `city` | `--city` | string | 城市 |
| `contact` | `--contact` | string | 联系人 |
| `email` | `--email` | string | 邮箱 |

### 3.5 `MonitorSearchQuery`（`task-statistics`、`task-monitor-search`）

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `keyword` | `--keyword` | string | 全字段关键词 |
| `type` | `--type` | string | 关键词限定字段：`ALL`、`CARRIER_NAME`、`PORT`、`TASK_STATUS`、`TASK_ID`、`CONTAINER`、`ETA_RANGE` |
| `taskStatus` | `--task-status` | string | 任务状态，取值同 3.3 `internalStatus` |
| `createdTimeFrom` | `--created-time-from` | string | 任务创建时间起（ISO 8601） |
| `createdTimeTo` | `--created-time-to` | string | 任务创建时间止（ISO 8601） |

### 3.6 `BookingEmailConfigSearchQuery`（`email-config-search`）

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `supplierType` | `--supplier-type` | string | 供应商类型 |
| `supplierKeyword` | `--supplier-keyword` | string | 供应商关键词 |
| `site` | `--site` | string | 站点 |
| `enabled` | `--enabled` | boolean | `true` / `false` |

### 3.7 `BookingOrderSearchDTO`（`order-search`、`order-status-count`）

`ai-booking-collaboration-api.yaml` 中该 DTO 共 23 个字段，比旧版 v3 api-docs 多 6 个（`requirementNo` 及发货方/收货方国家与大洲、分支机构）。

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `status` | `--status` | string | 状态单选：`DRAFT`、`INQUIRY`、`BOOKING`、`EXPORT_EXECUTION`、`IN_TRANSIT`、`DESTINATION_EXECUTION`、`TRANSPORT_COMPLETED`、`FINANCIAL_RECONCILIATION`、`CLOSED`、`EXCEPTION` |
| `statuses` | `--statuses` | string[] | 状态多选，可重复传入，取值同上 |
| `portOfLoading` | `--port-of-loading` | string | 起运港，模糊搜索，支持中英文 + 五字码 |
| `portOfDischarge` | `--port-of-discharge` | string | 目的港，模糊搜索，支持中英文 + 五字码 |
| `etdStart` | `--etd-start` | string | ETD 起（ISO 8601） |
| `etdEnd` | `--etd-end` | string | ETD 止（ISO 8601） |
| `createdTimeStart` | `--created-time-start` | string | 创建时间起（毫秒时间戳） |
| `createdTimeEnd` | `--created-time-end` | string | 创建时间止（毫秒时间戳） |
| `orderNumber` | `--order-number` | string | 订舱单号，模糊搜索 |
| `poNumber` | `--po-number` | string | PO 号（货物明细），模糊搜索 |
| `soNumber` | `--so-number` | string | SO 号（关联运单），模糊搜索 |
| `forwarderId` | `--forwarder-id` | int64 | 订舱货代 ID，精确筛选 |
| `forwarderEmail` | `--forwarder-email` | string | 货代邮箱（货主发送过的邮箱），模糊搜索 |
| `requirementNo` | `--requirement-no` | string | 关联需求号，模糊搜索（新 yaml 新增字段，UAT 需求接口未部署，字段按合同透传） |
| `carrierName` | `--carrier-name` | string | 船公司名称，模糊搜索 |
| `cyCutoffStart` | `--cy-cutoff-start` | string | 截关时间起 |
| `cyCutoffEnd` | `--cy-cutoff-end` | string | 截关时间止 |
| `responsiblePerson` | `--responsible-person` | string | 负责人（创建人/负责人），模糊搜索 |
| `shipperCountryCode` | `--shipper-country-code` | string | 发货方国家编码（ISO2，精确匹配） |
| `shipperContinentName` | `--shipper-continent-name` | string | 发货方大洲名称（精确匹配） |
| `consigneeCountryCode` | `--consignee-country-code` | string | 收货方国家编码（ISO2，精确匹配） |
| `consigneeContinentName` | `--consignee-continent-name` | string | 收货方大洲名称（精确匹配） |
| `branch` | `--branch` | string | 独立分支机构（精确匹配） |

### 3.8 路径参数与简单查询参数接口

| 子命令 | 必填参数 | 可选参数 | 说明 |
| --- | --- | --- | --- |
| `order-detail` | `--id`（int64） | 无 | 订舱单 ID |
| `order-recent-updated` | 无 | `--date YYYY-MM-DD`、`--limit`（1–200） | `date` 为日期（非时间戳）；`limit` 为 int32 |
| `order-schedule-prefill` | `--solution-code` | 无 | 船期方案编码，放 URL 查询串 |
| `receipt-list` | `--booking-order-id`（int64） | `--receipt-type` | `receiptType` 服务端枚举为 `ACCEPT`、`REJECT`、`QUOTE`、`CONFIRM`、`SPACE_RELEASE`（DTO 描述只列了前 4 个，CLI 按接口枚举 5 个全部接受） |
| `receipt-count` | `--booking-order-id`（int64） | 无 | 返回整数 |
| `receipt-detail` | `--booking-order-id`、`--receipt-id`（int64） | 无 | 回执详情 |
| `progress-order` | `--booking-order-id`（int64） | 无 | 单个订舱单运输进度 |
| `progress-overview` | `--biz-type`、`--biz-id`（int64） | 无 | `bizType` 为业务类型（实测 `SHIPMENT` 可用，`BOOKING` 返回 `SHIPMENT_NOT_FOUND`），`bizId` 为业务实体 ID（如运单 ID）；路径段只接受字母、数字、下划线、点、短横线 |
| `booking-result` | `--shipment-id`（int64）或 `--booking-order-id`（int64），至少一项 | 无 | 对应查询参数 `shipmentId`、`bookingOrderId`；两项同时传时按 `shipmentId` 查询（服务端规则）；两项都不传时本地返回 `MISSING_PARAM`（退出码 2，不发请求）。`bookingOrderId` 按其关联运单查询，订舱单下无运单时服务端返回 `SHIPMENT_NOT_FOUND: 订舱单 [ID] 下暂无关联运单`；`shipmentId` 不存在返回 `SHIPMENT_NOT_FOUND: 运单不存在，ID: ID` |
| `shipment-detail` | `--shipment-id`（int64）或 `--booking-order-id`（int64），至少一项 | 无 | 参数规则同 `booking-result`（都不传时本地 `MISSING_PARAM`，退出码 2）；运单详情 |
| `shipment-full-detail` | 同 `shipment-detail` | 无 | 运单与订舱单聚合详情 |
| `shipment-list` | 无 | `--status`（`BOOKED`/`LOADED`/`DEPARTED`/`IN_TRANSIT`/`ARRIVED`/`CLEARED`/`DELIVERED`/`CANCELLED`）、`--forwarder-id`（int64）、分页参数 | 运单状态枚举在 CLI 本地校验（非法值退出码 2，服务端会报类型转换异常）；`forwarderId` 为订舱货代 ID |
| `shipment-routes` | 无 | 无 | 查询航线列表，返回 `{portOfLoading,portOfDischarge}` 数组；UAT 存在重复组合，不支持分页 |
| `shipment-container-info` | `--shipment-id` 或 `--booking-order-id`，至少一项 | 分页参数 | 集装箱信息页；无参时本地 `MISSING_PARAM`（退出码 2），服务端直连报 `PARAM_MISSING` |
| `shipment-packing-details` | `--shipment-id` 或 `--booking-order-id`，至少一项 | `--container-id`（int64）、分页参数 | 实际装箱明细；`containerId` 不传时服务端返回第一个集装箱的数据（`currentContainerId`） |
| `mail-record-detail` | `--id`（int64） | 无 | 邮件解析记录详情；不存在的 ID 返回 `MAIL_ANALYSIS_RECORD_NOT_FOUND: 邮件解析记录不存在，ID: ID`（退出码 4） |
| `mail-record-booking-order` | `--id`（int64） | 无 | 按邮件解析记录 ID 取关联订舱单（`BookingOrderDetailDTO` 形状，含 `mailAnalysisRecordId`；解析草稿未建单时 `id`/`orderNumber`/`status` 为 `null`） |
| `trucking-order-list` | `--shipment-id` 或 `--booking-order-id`，至少一项 | 无 | 派车单列表；参数规则同 `booking-result`；不支持分页 |
| `open-order-review` | `--id`（int64，请求体 `{"id":...}`） | 无 | 请求体必填 `id` |
| `node-alerts` | 无（三项均可选，建议至少传一项） | `--shipment-id`、`--booking-order-id`（int64）、`--biz-type` | 对应查询参数 `shipmentId`、`bookingOrderId`、`bizType` |
| `node-operation-logs` | `--biz-type`、`--biz-id`（int64）、`--node-code` | 无 | 三个路径参数；`bizType`/`nodeCode` 只接受字母、数字、下划线、点、短横线 |
| `exception-nodes` | `--biz-type`、`--biz-id`（int64） | 无 | 路径参数 |
| `exception-suggestions` | `--biz-type`、`--biz-id`（int64）、`--node-code` | 无 | 路径参数；节点须处于异常状态 |
| `node-definition-detail` | `--node-def-id`（int64） | 无 | 路径参数 |
| `forwarder-detail` | `--id`（int64） | 无 | 货代公司 ID |
| `forwarder-detail-by-email` | `--email` | 无 | 放 URL 查询串 |
| `forwarder-common-emails` | `--company-type`（`FORWARDER`/`TRUCKING`） | `--limit`（1–200，服务默认 10） | `companyType` 为路径参数，`limit` 为查询参数 |
| `import-task-detail` | `--id`（int64） | 无 | 导入任务 ID |

### 3.9 `BatchBookingProgressDTO`（`progress-statistics`、`progress-batch`）

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `bookingOrderIds` | `--booking-order-ids` | int64[] | 订舱单 ID 列表，必填；可逗号分隔或重复传入，CLI 按传入顺序合并为数组后发送。传空对象时服务端返回 `CHECK_PARAMS_ERROR: bookingOrderIds订舱单ID列表不能为空` |

### 3.10 `BusinessNodeSearchDTO`（`node-search`）

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `bizType` | `--biz-type` | string | 业务类型，实测值如 `BOOKING`、`SHIPMENT` |
| `bizId` | `--biz-id` | int64 | 业务实体 ID |
| `nodeCode` | `--node-code` | string | 节点代码，模糊搜索 |
| `nodeName` | `--node-name` | string | 节点名称，模糊搜索 |
| `nodeCategory` | `--node-category` | string | 节点类别，精确匹配 |
| `nodeStatus` | `--node-status` | string | 节点状态，单选；接口未定义枚举，实测值如 `PENDING`、`IN_PROGRESS`、`COMPLETED`、`AT_RISK`、`DELAYED`、`SKIPPED`、`EXCEPTION` |
| `nodeStatuses` | `--node-statuses` | string[] | 节点状态，多选，可重复 |
| `isMandatory` | `--is-mandatory` | boolean | 是否强制节点 |
| `plannedTimeStart` / `plannedTimeEnd` | `--planned-time-start` / `--planned-time-end` | string | 计划时间范围（ISO 8601） |
| `actualTimeStart` / `actualTimeEnd` | `--actual-time-start` / `--actual-time-end` | string | 实际时间范围（ISO 8601） |
| `operatorUserName` | `--operator-user-name` | string | 操作人名称，模糊搜索 |
| `createdTimeStart` / `createdTimeEnd` | `--created-time-start` / `--created-time-end` | string | 创建时间范围（ISO 8601） |

### 3.11 `BusinessNodeDefinitionSearchDTO`（`node-definition-search`）

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `cargoType` | `--cargo-type` | string | 货物类型 |
| `isActive` | `--is-active` | boolean | 是否激活 |
| `nodeCode` | `--node-code` | string | 节点代码，模糊搜索 |
| `nodeName` | `--node-name` | string | 节点名称，模糊搜索 |
| `nodeNameEn` | `--node-name-en` | string | 英文节点名称，模糊搜索 |
| `nodeCategory` | `--node-category` | string | 节点类别，精确匹配 |
| `applicableStage` | `--applicable-stage` | string | 适用阶段，精确匹配；实测值如 `BOOKING` |
| `isMandatory` | `--is-mandatory` | boolean | 是否强制节点 |

### 3.12 `ForwarderCompanySearchDTO`（`forwarder-search`）

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `companyName` | `--company-name` | string | 公司名称，模糊搜索 |
| `contactPerson` | `--contact-person` | string | 联系人，模糊搜索 |
| `contactPhone` | `--contact-phone` | string | 联系电话，模糊搜索 |
| `email` | `--email` | string | 邮箱地址，模糊搜索 |
| `keyword` | `--keyword` | string | 关键字，模糊搜索 |
| `companyType` | `--company-type` | string | `FORWARDER`、`TRUCKING` |
| `collaborationMode` | `--collaboration-mode` | string | `SYSTEM_BINDING`、`EMAIL_COLLABORATION` |

### 3.13 `SiVgmShipmentSearchDTO`（`shipment-si-vgm-search`）

请求体字段均来自 `ai-booking-collaboration-api.yaml`（18 个字段，均为可选），`page`/`size`/`sort` 走查询串（默认 `sort=etd,ASC`）。

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `shipperCountryCode` | `--shipper-country-code` | string | 发货方国家编码（ISO2，精确匹配） |
| `shipperContinentName` | `--shipper-continent-name` | string | 发货方大洲名称（精确匹配，取中台 name） |
| `consigneeCountryCode` | `--consignee-country-code` | string | 收货方国家编码（ISO2，精确匹配） |
| `consigneeContinentName` | `--consignee-continent-name` | string | 收货方大洲名称（精确匹配，取中台 name） |
| `branch` | `--branch` | string | 独立分支机构（精确匹配） |
| `keyword` | `--keyword` | string | 关键字：运单号 / SO 号 / 柜号 / 收货人（模糊） |
| `consigneeName` | `--consignee-name` | string | 收货人（精确匹配） |
| `pol` | `--pol` | string | 起运港（模糊） |
| `pod` | `--pod` | string | 目的港（模糊） |
| `vesselVoyage` | `--vessel-voyage` | string | 船名航次（模糊，同时匹配船名或航次） |
| `soNumber` | `--so-number` | string | SO 号（模糊） |
| `mblNumber` | `--mbl-number` | string | MBL 号（模糊，匹配运单提单号） |
| `bookingNumber` | `--booking-number` | string | 订舱需求单号（模糊） |
| `siCutOffStart` / `siCutOffEnd` | `--si-cutoff-start` / `--si-cutoff-end` | string | SI 截止时间起止（含） |
| `vgmCutOffStart` / `vgmCutOffEnd` | `--vgm-cutoff-start` / `--vgm-cutoff-end` | string | VGM 截止时间起止（含） |
| `checkedShipmentNumbers` | `--checked-shipment-numbers` | string[] | 已勾选运单号列表（可重复传入，CLI 按传入顺序合并为数组），用于判断是否在本次筛选结果集中；不传不发送该字段 |

### 3.14 `DocumentListSearchQuery`（`shipment-document-search`）

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `shipmentNumber` | `--shipment-number` | string | 运单号 |
| `bookingNumber` | `--booking-number` | string | 订舱单号 |
| `pol` | `--pol` | string | 起运港 |
| `pod` | `--pod` | string | 目的港 |
| `updateTimeStart` / `updateTimeEnd` | `--update-time-start` / `--update-time-end` | string | 更新时间起止 |
| `stage` | `--stage` | string | 单证阶段 |
| `alertLevel` | `--alert-level` | string | 预警等级 |

### 3.15 `ShipmentBookingNodeQueryDTO`（`shipment-node-search`）

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `bookingNumber` | `--booking-number` | string | 订单号（模糊匹配） |
| `portOfLoading` / `portOfDischarge` | `--port-of-loading` / `--port-of-discharge` | string | 起运港 / 目的港（模糊匹配） |
| `etdStart` / `etdEnd` | `--etd-start` / `--etd-end` | string | 预计出发时间范围 |
| `etaStart` / `etaEnd` | `--eta-start` / `--eta-end` | string | 预计到达时间范围 |
| `atdStart` / `atdEnd` | `--atd-start` / `--atd-end` | string | 实际出发时间范围 |
| `ataStart` / `ataEnd` | `--ata-start` / `--ata-end` | string | 实际到达时间范围 |
| `updateTimeStart` / `updateTimeEnd` | `--update-time-start` / `--update-time-end` | string | 更新时间范围 |

### 3.16 `MailAnalysisRecordSearchQuery`（`mail-record-search`、`mail-record-status-count`）

| JSON 字段 | CLI 参数 | 类型 | 说明 |
| --- | --- | --- | --- |
| `keyword` | `--keyword` | string | 关键词（服务端模糊匹配） |
| `receiveTimeStart` / `receiveTimeEnd` | `--receive-time-start` / `--receive-time-end` | string | 收件时间范围（ISO 8601） |
| `aiConfidenceLevel` | `--ai-confidence-level` | string | AI 置信度等级；接口未定义枚举，UAT 实测值如 `HIGH` |
| `processingStatus` | `--processing-status` | string | 处理状态；接口未定义枚举，UAT 实测值如 `PENDING`、`CREATED`、`IGNORED` |
| `senderEmail` | `--sender-email` | string | 发件人邮箱（模糊） |

### 3.17 `BookingOrderDTO`（`order-create`，创建订舱单）

yaml 中 `BookingOrderDTO` 共 69 个属性，**无 `required` 字段**，全部可选；描述为「订舱单请求（创建/更新共用）」，`POST /booking-orders/create` 的描述为「创建一个新的订舱单，初始状态为草稿」。请求体由 CLI 以 `--file`/`--json` 原样读取（仅做本地字段白名单与顶层类型校验，不裁剪 `null` 字段；顶层 `submit` 由 `--submit` 覆盖）。

**字段清单（69 个）**

| JSON 字段 | 类型 | 说明 |
| --- | --- | --- |
| `shipperId` | integer（int64） | 发货方 ID |
| `shipperName` | string | 发货方名称 |
| `shipperInfo` | string | 发货方信息 |
| `consigneeId` | integer（int64） | 收货方 ID |
| `consigneeName` | string | 收货方名称 |
| `consigneeInfo` | string | 收货方信息 |
| `notifyPartyId` | integer（int64） | 通知方 ID |
| `notifyPartyName` | string | 通知方名称 |
| `notifyPartyInfo` | string | 通知方信息 |
| `forwarderId` | integer（int64） | 货代公司 ID |
| `forwarderName` | string | 货代公司名称 |
| `portOfLoading` | string | 起运港（五字码，例 `CNSHA`） |
| `polName` | string | 起运港名称 |
| `polServiceType` | string | 起运港服务方式（例 `CY`） |
| `etd` | string（date-time） | 预计开航时间 |
| `portOfDischarge` | string | 目的港（五字码，例 `USLAX`） |
| `podName` | string | 目的港名称 |
| `podServiceType` | string | 目的港服务方式（例 `CY`） |
| `eta` | string（date-time） | 预计到港时间 |
| `polTimezone` | string | 起运港时区（例 `Asia/Shanghai`） |
| `podTimezone` | string | 目的港时区（例 `America/Los_Angeles`） |
| `vesselName` | string | 船名 |
| `voyageNumber` | string | 航次 |
| `scheduleCode` | string | 船期代码 |
| `serviceMode` | string | 服务方式：`PORT_TO_PORT`、`DOOR_TO_DOOR`、`PORT_TO_DOOR`、`DOOR_TO_PORT` |
| `tradeTerms` | string | 贸易条款（例 `FOB`） |
| `designatedCarrier` | string | 指定船司 |
| `contractType` | string | 合约类型 |
| `freightPaymentType` | string | 运费付款方式：`PP`、`CC`、`MX`、`P3` |
| `contractNumber` | string | 船东合约号 |
| `lclIdentification` | string | 拼箱标识 |
| `receipt` | object（`Door`） | 提货/收货地信息 |
| `delivery` | object（`Door`） | 送货/交付地信息 |
| `digitalBookingDetails` | object（`DigitalBookingDetails`） | 兼容原嵌套格式；建议使用顶层字段 |
| `isSplitBill` | boolean | 是否出分单 |
| `loadingType` | string | 配载类型（`FCL`/`LCL`） |
| `quantity` | integer（int32） | 数量 |
| `isGuaranteed` | boolean | 是否保舱 |
| `isDirect` | boolean | 是否要求直达 |
| `isInlandShipping` | boolean | 是否内陆托运 |
| `isCustomsDeclaration` | boolean | 是否带报关 |
| `proxyInsurance` | boolean | 代买保险 |
| `containers` | array（`BookingContainer[]`） | 集装箱信息列表 |
| `transits` | array（`Transit[]`） | 中转港信息列表 |
| `cargoType` | string | 货物类型（例 `General Cargo`） |
| `totalPackages` | integer（int32） | 总件数 |
| `totalPackagesUnit` | string | 总件数单位（例 `PX`） |
| `totalGrossWeight` | number | 总毛重 |
| `totalWeightUnit` | string | 总毛重单位（例 `KGM`） |
| `length` | number | 长（CM） |
| `width` | number | 宽（CM） |
| `height` | number | 高（CM） |
| `totalVolume` | number | 总体积 |
| `totalVolumeUnit` | string | 总体积单位（例 `CBM`） |
| `cargoDescription` | string | 货物描述 |
| `cargoReadyDate` | string（date-time） | 货好时间 |
| `marks` | string | 唛头 |
| `remarks` | string | 备注 |
| `emailToForwarder` | string | 发送给货代的主邮箱地址 |
| `emailCc` | string | 抄送邮箱地址（多个用逗号分隔） |
| `shipperAddress` | object（`BookingAddressDTO`） | 发货方地址 |
| `consigneeAddress` | object（`BookingAddressDTO`） | 收货方地址 |
| `notifyPartyAddress` | object（`BookingAddressDTO`） | 通知方地址 |
| `forwarders` | array（`BookingForwarderDTO[]`） | 货代邮箱列表 |
| `attachments` | array（`BookingAttachmentDTO[]`） | 附件列表 |
| `cargoItems` | array（`BookingCargoItemDTO[]`） | 货物明细列表 |
| `quoteDeadline` | string（date-time） | 报价截止时间 |
| `submit` | boolean | 是否直接提交（仅创建时有效） |
| `mailAnalysisRecordId` | integer（int64） | 关联邮件解析记录 ID（无描述） |

**嵌套对象定义**

`BookingAddressDTO`（`shipperAddress`、`consigneeAddress`、`notifyPartyAddress`，18 个字段，均可选）：

| JSON 字段 | 类型 | 说明 |
| --- | --- | --- |
| `companyName` | string | 公司名称 |
| `contactPerson` | string | 联系人 |
| `phoneCountryCode` | string | 电话国家代码 |
| `phone` | string | 联系电话 |
| `landlineAreaCode` | string | 座机区号 |
| `landline` | string | 座机号码 |
| `fax` | string | 传真号码 |
| `email` | string | 电子邮箱 |
| `country` | string | 国家 |
| `countryCode` | string | 国家 ISO2 编码（未补全时为空） |
| `province` | string | 省/州 |
| `provinceCode` | string | 一级行政区省/州编码（未补全时为空） |
| `continentName` | string | 大洲名称 |
| `city` | string | 城市 |
| `district` | string | 区/县 |
| `addressDetail` | string | 详细地址 |
| `postalCode` | string | 邮政编码 |
| `continentCode` | string | 大洲编码预留字段（`readOnly`，当前暂取中台 `continent.name`，与 `continentName` 同值） |

`Door`（`receipt`、`delivery`）：`code`（string）、`name`（string）、`date`（string，date-time）。

`DigitalBookingDetails`（`digitalBookingDetails`）：`freightPaymentType`（string）、`contractNumber`（string）、`lclIdentification`（string）、`receipt`（`Door`）、`delivery`（`Door`）。

`BookingContainer`（`containers[]`）：`containerNumber`（string）、`containerType`（string）、`containerTypeCode`（string）、`quantity`（integer，int32）、`containerCategory`（string）、`sealNo`（string）、`cargoLines`（`CargoLine[]`）。`CargoLine`：`itemLineNo`（integer，int32）、`pieceCount`（integer，int32）、`weightKg`（number）、`cbm`（number）。

`Transit`（`transits[]`）：`portCode`（string）、`portName`（string）、`portTimeZone`（string）、`vessel`（string）、`voyage`（string）、`eta`（string，date-time）、`etd`（string，date-time）、`sort`（integer，int32）。

`BookingForwarderDTO`（`forwarders[]`）：`forwarderId`（integer，int64）、`forwarderName`（string）、`multiTenancyCode`（string）、`multiTenancyName`（string）、`email`（string）、`ccEmails`（string）、`contactPerson`（string）、`contactPhone`（string）。

`BookingAttachmentDTO`（`attachments[]`）：`fileName`（string）、`filePath`（string）、`fileType`（string）、`fileSize`（integer，int64）。

`BookingCargoItemDTO`（`cargoItems[]`，`required: itemName、quantity`）：`poNumber`（string）、`itemName`（string，必填）、`quantity`（integer，int32，必填）、`unit`（string）、`grossWeight`（number）、`weightUnit`（string）、`netWeight`（number）、`length`（number）、`width`（number）、`height`（number）、`dimensionUnit`（string，导入默认 `m`）、`cbm`（number）、`volumeUnit`（string）、`hsCode`（string）、`marksAndNumbers`（string）。

**CLI 本地校验（未通过不发请求，退出码 2）**

- 必须传 `--confirm`，否则 `CONFIRM_REQUIRED`。
- `--file` 与 `--json` 二选一，否则 `MISSING_PAYLOAD`；`--file` 文件 ≤ 1 MiB、UTF-8，读取失败 `PAYLOAD_READ_FAILED`、超限 `PAYLOAD_TOO_LARGE`。
- 请求体须为 JSON 对象（否则 `INVALID_PAYLOAD`）、不能为空对象（`EMPTY_PAYLOAD`）；只接受上表 69 个顶层字段，出现其他键为 `UNKNOWN_FIELD`。
- 顶层字段按类型校验（`integer` 须为非布尔整数、`number` 须为整数或浮点且非布尔、`boolean` 须为布尔、`string` 须为字符串、`object` 须为对象、`array` 须为数组），不符为 `INVALID_FIELD_TYPE`；值为 `null` 放行；嵌套对象/数组内部不再做字段白名单校验。
- 默认写入 `submit=false`（创建草稿）；传 `--submit` 写入 `submit=true`；请求体自带 `submit:true` 但未传 `--submit` 时为 `SUBMIT_FLAG_REQUIRED`（不会被静默改写）。

## 4. 响应结构与要点

- `page` 形状：`data` 为对象，`content` 为对象数组，`totalElements` 为非负整数；其余字段（`totalPages`、`number`、`size`、`first`、`last`、`empty`、`pageable`、`sort`）原样转述。`order-search`、`order-recent-updated` 元素为 `BookingOrderListDTO`；`node-search` 元素为 `BusinessNodeOutputDTO`；`node-definition-search` 元素为 `BusinessNodeDefinitionOutputDTO`；`forwarder-search` 元素为 `ForwarderCompanyListDTO`；`shipment-list` 元素为运单列表项（含订舱单/运单号、承运人、船名航次、港口、ETD/ETA、状态等）；`shipment-si-vgm-search`、`shipment-document-search`、`shipment-node-search`、`mail-record-search` 元素分别见 4.1、4.2。
- `list` 形状：`data` 为对象数组。`receipt-list` 返回按货代分组的数组（`{forwarderId, forwarderName, receipts:[...]}`，`receipts` 元素字段见 `ReceiptListDTO`）；`progress-batch` 返回 `BookingProgressOverview[]`；`node-operation-logs`、`exception-nodes` 返回数组（UAT 实测为空数组）；`shipment-routes` 返回 `{portOfLoading,portOfDischarge}` 数组（UAT 存在重复组合）；`trucking-order-list` 返回派车单数组（见 4.3）。
- `strings` 形状：`data` 为字符串数组（`forwarder-common-emails`）。
- `int` 形状：`data` 为非负整数（`receipt-count`；`order-create` 为新订舱单 ID），布尔、字符串、负数、对象均判为结构不符（退出码 5）。
- `raw` 形状（仅 157 个写接口命令）：不做形状校验，`data` 原样输出；`success:true` 但无 `data` 键时输出 `null`；响应不是合法 JSON 时按结构不符（退出码 5）。
- `dict` 形状：`data` 为对象。各接口主要字段：
  - `order-detail`（`BookingOrderDetailDTO`）：`id`、`orderNumber`、`status`、`subStatus`、发货方/收货方/通知方信息、`forwarderId/forwarderName`、港口与船名航次、`containers`、`transits`、货物与体积重量、`forwarders`、`attachments`、`cargoItems`、`statusTimeline` 等。
  - `order-status-count`（`BookingOrderStatusCountDTO`）：`draftCount`、`inquiryCount`、`bookingCount`、`exportExecutionCount`、`inTransitCount`、`destinationExecutionCount`、`transportCompletedCount`、`financialReconciliationCount`、`closedCount`、`exceptionCount`、`totalCount`。
  - `order-statistics`（`BookingOrderStatisticsDTO`）：`currentMonthOrderCount`、`increaseComparedLastMonth`、`releasedTeu`、`yearOnYearGrowth`、`todayPendingWarningAlertCount`。
  - `receipt-detail`（`ReceiptDetailDTO`）：`id`、`bookingOrderId`、`forwarderId/forwarderName`、`portOfLoading/polName`、`portOfDischarge/podName`、`etd`、`isDirect`、`transitDays`、`carrierCode/carrierName`、`costDetails`、`receiptType`、`status`（`PENDING`/`PROCESSED`/`EXPIRED`）、`responseTime`、`expiryTime`、`remarks`、`canBeConfirmed`、`isExpired`。
  - `progress-statistics`（`ProgressStatisticsSummary`）：`totalBookings`、`completedBookings`、`inProgressBookings`、`delayedBookings`、`atRiskBookings`、`noShipmentsBookings`、`averageProgress`、`queryTime`。
  - `progress-order` / `progress-batch` 元素（`BookingProgressOverview`）：`bookingOrderId`、`orderNumber`、`portOfLoading/portOfDischarge`、`etd/eta`、`totalShipments`、`shipmentOverviews`、`overallProgress`、`totalCompletedNodes`、`totalActiveNodes`、`totalDelayedNodes`、`totalAtRiskNodes`、`totalExceptionNodes`、`status`（`NO_SHIPMENTS`/`NORMAL`/`IN_PROGRESS`/`AT_RISK`/`DELAYED`/`EXCEPTION`/`COMPLETED`）、`queryTime`。
  - `progress-overview`：`shipmentId`、`shipmentNumber`、`blNumber`、`vesselName`、`voyageNumber`、`cargoType`、`etd/eta/atd/ata`、`totalNodes`、`totalActiveNodes`、`completedNodes`、`skippedNodes`、`pendingNodes`、`inProgressNodes`、`delayedNodes`、`atRiskNodes`、`exceptionNodes`、`progress`、`status`、`currentNode` 等。
  - `booking-result`（`BookingResultDTO`）：`shipmentId`、`forwarderName`、`carrierCode/carrierName`、`polServiceType/podServiceType`、`soNumber`、`blNumber`、`vesselName`、`voyageNumber`、`isDirect`、`transitDays`、`portOfLoading/polName`、`portOfDischarge/podName`、`etd`、`eta`、`siCutOffTime`、`customsCutOffTime`、`cutOffTime`、`docCutOffTime`、`vgmCutOffTime`、`billType`（`1` 正本 / `3` 电放 / `5` 海运单）、`contractNumber`、`contractType`、`freightPaymentType`（`PP`/`CC`/`MX`）、`containerCostGroups`（`ContainerCostGroupDTO[]`：`containerType`、`containerCategory`、`costDetails`）、`mailId`、`confirmedReceiptId`、`mailRecord`（`MailRecordOutputDTO`：`mailId`、`senderEmail`、`senderName`、`subject`、`sendTime`、`contentText`、`aiSummary`）。UAT 样例中 `voyageNumber`、`isDirect`、`transitDays`、`containerCostGroups`、`confirmedReceiptId` 为 `null`。
  - `open-order-review`（`OpenApiBookingOrderDTO`）：`orderNumber`、`deadlineTime`、`acceptedTime`、`shipperName`、`contactName`、`contactPhone`、`cargoType`、`containerQuantity`、`portOfLoading/polName`、`portOfDischarge/podName`、`etd`、`eta`、`subStatus`、`marks`、`cargoDescription`、`contractType`、`isSplitBill`。未指定货代的订单返回 `FORWARDER_NOT_SPECIFIED: 当前未指定货代`（退出码 4）。
  - `node-alerts`（`BusinessNodeWithAlertResult`）：`skyVigilSubscriptionId`、`shipmentId`、`bookingOrderId`、`vesselName`、`voyageNumber`、`etd/eta`、`bookingNumber`、`shipmentNumber`、`soNumber`、`blNumber`、`carrierCode/carrierName`、`totalPackages`、`totalGrossWeight`、`totalVolume`、`businessNodes`、`warningAlerts`。
  - `node-search` 元素：`id`、`bizType`、`bizId`、`nodeDefId`、`nodeCode`、`nodeName`、`nodeCategory`、`nodeSequence`、`applicableStage`、`isMandatory`、`nodeStatus`、`plannedTime`、`actualTime`、`deadlineTime`、`operatorUserName`、`remark`、`hasAlert`、`alertLevel` 等。
  - `node-definition-statistics`（`ConfigurationStatistics`）：`totalDefinitions`、`activeDefinitions`、`inactiveDefinitions`、`mandatoryNodes`、`optionalNodes`、`fclNodes`、`lclNodes`。
  - `node-definition-search` 元素 / `node-definition-detail`：`nodeDefId`（UAT 实测为 `null`）、`nodeCode`、`nodeName`、`nodeNameEn`、`nodeCategory`、`description`、`nodeSequence`、`applicableStage`、`isMandatory`、`isActive` 等；不存在的 ID 返回 `NODE_DEFINITION_NOT_FOUND`（退出码 4）。
  - `forwarder-detail` / `forwarder-detail-by-email`（`ForwarderCompanyDetailDTO`）：`id`、`companyName`、`contactPerson`、`contactPhone`、`email`、`ccEmails`、`cooperationCount`、`contactCount`、`companyType`、`collaborationMode`、`companyCode`。
  - `forwarder-search` 元素（`ForwarderCompanyListDTO`）：`id`、`companyName`、`contactPerson`、`contactPhone`、`email`、`cooperationCount`、`contactCount`、`companyType`、`collaborationMode`、`companyCode`、`createdBy`、`createdTime`。
  - `mail-record-status-count`：`pendingCount`、`createdCount`、`ignoredCount`、`totalCount`（按当前筛选条件统计）。
  - `import-task-detail`（`ImportTaskOutPutDTO`）：`status`（`CREATED`/`SUCCESS`/`EXCEPTION`/`FAULT`）、`data`、`progress`。
### 4.1 运单查询响应要点（`shipment-*`）

- `shipment-detail`（UAT 样例 `6191800561076813824` / 订舱单 `6191764002315190272`，两者返回同一运单）：`id`、`shipmentNumber`（如 `BK202611130010-01`）、`bookingOrderId`、`bookingNumber`（如 `BK202611130010`）、`status`（`BOOKED` 等）、`forwarderId`、`soNumber` / `blNumber`（如 `OOLU2168202550`）、`carrierCode` / `carrierName`、`vesselName`、`voyageNumber`、`portOfLoading` / `portOfDischarge`、`etd` / `eta` / `atd` / `ata`、各截止时间、收/还柜地址等。`--shipment-id 1` 返回 `SHIPMENT_NOT_FOUND: 运单不存在，ID: 1`（退出码 4）；`--booking-order-id 1` 返回 `SHIPMENT_NOT_FOUND: 订舱单 [1] 下暂无关联运单`（退出码 4）。
- `shipment-full-detail`：在运单详情基础上聚合订舱单信息（UAT 实测 68 个顶层键），除上述字段外含 `shipperName` / `consigneeName`、货物与体积重量、`containers[]`（含 `items` 装箱明细、确认状态、VGM）、`transits`、`actualPackingSummary`、`receiptId`、`confirmedReceiptId`、`packingImportFileId` 等。字段可能为 `null`，按原样转述。
- `shipment-list`：分页对象；UAT 样例 `status=BOOKED&page=0&size=2` 首条 `id: 6064090421491478528`、`BK202605250004-01`、承运人 MAERSK、船名航次 `MAERSK ECHO 121S`、Shekou Pt → KHSIH、ETD 2026-03-19；带 `forwarderId=6190205942799024128` 返回 `6191800561076813824`。`status` 只接受 8 个枚举值，非法值在 CLI 本地拦截（服务端会报 `OTHER` 类型转换异常）。
- `shipment-routes`：数组，元素 `{portOfLoading, portOfDischarge}`；UAT 存在重复组合（如 `CNNBG → USLAX` 出现两条），按原样转述，不去重。
- `shipment-container-info`：对象。`summary` 含 `totalGrossWeight`、`totalCbm`、`totalQuantity`、`containerTypesSummary`（如 `20FR*1`）、`currentStatus`（如 `已预订`）；`containers` 元素含 `containerId`、`containerNo`、`preContainerNo`、`containerType`（如 `COC`）、`containerSize`（如 `20FR`）、`sealNo`、`confirmStatus`（如 `PENDING`）、`dataSource`（如 `IMPORT`）及 VGM/事件信息。
- `shipment-packing-details`：对象。含 `packingImportFileId`、`containers[]`、`currentContainerId`、`items`（分页对象，元素含 `id`、`itemName`、`poNo`、`quantity`、`unit`、`grossWeight` 等）；UAT 样例 `items.content[0]` 为 `BD505` / `AF-ZAS20260625` / 672.000 PCS / 470.4 kg。
- `shipment-si-vgm-search`：分页对象；UAT 样例 `keyword=BK202611130010` 命中 `6191800561076813824`（含 `soNumber`、`loadingType` 如 `LCL`、`forwarderName`、SI/VGM 截止时间等）。
- `shipment-document-search`：分页对象；UAT 样例 `bookingNumber=BK202611130010` 命中同一运单（`status: BOOKED`）。
- `shipment-node-search`：分页对象；元素含 `shipmentId`、`bookingNumber`、`polCode` / `polName`、`podCode` / `podName`、`etd` / `eta`、`loadType`、`nodeInstances[]`（`nodeCode` 如 `BOOKING_CONFIRM` 及其状态/时间）。

### 4.2 邮件解析记录响应要点（`mail-record-*`）

- `mail-record-search`：分页对象；UAT 样例（`processingStatus=PENDING`）元素含 `id`、`mailId`、`mailSubject`、`mailType`（如 `BOOKING_REQUEST`）、`senderEmail`、`receiveTime`（毫秒时间戳）、`processingStatus`（`PENDING` 等）、`aiConfidenceLevel`（如 `HIGH`）、`extractedData`（抽取字段）等。
- `mail-record-status-count`：对象，`pendingCount`、`createdCount`、`ignoredCount`、`totalCount`；UAT 无筛选时为 `16 / 1 / 1 / 18`，带 `processingStatus=PENDING` 时 `pendingCount` 与 `totalCount` 均为 16（按筛选条件统计）。
- `mail-record-detail`：单条完整记录，含 `mailSubject`、`senderEmail`、`receiveTime`、`attachmentInfo`（如文件名 `海运出口委托书.pdf`）、`extractedData`、`mailThread` 等；不存在的 ID 返回 `MAIL_ANALYSIS_RECORD_NOT_FOUND: 邮件解析记录不存在，ID: ID`（退出码 4）。
- `mail-record-booking-order`：返回 `BookingOrderDetailDTO` 形状（含 `mailAnalysisRecordId`、当事人、港口、货物等）；解析草稿尚未建单时 `id` / `orderNumber` / `status` / `subStatus` 为 `null`，应说明尚未生成订舱单，不当作有效订舱单。记录不存在时返回业务错误（退出码 4）。

### 4.3 派车单响应要点（`trucking-order-list`）

- `trucking-order-list`：数组（不分页）；UAT 样例 `--booking-order-id 6191764002315190272` 与 `--shipment-id 6191800561076813824` 返回同一数组，首条含 `id`、`truckingOrderNo`（如 `PX-20261116-0002`）、`status`（如 `PENDING_ACCEPT`）、`pickupTime`、`cutoffTime`、`pickupAddress`、司机/车牌、地址与 `nodes` 等。
- 订舱单无关联运单时返回 `SHIPMENT_NOT_FOUND: 订舱单 [ID] 下暂无关联运单`（退出码 4）；两项都不传时本地返回 `MISSING_PARAM`（退出码 2，不发请求；服务端直连报 `PARAM_MISSING: shipmentId 和 bookingOrderId 至少需要传入一个`）。
- 只查询派车单，不创建派车单、不修改派车单状态。
- 分页对象的 `totalElements` 为服务端总数，不能用当前 `content` 条数重算或覆盖；当前页为空不代表全库无数据。

## 5. 错误判定

- 网关 `{"success":false,"errorCode":"401|403|API_KEY_INVALID",...}` → 鉴权失败（退出码 3）；其他业务失败（含 `ENTITY_NOT_FOUND`、`FORWARDER_NOT_SPECIFIED`、`INVALID_NODE_STATUS`、`SHIPMENT_NOT_FOUND`、`NODE_DEFINITION_NOT_FOUND`、`MAIL_ANALYSIS_RECORD_NOT_FOUND`、`PARAM_MISSING`、`CHECK_PARAMS_ERROR`）→ 退出码 4，`message` 保留 `errorCode: message`，不视为空结果。
- 网关 `{"success":true,"data":...}` → 取 `data` 后按形状校验；裸响应直接按形状校验。
- HTTP 401/403 → 退出码 3；3xx 重定向被拦截 → 退出码 5；其他非 2xx（含 404）→ 退出码 4；超时/连接失败 → 退出码 5；不自动重试。
- 响应不符合结构（如 `page` 缺 `content`/`totalElements`，`totalElements` 为负或非整数，`content` 非对象数组，`list` 非对象数组，`strings` 非字符串数组，`int` 非非负整数，`dict` 非对象）→ 退出码 5。
- `order-create`：本地 `--confirm` 缺失、请求体缺失/超限/非法 JSON/空对象/未知字段/类型不符/`SUBMIT_FLAG_REQUIRED` 均在发请求前以退出码 2 拦截；服务端字段校验失败按其 `errorCode`/`message` 以业务失败（退出码 4）转述；成功返回新订舱单整数 ID（`data`），可用 `order-detail --id <新ID>` 回查，不要因未见订舱单号而重复建单。
- 157 个写接口命令：`CONFIRM_REQUIRED`、`FORCE_REQUIRED`、`MISSING_PAYLOAD`、`PAYLOAD_READ_FAILED`、`PAYLOAD_TOO_LARGE`、`INVALID_PAYLOAD`、`EMPTY_PAYLOAD`、`UNKNOWN_FIELD`、`MISSING_FIELD`、`INVALID_FIELD_TYPE` 与参数错误（缺必填路径/查询/请求头参数、路径参数格式不符）均在发请求前以退出码 2 拦截；服务端字段校验失败按业务失败（退出码 4）转述 `errorCode`/`message`；`success:false` 的 401/403/`API_KEY_INVALID` 按退出码 3；`data` 原样输出（缺 `data` 为 `null`）。
