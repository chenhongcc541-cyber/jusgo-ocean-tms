# JusGo 订舱协同连接配置（UAT）

配置保存在 [platform-connection.json](platform-connection.json)，不保存令牌。

| 配置 | 值 |
| --- | --- |
| 环境 | 仅 UAT |
| 网关 | `https://uat.jusda.cloud/api/` |
| `BOOKING_AGENT` | `booking-digital-agent-service`（服务基址 `https://uat.jusda.cloud/api/booking-digital-agent-service`），承载 8 个查询子命令 |
| `BOOKING_COLLAB` | `ai-booking-collaboration`（服务基址 `https://uat.jusda.cloud/api/ai-booking-collaboration`），承载 200 个子命令（42 个只读查询 + 158 个写命令：专用建单 `order-create` + 157 个写接口命令；`order-search` 起，写接口命令见 [写接口命令](booking/write-api.md)） |
| 鉴权 | `Authorization: Bearer <UAT 令牌>` |
| CLI 默认请求头 | 保留 `clientId: jus_go` |
| 内容协商 | `Accept: application/json`；发送 JSON 请求体时带 `Content-Type: application/json`；`shipment-sea-waybill-create` 发送 XML 请求体时带 `Content-Type: application/xml` |

URL 由公共网关、服务前缀和 [HTTP 合同](booking/http-api.md) 中的操作路径拼接。CLI 只接受发行版确认的 UAT 网关与两个服务前缀，不接受任意 URL、不跟随重定向、不绕过 TLS 校验。只读取 `JUSGO_BOOKING_UAT_TOKEN`，不回退至船期或生产变量；配置方式见 [凭证说明](get-token.md)。

## 服务前缀核对记录（2026-12-28、2026-12-30）

- 匿名读取 `GET https://uat.jusda.cloud/api/actuator/gateway/routes`（227 条路由）：存在 `booking-digital-agent-service → lb://BOOKING-DIGITAL-AGENT-SERVICE`、`ai-booking-collaboration → lb://AI-BOOKING-COLLABORATION`，RewritePath 去除服务前缀后转发到服务根。
- 两个服务的 OpenAPI 文档 `GET /api/booking-digital-agent-service/v3/api-docs`、`GET /api/ai-booking-collaboration/v3/api-docs` 均返回 200（69 / 208 个路径），均带 UAT 令牌。另核对新提供的 `ai-booking-collaboration-api.yaml`（OpenAPI 3，244 个路径 / 261 个 operation，25 个 tag，`servers: http://localhost:8080`，仅作路径与字段参考，基址仍用 UAT 网关）。
- 用有效 UAT API Key（`JUSGO_BOOKING_UAT_TOKEN`）实测以下 50 个只读接口均返回 HTTP 200：
  - `booking-digital-agent-service` 8 个：`POST /api/v1/booking-entities/search`、`.../booking-entities/dropdown`、`GET .../booking-entities/match`（业务 `ENTITY_NOT_FOUND`，因 UAT 无订舱主体数据）、`POST .../booking-results/search`、`.../booking-suppliers/search`、`.../booking-tasks/statistics`、`.../booking-tasks/monitor/search`、`.../booking-email-configs/search`。
  - `ai-booking-collaboration` 42 个只读：`POST /booking-orders/search`、`GET /booking-orders/{id}`、`POST /booking-orders/status-count`、`GET /booking-orders/statistics`、`GET /booking-orders/recent-updated`、`GET /booking-orders/schedule-prefill`、`GET /booking-orders-receipt/{id}/list|count`、`GET /booking-orders-receipt/{id}/{receiptId}`、`POST /tracking-progress/booking-orders/transport-progress/statistics|batch`、`GET /tracking-progress/booking-order/{id}/transport-progress`、`GET /tracking-progress/business-nodes/{bizType}/{bizId}/progress-overview`、`GET /shipments/booking-result`、`GET /shipments/detail`、`GET /shipments/full-detail`、`GET /shipments/list`、`GET /shipments/routes`、`GET /shipments/container-info`、`GET /shipments/packing-details`、`POST /shipments/si-vgm/search`、`POST /shipments/documents/search`、`POST /shipments/booking-nodes/search`、`POST /open/booking-order/review`、`POST /business-nodes/search`、`GET /business-nodes/nodes-with-alerts`、`GET /business-nodes/{bizType}/{bizId}/nodes/{nodeCode}/operation-logs`、`GET /business-nodes/{bizType}/{bizId}/exception-nodes`、`GET .../exception-suggestions`、`POST /business-node-definitions/search`、`GET /business-node-definitions/statistics`、`GET /business-node-definitions/{nodeDefId}`、`POST /forwarder-companies/page-search`、`GET /forwarder-companies/detail/{id}`、`GET /forwarder-companies/detail/by-email`、`GET /forwarder-companies/common-emails/{companyType}`、`POST /mail-analysis-records/page-search`、`POST /mail-analysis-records/status-count`、`GET /mail-analysis-records/{id}`、`GET /mail-analysis-records/{id}/booking-order`、`GET /trucking-orders/list`、`GET /import-tasks/{id}`。
- 写入接口 `POST /booking-orders/create`（`order-create`）：UAT `api-docs`（208 个路径）已暴露该路径（`post`），请求体 `BookingOrderDTO`（yaml 69 个属性、无 `required`），响应 `ApiResultLong`；按 yaml 与 api-docs 实现并纳入为第 51 个子命令，须 `--confirm`、默认草稿。**未做真实建单实测**（仅离线测试），不将其计入「实测 HTTP 200 的 50 个只读接口」。
- 写接口命令（157 个，按 yaml 生成）：将 `ai-booking-collaboration-api.yaml` 除只读接口与 `POST /booking-orders/create` 外的全部写操作（POST/PUT/DELETE，25 个 tag）全量生成为写命令，注册表为 `scripts/write-registry.json`（157 个命令、75 个 DTO 字段清单），说明见 [写接口命令](booking/write-api.md)。全部须 `--confirm`，其中 41 个高危命令（HTTP DELETE 及取消/关闭/拒绝/撤回/合并/重订/发送/催办/提醒类等）还须 `--force`；请求体按 DTO 顶层字段白名单与类型本地校验，其中 `shipment-sea-waybill-create` 为 XML 请求体；38 个属集成/内部/演示类 tag（`IM订舱对接`、`预警集成接口`、`预警监测管理（Admin）`、`open-api-for-booking`、`si-vgm-confirmation-controller`、`外部数据集成接口`、`主数据结构化`、`用户接口`、`digital-booking-controller`）。**157 个写接口命令均未对 UAT 执行真实写入**（仅离线测试与 yaml/api-docs 路径核对）；其中 `/booking-requirements/*`、`/booking-inquiry/*`、`/booking-orders/{id}/digital-booking` 等已知 404 路径调用返回 HTTP 404（退出码 4），已在 `write-api.md` 中标注。
- 已探测但未纳入的 `ai-booking-collaboration` 只读接口与范围：
  - HTTP 404（UAT 未部署）：`/booking-requirements/*`、`/booking-inquiry/booking-order-requirements`、`/operation-logs*`、`/booking-orders/{id}/digital-booking`、`/booking-orders/{id}/fulfillment-progress`、`/shipments/si-vgm/branches`。其中存在写操作的路径已按 yaml 提供为写命令（调用返回 404，退出码 4）；无写操作的只读路径不提供查询命令。
  - HTTP 200 但仅返回业务错误，无成功样例：`POST /booking-orders/forwarder/search`（`ILLEGAL_ARGUMENT`）、`GET /booking-orders/{bookingOrderId}/container-details`（`OTHER` 未知异常）。
  - 二进制响应：`GET /shipments/packing-details/export` 返回 xlsx 二进制（PK 头），CLI 仅解析 JSON，不纳入。
  - 写操作与回调：yaml 中的写操作（订舱单提交/确认/取消/删除、回执创建与费用更新、运单订舱结果编辑、装箱明细导入、派车单创建与状态变更、邮件解析记录新增/修改、单证管理/单证预警/租户单证配置写操作、预警规则/预警记录/预警事件、主数据结构化、外部数据集成、`/open/*`、`/im/*` 回调、SI/VGM 提交与确认、`/person/*` 演示接口等）除 `POST /booking-orders/create`（`order-create`）外均已由 157 个写接口命令承接；主数据结构化只读接口 `GET /master-data-structuring/staging/{requestId}` 未纳入。
- 原文档 v1.0.0 的 `POST /api/sharp-tdoc/booking-entity-configs/search` 在 2026-12-23、12-26、12-28 实测均为 Spring 裸 404（`path: /booking-entity-configs/search`），该前缀未部署此接口，已从本 skill 移除，未纳入任何子命令。
- 生产网关 219 条路由中存在 `booking-digital-agent-service` 与 `ai-booking-collaboration` 路由、无 `sharp-tdoc`；本 skill 不接生产，不切换环境。
