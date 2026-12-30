# 订舱协同写接口命令（UAT）

来源：`ai-booking-collaboration-api.yaml`（OpenAPI 3）中 `ai-booking-collaboration` 服务的全部写操作（非 GET、且不属于查询/统计/分页/解析类 POST），共 **157 个子命令**；另有创建订舱单的专用命令 `order-create`（`POST /booking-orders/create`，见 [HTTP 合同 3.17](http-api.md)）。两者合计 158 个写命令。

> 实测状态：除 `order-create` 核对过 UAT `api-docs` 路径外，本页 157 个写命令均**未做真实写入实测**（仅按 yaml 合同实现离线测试）；其中 `/booking-requirements/*`、`/booking-inquiry/*`、`/booking-orders/{id}/digital-booking`、`/operation-logs*` 等路径此前只读探测为 404（UAT 未部署），调用会返回 HTTP 404（退出码 4）。`IM订舱对接`、`预警集成接口`、`预警监测管理（Admin）`、`open-api-for-booking`、`si-vgm-confirmation-controller`、`外部数据集成接口`、`主数据结构化`、`用户接口` 标注为集成/内部/演示类，非人工业务操作首选，仅在用户明确要求时调用。

## 1. 通用规则

- **确认门禁**：所有写命令必须传 `--confirm`，否则本地 `CONFIRM_REQUIRED`（退出码 2，不发请求）。
- **高危二次确认**：删除类（HTTP DELETE）及取消/关闭/拒绝/忽略/撤回/中止/合并/重订/解封/批量封版/发送邮件/催办/提醒类命令还须传 `--force`，否则本地 `FORCE_REQUIRED`（退出码 2，不发请求）。执行前必须向用户展示目标对象、路径参数与请求体并取得明确同意，不得连续批量执行。
- **参数命名**：路径参数与查询参数按 yaml 字段名转 kebab-case，如 `bookingOrderId` → `--booking-order-id`、`isActive` → `--is-active`；路径参数必填，整数路径参数只接受非负整数，数值路径参数只接受非负数值，字符串路径参数只接受 1–128 位不含空白、控制字符或 `/` 的文本并做 URL 编码（如 `mailId` 可含 `@`）；查询参数布尔值写 `true`/`false`；请求头参数同样以 `--<kebab>` 传入（如 `--idempotency-key`）。
- **请求体**：有请求体的命令用 `--file <json路径>` 或 `--json '<json>'` 二选一（≤1 MiB、UTF-8、不接受 NaN/Infinity）；顶层字段须属于该接口 DTO 的字段白名单且类型匹配（`null` 放行），DTO 的 `required` 字段必填且不能为 `null`；数组型请求体须为非空 JSON 数组，整数数组元素须为非负整数，对象数组元素按对应 DTO 校验顶层字段、`required` 与类型（如 `order-confirm` 的 `CostDetail`、`shipment-container-update` 的 `UpdateContainerCommand`、`external-data-node-times-update` 的 `NodeTimeUpdateDTO`）。`shipment-sea-waybill-create` 接受 XML 文本（`--file` 或 `--json` 均可，按 `Content-Type: application/xml` 发送）。无请求体的命令传入 `--file`/`--json` 会被 argparse 拒绝。
- **本地拦截（退出码 2，未发请求）**：`CONFIRM_REQUIRED`、`FORCE_REQUIRED`、`MISSING_PAYLOAD`、`PAYLOAD_READ_FAILED`、`PAYLOAD_TOO_LARGE`、`INVALID_PAYLOAD`、`EMPTY_PAYLOAD`、`UNKNOWN_FIELD`、`MISSING_FIELD`、`INVALID_FIELD_TYPE`、参数格式错误。
- **响应**：不做严格形状校验（`data` 原样输出，缺 `data` 时为 `null`）；`success:false` 按业务失败退出码 4 转述 `errorCode: message`；鉴权失败退出码 3；HTTP/网络异常退出码 4/5，不自动重试。
- **不做的事**：不自动推断请求体、不替用户补造 ID、不绕过 `--confirm`/`--force`、失败后不自动重试或换接口重放。

## 2. 高危命令（需 `--confirm` + `--force`，共 41 个）

| 命令 | 方法 | 路径 | 说明 |
| --- | --- | --- | --- |
| `digital-booking-rebook` | POST | `/booking-orders/{id}/digital-booking/rebook` | 重试已确认终结的数字人订舱 |
| `open-booking-order-reject` | POST | `/open/booking-order/reject` | 拒绝接单 |
| `node-definition-delete` | DELETE | `/business-node-definitions/{nodeDefId}` | 删除节点定义 |
| `document-batch-seal` | POST | `/documents/batch-seal` | 批量封版 |
| `document-batch-send-email` | POST | `/documents/batch-send-email` | 批量发送单证邮件 |
| `document-checklist-notify-forwarder` | POST | `/documents/checklist/{checklistItemId}/notify-forwarder` | 提醒货代上传单证 |
| `document-checklist-urge-forwarder` | POST | `/documents/checklist/{checklistItemId}/urge-forwarder` | 催办货代上传单证 |
| `document-delete` | DELETE | `/documents/{id}` | 删除单证 |
| `document-remind` | POST | `/documents/shipments/{shipmentId}/remind` | 发送催办通知 |
| `document-send` | PUT | `/documents/{id}/send` | 发送单证 |
| `document-send-to-forwarder` | POST | `/documents/send-to-forwarder` | 发送单证给货代 |
| `document-unseal` | POST | `/documents/{id}/unseal` | 解封单证（V1.4.0） |
| `document-alert-close` | PUT | `/documents/alerts/{id}/close` | 关闭预警 |
| `person-delete` | DELETE | `/person/{id}` | person-delete |
| `document-config-delete` | DELETE | `/document-config/{id}` | 删除单证类型 |
| `order-abort-quotation` | POST | `/booking-orders/{id}/abort-quotation` | 中止询价 |
| `order-attachment-delete` | DELETE | `/booking-orders/{bookingOrderId}/attachments/{attachmentId}` | 删除附件 |
| `order-cancel` | POST | `/booking-orders/{id}/cancel` | 取消订舱单 |
| `order-cargo-item-delete` | DELETE | `/booking-orders/{bookingOrderId}/cargo-items/{cargoItemId}` | 删除货物明细 |
| `order-delete` | DELETE | `/booking-orders/{id}` | 删除订舱单 |
| `order-forwarder-delete` | DELETE | `/booking-orders/{bookingOrderId}/forwarders/{forwarderId}` | 删除货代 |
| `order-merge` | POST | `/booking-orders/merge` | 合并订舱单 |
| `order-rebook` | POST | `/booking-orders/{id}/rebook` | 重新订舱 |
| `order-recall` | POST | `/booking-orders/{id}/recall` | 撤回订舱单 |
| `order-status-changed-notify` | POST | `/booking-orders/status-changed` | 订舱单状态变更通知 |
| `requirement-accept-close` | POST | `/booking-requirements/{id}/accept/close` | 关闭承接 |
| `requirement-cancel` | POST | `/booking-requirements/{id}/cancel` | 取消需求 |
| `requirement-close` | POST | `/booking-requirements/{id}/close` | 关闭需求 |
| `requirement-ignore` | POST | `/booking-requirements/{id}/ignore` | 忽略需求（仅待处理状态允许） |
| `requirement-quote-delete` | DELETE | `/booking-requirements/{id}/quotes/{quoteId}` | 删除报价（仅未接受） |
| `forwarder-delete` | DELETE | `/forwarder-companies/delete/{id}` | 删除货代公司 |
| `shipment-cancel` | POST | `/shipments/{id}/cancel` | 取消运单 |
| `shipment-container-delete` | DELETE | `/shipments/{shipmentId}/containers/{containerId}` | 删除集装箱 |
| `shipment-test-send-email` | POST | `/shipments/{id}/test-send-email` | 测试发送邮件 |
| `mail-record-delete` | DELETE | `/mail-analysis-records/{id}` | 删除邮件解析记录 |
| `mail-record-ignore` | PUT | `/mail-analysis-records/{id}/ignore` | 忽略邮件解析记录 |
| `warning-event-close` | PUT | `/warning-alerts/{id}/close` | 关闭预警事件 |
| `warning-event-delete` | DELETE | `/warning-alerts/{id}` | 删除预警事件 |
| `warning-scan-unsealed-document` | POST | `/admin/warning/scan/unsealed-document` | 手动触发单证封版超期预警扫描 |
| `warning-rule-delete` | DELETE | `/warning-rules/{templateId}` | 删除模板 |
| `warning-rule-item-remove` | DELETE | `/warning-rules/{templateId}/rule-items/{ruleItemId}` | 移除规则项 |

## 3. 命令清单（按域分组）

| 域 | 命令数 | 说明 |
| --- | --- | --- |
| IM订舱对接 | 2 | IM 订舱回调（集成类） |
| digital-booking-controller | 3 | 数字人订舱（集成类，UAT 此前探测 404） |
| open-api-for-booking | 5 | OpenAPI 拒绝接单/单证审核/创建运单/回写（集成类） |
| si-vgm-confirmation-controller | 2 | SI/VGM 确认裁决（集成类） |
| 业务节点定义管理 | 6 | 节点定义增删改、复制、排序、启停 |
| 业务节点管理 | 3 | 节点初始化、状态与时间更新 |
| 主数据结构化 | 2 | AI 结构化解析与别名回写（集成类） |
| 单证管理 | 16 | 单证上传、封版/解封、发送、催办、分析、确认状态 |
| 单证预警 | 3 | 单证预警创建、处理、关闭 |
| 外部数据集成接口 | 9 | 船期/节点时间/截止时间更新（集成类） |
| 派车单管理 | 3 | 派车单创建与状态更新 |
| 用户接口 | 6 | person 演示接口（集成/演示类） |
| 租户单证配置 | 6 | 单证类型配置增删改、排序、启停 |
| 订舱回执管理 | 3 | 回执提交、修改、费用更新 |
| 订舱管理 | 21 | 订舱单提交/确认/取消/撤回/重订/合并、状态与时间线更新、导入、子对象删除 |
| 订舱需求管理 | 11 | 需求创建/修改/接单/取消/关闭/忽略/报价（UAT 此前探测 404） |
| 询价与报价 | 3 | 询价/报价/接受报价（UAT 此前探测 404） |
| 货代公司管理 | 3 | 货代公司增删改 |
| 运单管理 | 17 | 运单创建/关联/状态/阶段/装柜/集装箱确认/导出导入 |
| 运输异常协作 | 2 | 标记/解决异常节点 |
| 邮件解析记录管理 | 6 | 邮件解析记录增删改、忽略 |
| 预警事件管理 | 5 | 预警事件增删、已读、关闭、解决 |
| 预警实例管理 | 3 | 预警触发、确认、解决 |
| 预警监测管理（Admin） | 4 | 预警扫描（Admin，内部维护） |
| 预警规则管理 | 8 | 预警规则模板与规则项维护、导入、启停 |
| 预警集成接口 | 5 | 预警事件回调（集成类） |

### IM订舱对接（2 个）

> 集成/内部/演示类接口，非人工业务操作首选；仅在用户明确要求时使用。

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `im-booking-create-callback` | POST | `/im/booking-orders/callbacks/booking-create` | — | — | `ImCallbackRequest` | 接收IM订舱创建回调；需 `--file`/`--json` |
| `im-booking-query-callback` | POST | `/im/booking-orders/callbacks/booking-query` | — | — | `ImCallbackRequest` | 接收IM订舱查询回调；需 `--file`/`--json` |

### digital-booking-controller（3 个）

> 集成/内部/演示类接口，非人工业务操作首选；仅在用户明确要求时使用。

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `digital-booking-offline` | POST | `/booking-orders/{id}/offline-booking` | `id`（int） | — | `OfflineRegistration` | 登记线下已订舱结果；需 `--file`/`--json` |
| `digital-booking-rebook` | POST | `/booking-orders/{id}/digital-booking/rebook` | `id`（int） | — | `RetryRequest` | 重试已确认终结的数字人订舱；需 `--force`，需 `--file`/`--json` |
| `digital-booking-submit` | POST | `/booking-orders/{id}/digital-booking` | `id`（int） | — | — | 向船东发起数字人订舱 |

### open-api-for-booking（5 个）

> 集成/内部/演示类接口，非人工业务操作首选；仅在用户明确要求时使用。

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `open-booking-order-reject` | POST | `/open/booking-order/reject` | — | — | `OpenApiBookingOrderRejectDTO` | 拒绝接单；需 `--force`，需 `--file`/`--json` |
| `open-digital-booking-callback` | POST | `/open/digital-booking/callback` | — | — | — | 数字人订舱回写 |
| `open-document-confirm` | POST | `/open/document/confirm` | — | — | `OpenApiDocumentConfirmDTO` | 货代确认单证；需 `--file`/`--json` |
| `open-document-review-submit` | POST | `/open/document/review/submit` | — | — | `OpenApiDocumentReviewSubmitDTO` | 提交货代审核决策（同时支持单条/批量）；需 `--file`/`--json` |
| `open-shipment-create` | POST | `/open/shipment/create` | — | — | `OpenApiCreateShipmentDTO` | 创建运单；需 `--file`/`--json` |

### si-vgm-confirmation-controller（2 个）

> 集成/内部/演示类接口，非人工业务操作首选；仅在用户明确要求时使用。

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `si-vgm-action` | POST | `/shipments/{id}/si-vgm/confirmations/actions` | `id`（int） | — | `Action` | 发起 SI/VGM 确认或驳回；需 `--file`/`--json` |
| `si-vgm-sync` | POST | `/internal/si-vgm/confirmations/sync` | — | — | `Result` | 提单侧同步 SI/VGM 最终裁决结果；需 `--file`/`--json` |

### 业务节点定义管理（6 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `node-definition-copy` | POST | `/business-node-definitions/copy` | — | — | `CopyNodeDefinitionsDTO` | 复制节点定义；需 `--file`/`--json` |
| `node-definition-create` | POST | `/business-node-definitions` | — | — | `CreateNodeDefinitionDTO` | 创建节点定义；需 `--file`/`--json` |
| `node-definition-delete` | DELETE | `/business-node-definitions/{nodeDefId}` | `nodeDefId`（int） | — | — | 删除节点定义；需 `--force` |
| `node-definition-sequence-update` | POST | `/business-node-definitions/batch-update-sequence` | — | — | `BatchUpdateSequenceDTO` | 批量更新节点顺序；需 `--file`/`--json` |
| `node-definition-toggle-active` | PUT | `/business-node-definitions/{nodeDefId}/toggle-active` | `nodeDefId`（int） | `active`*、`operatorName` | — | 激活/停用节点定义 |
| `node-definition-update` | PUT | `/business-node-definitions/{nodeDefId}` | `nodeDefId`（int） | — | `UpdateNodeDefinitionDTO` | 更新节点定义；需 `--file`/`--json` |

### 业务节点管理（3 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `node-init` | POST | `/business-nodes/{bizType}/{bizId}/init` | `bizType`、`bizId`（int） | — | — | 初始化业务节点 |
| `node-status-update` | PUT | `/business-nodes/{bizType}/{bizId}/nodes/{nodeCode}/status` | `bizType`、`bizId`（int）、`nodeCode` | — | `UpdateNodeStatusDTO` | 更新节点状态；需 `--file`/`--json` |
| `node-time-update` | PUT | `/business-nodes/nodes/time` | — | — | `UpdateNodeTimeDTO` | 更新节点时间；需 `--file`/`--json` |

### 主数据结构化（2 个）

> 集成/内部/演示类接口，非人工业务操作首选；仅在用户明确要求时使用。

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `master-data-batch-rematch` | POST | `/master-data-structuring/batch-rematch` | — | — | `BatchFieldRematchDTO` | 整票批量重匹配别名回写；需 `--file`/`--json` |
| `master-data-structure` | POST | `/master-data-structuring/structure` | — | — | `MasterDataStructuringDTO` | 结构化AI解析文本；需 `--file`/`--json` |

### 单证管理（16 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `document-analyze` | POST | `/documents/{id}/analyze` | `id`（int） | — | — | 手动触发AI分析 |
| `document-batch-seal` | POST | `/documents/batch-seal` | — | — | `BatchSealDocumentDTO` | 批量封版；需 `--force`，需 `--file`/`--json` |
| `document-batch-send-email` | POST | `/documents/batch-send-email` | — | — | `BatchSendDocumentDTO` | 批量发送单证邮件；需 `--force`，需 `--file`/`--json` |
| `document-check-alert` | POST | `/documents/{id}/check-alert` | `id`（int） | — | — | 手动触发单证预警检查 |
| `document-checklist-generate` | POST | `/documents/checklist/generate` | — | — | `GenerateChecklistDTO` | 生成单证清单；需 `--file`/`--json` |
| `document-checklist-notify-forwarder` | POST | `/documents/checklist/{checklistItemId}/notify-forwarder` | `checklistItemId`（int） | `shipmentId`* | `NotifyForwarderDTO` | 提醒货代上传单证；需 `--force`，需 `--file`/`--json` |
| `document-checklist-urge-forwarder` | POST | `/documents/checklist/{checklistItemId}/urge-forwarder` | `checklistItemId`（int） | — | `UrgeForwarderDTO` | 催办货代上传单证；需 `--force`，需 `--file`/`--json` |
| `document-confirmation-update` | PUT | `/documents/{id}/confirmation` | `id`（int） | — | `UpdateDocumentConfirmationDTO` | 更新单证确认状态；需 `--file`/`--json` |
| `document-delete` | DELETE | `/documents/{id}` | `id`（int） | — | — | 删除单证；需 `--force` |
| `document-remind` | POST | `/documents/shipments/{shipmentId}/remind` | `shipmentId`（int） | — | `TriggerReminderDTO` | 发送催办通知；需 `--force`，需 `--file`/`--json` |
| `document-reupload` | PUT | `/documents/{id}/reupload` | `id`（int） | — | `ReuploadDocumentDTO` | 重新上传单证；需 `--file`/`--json` |
| `document-seal` | PUT | `/documents/{id}/seal` | `id`（int） | — | `SealDocumentDTO` | 封版/解封单证；需 `--file`/`--json` |
| `document-send` | PUT | `/documents/{id}/send` | `id`（int） | — | `SendDocumentDTO` | 发送单证；需 `--force`，需 `--file`/`--json` |
| `document-send-to-forwarder` | POST | `/documents/send-to-forwarder` | — | — | `SendDocumentToForwarderDTO` | 发送单证给货代；需 `--force`，需 `--file`/`--json` |
| `document-unseal` | POST | `/documents/{id}/unseal` | `id`（int） | — | `SealDocumentDTO` | 解封单证（V1.4.0）；需 `--force`，需 `--file`/`--json` |
| `document-upload` | POST | `/documents/upload` | — | — | `UploadDocumentDTO` | 上传单证；需 `--file`/`--json` |

### 单证预警（3 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `document-alert-close` | PUT | `/documents/alerts/{id}/close` | `id`（int） | — | — | 关闭预警；需 `--force` |
| `document-alert-create` | POST | `/documents/alerts` | — | — | `CreateDocumentAlertDTO` | 创建预警；需 `--file`/`--json` |
| `document-alert-handle` | PUT | `/documents/alerts/{id}/handle` | `id`（int） | — | `HandleAlertDTO` | 处理预警；需 `--file`/`--json` |

### 外部数据集成接口（9 个）

> 集成/内部/演示类接口，非人工业务操作首选；仅在用户明确要求时使用。

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `external-data-ata` | POST | `/external-data/{bizType}/{bizId}/ata` | `bizType`、`bizId`（int） | `ata`*、`source` | — | 更新实际到港时间(ATA) |
| `external-data-atd` | POST | `/external-data/{bizType}/{bizId}/atd` | `bizType`、`bizId`（int） | `atd`*、`source` | — | 更新实际开航时间(ATD) |
| `external-data-customs-cutoff-update` | POST | `/external-data/{shipmentId}/customs-cut-off-time` | `shipmentId`（int） | `newCustomsCutOffTime`*、`source`、`reason` | — | 更新运单截关时间 |
| `external-data-cutoff-update` | POST | `/external-data/{shipmentId}/cut-off-time` | `shipmentId`（int） | `newCutOffTime`*、`source`、`reason` | — | 更新运单截港时间 |
| `external-data-eta` | POST | `/external-data/{bizType}/{bizId}/eta` | `bizType`、`bizId`（int） | `eta`*、`source`、`reason` | — | 更新预计到港时间(ETA) |
| `external-data-etd` | POST | `/external-data/{bizType}/{bizId}/etd` | `bizType`、`bizId`（int） | `etd`*、`source`、`reason` | — | 更新预计开航时间(ETD) |
| `external-data-node-times-update` | POST | `/external-data/{bizType}/{bizId}/nodes/batch-update` | `bizType`、`bizId`（int） | — | JSON 数组（`NodeTimeUpdateDTO`） | 批量更新业务节点时间；需 `--file`/`--json` |
| `external-data-si-cutoff-update` | POST | `/external-data/{shipmentId}/si-cut-off-time` | `shipmentId`（int） | `newSiCutOffTime`*、`source`、`reason` | — | 更新运单SI截止时间 |
| `external-data-vessel-sync` | POST | `/external-data/vessel/sync` | — | — | `VesselDataSyncDTO` | 同步船舶动态数据；需 `--file`/`--json` |

### 派车单管理（3 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `trucking-create` | POST | `/trucking-orders/create` | — | — | `CreateTruckingOrderRequest` | 创建派车单；需 `--file`/`--json` |
| `trucking-generate-entrust` | POST | `/trucking-orders/{id}/generate-entrust` | `id`（int） | — | — | 测试生成派车委托单 |
| `trucking-status-update` | PUT | `/trucking-orders/status` | — | — | `UpdateTruckingOrderStatusRequest` | 修改派车单状态；需 `--file`/`--json` |

### 用户接口（6 个）

> 集成/内部/演示类接口，非人工业务操作首选；仅在用户明确要求时使用。

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `person-buy-phone` | PUT | `/person/{id}/buy-phone/{spec}` | `id`（int）、`spec` | — | — | person-buy-phone |
| `person-cash-work` | PUT | `/person/{id}/cash/{cash}/do-work` | `id`（int）、`cash`（number） | — | — | person-cash-work |
| `person-create` | POST | `/person` | — | — | `PersonInputDTO` | 用户创建接口；需 `--file`/`--json` |
| `person-customer-auditor-create` | POST | `/person/customer-auditor` | — | — | `PersonInputDTO` | person-customer-auditor-create；需 `--file`/`--json` |
| `person-delete` | DELETE | `/person/{id}` | `id`（int） | — | — | person-delete；需 `--force` |
| `person-update` | PUT | `/person/{id}` | `id`（int） | — | `PersonInputDTO` | person-update；需 `--file`/`--json` |

### 租户单证配置（6 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `document-config-active` | PUT | `/document-config/{id}/active` | `id`（int） | `isActive`* | — | 启用/停用单证类型 |
| `document-config-create` | POST | `/document-config` | — | — | `AddDocTypeDTO` | 新增单证类型；需 `--file`/`--json` |
| `document-config-delete` | DELETE | `/document-config/{id}` | `id`（int） | — | — | 删除单证类型；需 `--force` |
| `document-config-sort` | PUT | `/document-config/{id}/sort` | `id`（int） | — | `UpdateSortOrderDTO` | 调整排序；需 `--file`/`--json` |
| `document-config-sort-batch` | PUT | `/document-config/sort/batch` | — | — | `BatchSortDTO` | 批量调整排序（拖拽）；需 `--file`/`--json` |
| `document-config-update` | PUT | `/document-config/{id}` | `id`（int） | — | `UpdateDocTypeDTO` | 编辑单证类型；需 `--file`/`--json` |

### 订舱回执管理（3 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `receipt-cost-update` | PUT | `/booking-orders-receipt/{receiptId}/update-cost` | `receiptId`（int） | — | `ReceiptDTO` | 修改回执费用；需 `--file`/`--json` |
| `receipt-create` | POST | `/booking-orders-receipt/{bookingOrderId}/create` | `bookingOrderId`（int） | — | `ReceiptDTO` | 提交回执；需 `--file`/`--json` |
| `receipt-update` | PUT | `/booking-orders-receipt/{receiptId}` | `receiptId`（int） | — | `ReceiptDTO` | 修改回执；需 `--file`/`--json` |

### 订舱管理（21 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `order-abort-quotation` | POST | `/booking-orders/{id}/abort-quotation` | `id`（int） | — | — | 中止询价；需 `--force` |
| `order-attachment-delete` | DELETE | `/booking-orders/{bookingOrderId}/attachments/{attachmentId}` | `bookingOrderId`（int）、`attachmentId`（int） | — | — | 删除附件；需 `--force` |
| `order-cancel` | POST | `/booking-orders/{id}/cancel` | `id`（int） | — | `CancelBookingOrderRequest` | 取消订舱单；需 `--force`，需 `--file`/`--json` |
| `order-cargo-item-delete` | DELETE | `/booking-orders/{bookingOrderId}/cargo-items/{cargoItemId}` | `bookingOrderId`（int）、`cargoItemId`（int） | — | — | 删除货物明细；需 `--force` |
| `order-confirm` | POST | `/booking-orders/{id}/confirm/{receiptId}` | `id`（int）、`receiptId`（int） | — | JSON 数组（`CostDetail`） | 确认订舱单；需 `--file`/`--json` |
| `order-delete` | DELETE | `/booking-orders/{id}` | `id`（int） | — | — | 删除订舱单；需 `--force` |
| `order-forwarder-delete` | DELETE | `/booking-orders/{bookingOrderId}/forwarders/{forwarderId}` | `bookingOrderId`（int）、`forwarderId`（int） | — | — | 删除货代；需 `--force` |
| `order-forwarder-status-update` | PUT | `/booking-orders/{bookingOrderId}/forwarders/{forwarderId}/status/{status}` | `bookingOrderId`（int）、`forwarderId`（int）、`status` | — | — | 更新订舱单货代状态 |
| `order-generate-entrust` | POST | `/booking-orders/{id}/generate-entrust` | `id`（int） | — | — | 生成订舱委托 |
| `order-import-cargo-item` | POST | `/booking-orders/import-cargo-item/{bookingOrderId}/{fileId}` | `bookingOrderId`（int）、`fileId`（int） | — | — | 导入订舱单货物明细 |
| `order-import-order-container` | POST | `/booking-orders/import-order-container/{bookingOrderId}/{fileId}` | `bookingOrderId`（int）、`fileId`（int） | — | — | 导入订舱单装箱明细 |
| `order-import-test` | POST | `/booking-orders/import-test/{bookingOrderId}/{taskCode}` | `bookingOrderId`（int）、`taskCode` | — | 对象（file） | 导入订舱单货物明细；需 `--file`/`--json` |
| `order-merge` | POST | `/booking-orders/merge` | — | — | `MergeBookingOrdersDTO` | 合并订舱单；需 `--force`，需 `--file`/`--json` |
| `order-prompt` | POST | `/booking-orders/{id}/prompt` | `id`（int） | — | JSON 数组（非负整数） | 催促报价；需 `--file`/`--json` |
| `order-rebook` | POST | `/booking-orders/{id}/rebook` | `id`（int） | — | — | 重新订舱；需 `--force` |
| `order-recall` | POST | `/booking-orders/{id}/recall` | `id`（int） | — | — | 撤回订舱单；需 `--force` |
| `order-status-changed-notify` | POST | `/booking-orders/status-changed` | — | — | `BookingOrderStatusChangedInputDTO` | 订舱单状态变更通知；需 `--force`，需 `--file`/`--json` |
| `order-status-timeline-update` | PUT | `/booking-orders/{id}/status-timeline` | `id`（int） | `mailRecordId` | `StatusTimeline` | 更新订舱单状态时间线；需 `--file`/`--json` |
| `order-status-update` | PUT | `/booking-orders/{id}/status/{subStatus}` | `id`（int）、`subStatus` | `mailRecordId` | — | 更新订舱单状态 |
| `order-submit` | POST | `/booking-orders/{id}/submit` | `id`（int） | — | — | 提交订舱单 |
| `order-update` | PUT | `/booking-orders/{id}` | `id`（int） | — | `BookingOrderDTO` | 更新订舱单；需 `--file`/`--json` |

### 订舱需求管理（11 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `requirement-accept` | POST | `/booking-requirements/{id}/accept` | `id`（int） | — | `RequirementAcceptDTO` | 货代接单；需 `--file`/`--json` |
| `requirement-accept-close` | POST | `/booking-requirements/{id}/accept/close` | `id`（int） | — | `RequirementCloseDTO` | 关闭承接；需 `--force`，需 `--file`/`--json` |
| `requirement-cancel` | POST | `/booking-requirements/{id}/cancel` | `id`（int） | — | `RequirementCloseDTO` | 取消需求；需 `--force`，需 `--file`/`--json` |
| `requirement-close` | POST | `/booking-requirements/{id}/close` | `id`（int） | — | `RequirementCloseDTO` | 关闭需求；需 `--force`，需 `--file`/`--json` |
| `requirement-create` | POST | `/booking-requirements` | — | — | `BookingRequirementDTO` | 创建/补录订舱需求；需 `--file`/`--json` |
| `requirement-create-booking-order` | POST | `/booking-requirements/create-booking-order` | — | — | `CreateBookingOrderFromRequirementDTO` | 单/多需求发起一份订舱委托；需 `--file`/`--json` |
| `requirement-ignore` | POST | `/booking-requirements/{id}/ignore` | `id`（int） | — | — | 忽略需求（仅待处理状态允许）；需 `--force` |
| `requirement-quote-add` | POST | `/booking-requirements/{id}/quotes` | `id`（int） | — | `RequirementQuoteDTO` | 新增报价；需 `--file`/`--json` |
| `requirement-quote-delete` | DELETE | `/booking-requirements/{id}/quotes/{quoteId}` | `id`（int）、`quoteId`（int） | — | — | 删除报价（仅未接受）；需 `--force` |
| `requirement-quote-update` | PUT | `/booking-requirements/{id}/quotes/{quoteId}` | `id`（int）、`quoteId`（int） | — | `RequirementQuoteDTO` | 修改报价；需 `--file`/`--json` |
| `requirement-update` | PUT | `/booking-requirements/{id}` | `id`（int） | — | `BookingRequirementDTO` | 修改订舱需求；需 `--file`/`--json` |

### 询价与报价（3 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `inquiry-create` | POST | `/booking-inquiry/inquiry` | — | — | `BookingOrderInquiryDTO` | 订舱单发起询价（按货代协同方式分流）；需 `--file`/`--json` |
| `inquiry-quote` | POST | `/booking-inquiry/quote` | — | — | `RequirementQuoteDTO` | 货代对需求报价并同步来源订舱单报价回执；需 `--file`/`--json` |
| `inquiry-quote-accept` | POST | `/booking-inquiry/quote/accept` | — | — | `BookingInquiryAcceptDTO` | 货主接受报价（按来源公司、货代租户、订舱单号/订舱单ID及船东编码定位需求与报价）；需 `--file`/`--json` |

### 货代公司管理（3 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `forwarder-create` | POST | `/forwarder-companies/create` | — | — | `ForwarderCompanyDTO` | 新增货代公司；需 `--file`/`--json` |
| `forwarder-delete` | DELETE | `/forwarder-companies/delete/{id}` | `id`（int） | — | — | 删除货代公司；需 `--force` |
| `forwarder-update` | PUT | `/forwarder-companies/update/{id}` | `id`（int） | — | `ForwarderCompanyDTO` | 修改货代公司；需 `--file`/`--json` |

### 运单管理（17 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `shipment-associate` | POST | `/shipments/booking-orders/{bookingOrderId}/associate` | `bookingOrderId`（int） | `shipmentId`* | — | 订舱单关联运单 |
| `shipment-bind-bill` | POST | `/shipments/{id}/bind-bill` | `id`（int） | `billId`* | — | 绑定提单ID |
| `shipment-booking-result-update` | PUT | `/shipments/{id}/booking-result` | `id`（int） | — | `UpdateBookingResultDTO` | 更新运单订舱结果信息；需 `--file`/`--json` |
| `shipment-cancel` | POST | `/shipments/{id}/cancel` | `id`（int） | `reason` | — | 取消运单；需 `--force` |
| `shipment-container-confirm` | POST | `/shipments/{shipmentId}/containers/{containerId}/confirm` | `shipmentId`（int）、`containerId`（int） | — | — | 确认集装箱 |
| `shipment-container-confirm-by-no` | POST | `/shipments/{shipmentId}/containers/confirm-by-no` | `shipmentId`（int） | — | `ConfirmContainerByNoDTO` | 按柜号+箱型更新集装箱确认状态；需 `--file`/`--json` |
| `shipment-container-confirm-status` | POST | `/shipments/{shipmentId}/containers/{containerId}/confirm-status` | `shipmentId`（int）、`containerId`（int） | — | `ContainerConfirmActionDTO` | 集装箱状态统一操作（确认/驳回/撤回）；需 `--file`/`--json` |
| `shipment-container-delete` | DELETE | `/shipments/{shipmentId}/containers/{containerId}` | `shipmentId`（int）、`containerId`（int） | — | — | 删除集装箱；需 `--force` |
| `shipment-container-export` | POST | `/shipments/export-container-info` | — | — | `ContainerExportQueryDTO` | 导出装柜信息（异步 Excel）；需 `--file`/`--json` |
| `shipment-container-update` | PUT | `/shipments/{shipmentId}/containers` | `shipmentId`（int） | — | JSON 数组（`UpdateContainerCommand`） | 更新装柜信息（新增/更新，支持单柜与批量，按来源区分）；需 `--file`/`--json` |
| `shipment-create` | POST | `/shipments/create` | — | — | `CreateShipmentDTO` | 创建运单；需 `--file`/`--json` |
| `shipment-create-from-booking` | POST | `/shipments/booking-orders/{bookingOrderId}/create-shipment` | `bookingOrderId`（int） | — | `CreateShipmentFromBookingDTO` | 通过订舱单创建运单；需 `--file`/`--json` |
| `shipment-packing-details-import` | POST | `/shipments/packing-details/import` | — | `shipmentId`、`bookingOrderId` | 对象（file） | 导入实际装箱明细；需 `--file`/`--json` |
| `shipment-sea-waybill-create` | POST | `/shipments/sea-waybill/create` | — | — | XML `SeaWaybillManifestDTO` | OMS海运单推送创建订舱单+运单；需 `--file`/`--json` |
| `shipment-stage-update` | PUT | `/shipments/{id}/stage` | `id`（int） | — | `UpdateShipmentStageDTO` | 更新运单单证阶段；需 `--file`/`--json` |
| `shipment-status-update` | PUT | `/shipments/{id}/status` | `id`（int） | — | `UpdateShipmentStatusDTO` | 更新运单状态；需 `--file`/`--json` |
| `shipment-test-send-email` | POST | `/shipments/{id}/test-send-email` | `id`（int） | — | — | 测试发送邮件；需 `--force` |

### 运输异常协作（2 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `node-exception-mark` | POST | `/business-nodes/{bizType}/{bizId}/nodes/{nodeCode}/mark-exception` | `bizType`、`bizId`（int）、`nodeCode` | — | `MarkExceptionDTO` | 标记节点为异常并触发协作通知；需 `--file`/`--json` |
| `node-exception-resolve` | POST | `/business-nodes/{bizType}/{bizId}/nodes/{nodeCode}/resolve-exception` | `bizType`、`bizId`（int）、`nodeCode` | — | `ResolveExceptionDTO` | 解决异常节点；需 `--file`/`--json` |

### 邮件解析记录管理（6 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `mail-record-create` | POST | `/mail-analysis-records` | — | — | `MailAnalysisRecordDTO` | 新增邮件解析记录；需 `--file`/`--json` |
| `mail-record-create-or-update` | POST | `/mail-analysis-records/create-or-update` | — | — | `MailAnalysisRecordDTO` | 新增或修改邮件解析记录；需 `--file`/`--json` |
| `mail-record-delete` | DELETE | `/mail-analysis-records/{id}` | `id`（int） | — | — | 删除邮件解析记录；需 `--force` |
| `mail-record-ignore` | PUT | `/mail-analysis-records/{id}/ignore` | `id`（int） | — | — | 忽略邮件解析记录；需 `--force` |
| `mail-record-update` | PUT | `/mail-analysis-records/{id}` | `id`（int） | — | `MailAnalysisRecordDTO` | 修改邮件解析记录；需 `--file`/`--json` |
| `mail-record-update-by-mail` | PUT | `/mail-analysis-records/mail/{mailId}` | `mailId` | — | `MailAnalysisRecordDTO` | 按邮件ID修改邮件解析记录；需 `--file`/`--json` |

### 预警事件管理（5 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `warning-event-close` | PUT | `/warning-alerts/{id}/close` | `id`（int） | — | `HandleWarningAlertDTO` | 关闭预警事件；需 `--force`，需 `--file`/`--json` |
| `warning-event-create` | POST | `/warning-alerts` | — | — | `CreateWarningAlertDTO` | 创建预警事件；需 `--file`/`--json` |
| `warning-event-delete` | DELETE | `/warning-alerts/{id}` | `id`（int） | — | — | 删除预警事件；需 `--force` |
| `warning-event-read` | PUT | `/warning-alerts/{id}/read` | `id`（int） | — | — | 标记预警事件已读 |
| `warning-event-resolve` | PUT | `/warning-alerts/{id}/resolve` | `id`（int） | — | — | 解决预警事件 |

### 预警实例管理（3 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `warning-instance-acknowledge` | PUT | `/warnings/{instanceId}/acknowledge` | `instanceId`（int） | — | `AcknowledgeWarningDTO` | 确认预警；需 `--file`/`--json` |
| `warning-instance-resolve` | PUT | `/warnings/{instanceId}/resolve` | `instanceId`（int） | — | `ResolveWarningDTO` | 解决预警；需 `--file`/`--json` |
| `warning-instance-trigger` | POST | `/warnings/trigger` | — | — | `TriggerWarningDTO` | 触发预警；需 `--file`/`--json` |

### 预警监测管理（Admin）（4 个）

> 集成/内部/演示类接口，非人工业务操作首选；仅在用户明确要求时使用。

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `warning-scan-biz` | POST | `/admin/warning/scan/biz/{bizType}/{bizId}` | `bizType`、`bizId`（int） | — | — | 针对单个业务实体触发预警扫描 |
| `warning-scan-delay-marking` | POST | `/admin/warning/scan/delay-marking` | — | — | — | 手动触发延误标记扫描 |
| `warning-scan-time-based` | POST | `/admin/warning/scan/time-based` | — | — | — | 手动触发TIME_BASED预警扫描 |
| `warning-scan-unsealed-document` | POST | `/admin/warning/scan/unsealed-document` | — | `overdueHours` | — | 手动触发单证封版超期预警扫描；需 `--force` |

### 预警规则管理（8 个）

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `warning-rule-create` | POST | `/warning-rules` | — | — | `CreateWarningRuleTemplateDTO` | 创建预警规则模板；需 `--file`/`--json` |
| `warning-rule-delete` | DELETE | `/warning-rules/{templateId}` | `templateId`（int） | — | — | 删除模板；需 `--force` |
| `warning-rule-disable` | PUT | `/warning-rules/{templateId}/disable` | `templateId`（int） | — | — | 禁用模板 |
| `warning-rule-enable` | PUT | `/warning-rules/{templateId}/enable` | `templateId`（int） | — | — | 启用模板 |
| `warning-rule-item-add` | POST | `/warning-rules/{templateId}/rule-items` | `templateId`（int） | — | `AddWarningRuleItemDTO` | 添加规则项；需 `--file`/`--json` |
| `warning-rule-item-import` | POST | `/warning-rules/import-warning-rule-item` | — | — | 对象（file） | 导入预警规则项 Excel；需 `--file`/`--json` |
| `warning-rule-item-remove` | DELETE | `/warning-rules/{templateId}/rule-items/{ruleItemId}` | `templateId`（int）、`ruleItemId`（int） | — | — | 移除规则项；需 `--force` |
| `warning-rule-template-import` | POST | `/warning-rules/import-warning-rule-template` | — | — | 对象（file） | 导入预警规则模板 Excel；需 `--file`/`--json` |

### 预警集成接口（5 个）

> 集成/内部/演示类接口，非人工业务操作首选；仅在用户明确要求时使用。

| 命令 | 方法 | 路径 | 路径参数 | 查询参数 | 请求体 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `warning-integration-document-quality-check` | POST | `/warning-integration/events/document-quality-check` | — | `bizType`*、`bizId`*、`documentId`*、`checkResult`*、`errorMessage` | — | AI质检完成事件通知 |
| `warning-integration-document-sealed` | POST | `/warning-integration/events/document-sealed` | — | `bizType`*、`bizId`*、`documentId`* | — | 单证封版事件通知 |
| `warning-integration-init-rules` | POST | `/warning-integration/{bizType}/{bizId}/init-rules` | `bizType`、`bizId`（int） | — | — | 初始化业务实体预警规则 |
| `warning-integration-reference-time-changed` | POST | `/warning-integration/events/reference-time-changed` | — | `bizType`*、`bizId`*、`timeField`*、`oldValue`、`newValue`*、`changeReason` | — | 参考时间变更事件通知 |
| `warning-integration-shipment-eta-changed` | POST | `/warning-integration/events/shipment-eta-changed` | — | `shipmentId`*、`previousEta`*、`newEta`*、`changeReason` | — | Shipment ETA 变更事件通知 |

## 4. 请求体字段清单

以下为各写接口请求体 DTO 的顶层字段与类型（`string`/`integer`/`number`/`boolean`/`object`/`array`，对象与数组内部字段不做逐层校验）；`*` 为 yaml `required` 必填字段。CLI 的本地校验只覆盖顶层白名单、`required` 与顶层类型；数组型请求体的对象元素 DTO（如 `CostDetail`、`UpdateContainerCommand`、`NodeTimeUpdateDTO`）也列入清单，CLI 对每个数组元素按同样规则校验顶层字段、`required` 与类型，元素内部的对象/数组字段不做逐层校验。

### `AcknowledgeWarningDTO`

userId*(integer)、userName(string)

### `Action`

documentType*(string)、version*(string)、decision*(string)、rejectionReason(string)

### `AddDocTypeDTO`

stageCode*(string)、docTypeNameZh*(string)、docTypeNameEn*(string)、provider*(string)、confirmer*(string)、displayRule(string)、requiredRule(string)、displayConditions(object)、requiredConditions(object)、remark(string)

### `AddWarningRuleItemDTO`

warningNodeCode*(string)、warningNodeName*(string)、checkType*(string)、referenceTimeNode(string)、timeOffsetDays(integer)、timeOffsetHours(integer)、documentType(string)、applicableStage(string)、qualityCheckRules(string)、completenessThreshold(integer)、warningLevel*(string)、warningMessage(string)、notifyRoles(string)、notifyChannels(string)、isRequired(boolean)、itemSequence*(integer)

### `BatchFieldRematchDTO`

sourceType(string)、bizType*(string)、bizId(string)、bizStatus*(string)、requestId*(string)、businessRecordId(string)、contextText(string)、fieldRematches(array)

### `BatchSealDocumentDTO`

shipmentId*(integer)、stage(string)、documentIds*(array)

### `BatchSendDocumentDTO`

shipmentId*(integer)、stageCode(string)、documentIds*(array)、recipients*(array)、cc(array)、subject*(string)、body*(string)

### `BatchSortDTO`

stageCode*(string)、sortedIds*(array)

### `BatchUpdateSequenceDTO`

cargoType(string)、sequenceUpdates*(array)、operatorName(string)

### `BookingInquiryAcceptDTO`

sourceCompanyCode(string)、forwarderCompanyCode(string)、bookingOrderNo(string)、bookingOrderId(integer)、carrierCode(string)

### `BookingOrderDTO`

shipperId(integer)、shipperName(string)、shipperInfo(string)、consigneeId(integer)、consigneeName(string)、consigneeInfo(string)、notifyPartyId(integer)、notifyPartyName(string)、notifyPartyInfo(string)、forwarderId(integer)、forwarderName(string)、portOfLoading(string)、polName(string)、polServiceType(string)、etd(string)、portOfDischarge(string)、podName(string)、podServiceType(string)、eta(string)、polTimezone(string)、podTimezone(string)、vesselName(string)、voyageNumber(string)、scheduleCode(string)、serviceMode(string)、tradeTerms(string)、designatedCarrier(string)、contractType(string)、freightPaymentType(string)、contractNumber(string)、lclIdentification(string)、receipt(object)、delivery(object)、digitalBookingDetails(object)、isSplitBill(boolean)、loadingType(string)、quantity(integer)、isGuaranteed(boolean)、isDirect(boolean)、isInlandShipping(boolean)、isCustomsDeclaration(boolean)、proxyInsurance(boolean)、containers(array)、transits(array)、cargoType(string)、totalPackages(integer)、totalPackagesUnit(string)、totalGrossWeight(number)、totalWeightUnit(string)、length(number)、width(number)、height(number)、totalVolume(number)、totalVolumeUnit(string)、cargoDescription(string)、cargoReadyDate(string)、marks(string)、remarks(string)、emailToForwarder(string)、emailCc(string)、shipperAddress(object)、consigneeAddress(object)、notifyPartyAddress(object)、forwarders(array)、attachments(array)、cargoItems(array)、quoteDeadline(string)、submit(boolean)、mailAnalysisRecordId(integer)

### `BookingOrderInquiryDTO`

bookingOrderId(integer)、forwarderIds(array)、quoteDeadline(string)

### `BookingOrderStatusChangedInputDTO`

bookingOrderId(integer)、oldStatus(string)、newStatus(string)、oldSubStatus(string)、newSubStatus(string)

### `BookingRequirementDTO`

sourceType(string)、sourceIdentifier(string)、sourceCompanyCode(string)、sourceCompanyName(string)、sourceOrderNo(string)、requestingDeptId(string)、requestingDeptName(string)、requesterUserId(string)、requesterUserName(string)、shipperName(string)、shipperInfo(string)、shipperAddress(object)、consigneeName(string)、consigneeInfo(string)、consigneeAddress(object)、notifyPartyName(string)、notifyPartyInfo(string)、notifyPartyAddress(object)、transportMode(string)、serviceMode(string)、tradeTerms(string)、portOfLoading(string)、polName(string)、portOfDischarge(string)、podName(string)、etd(string)、eta(string)、cargoReadyDate(string)、cargoType(string)、cargoDescription(string)、totalPackages(integer)、totalGrossWeight(number)、totalVolume(number)、marks(string)、containers(array)、quoteDeadline(string)、remark(string)

### `CancelBookingOrderRequest`

reason(string)

### `ConfirmContainerByNoDTO`

containerNo*(string)、containerSize*(string)、confirmStatus(string)

### `ContainerConfirmActionDTO`

action*(string)、reason(string)

### `ContainerExportQueryDTO`

shipmentId(integer)、bookingOrderId(integer)

### `CopyNodeDefinitionsDTO`

sourceCargoType*(string)、targetCargoType*(string)、operatorName(string)

### `CostDetail`

containerType(string)、containerCategory(string)、feeItemCode(string)、feeItemName(string)、billingUnit(string)、billingQuantity(number)、unitPrice(number)、currency(string)、remark(string)、feeType(string)、isOptional(boolean)、confirm(boolean)

### `CreateBookingOrderFromRequirementDTO`

requirementIds(array)、acceptancePartyType(string)、acceptancePartyId(integer)、acceptancePartyName(string)

### `CreateDocumentAlertDTO`

shipmentId*(integer)、documentId(integer)、alertLevelCode*(string)、alertTypeCode*(string)

### `CreateNodeDefinitionDTO`

nodeCode*(string)、nodeName*(string)、nodeDescription(string)、nodeSequence(integer)、isMandatory(boolean)、isActive(boolean)、cargoType(string)、operatorName(string)

### `CreateShipmentDTO`

multiTenancyCode(string)、multiTenancyName(string)、carrierCode*(string)、carrierName*(string)、forwarderId(integer)、forwarderName*(string)、vesselName*(string)、voyageNumber*(string)、portOfLoading*(string)、polServiceType*(string)、portOfDischarge*(string)、podServiceType*(string)、etd*(string)、eta*(string)、cutOffTime(string)、siCutOffTime(string)、cargoType*(string)、totalPackages*(integer)、totalGrossWeight*(number)、totalVolume*(number)、length(number)、width(number)、height(number)、cargoDescription(string)、soNumber(string)、blNumber(string)

### `CreateShipmentFromBookingDTO`

receiptId*(integer)

### `CreateTruckingOrderRequest`

shipmentId(integer)、bookingOrderId(integer)、pickupTime(string)、cutoffTime(string)、pickupAddress(string)、pickupAddressId(integer)、pickupAddressName(string)、returnLocation(string)、returnLocationId(integer)、returnLocationName(string)、emptyPickupAddress(string)、emptyPickupAddressId(integer)、emptyPickupAddressName(string)、emptyPickupTime(string)、requiredArrivalTime(string)、contactName(string)、contactPhone(string)、needTrucking(boolean)、needPlateInfoReturn(boolean)、remark(string)、carrierForwarderCompanyIds*(array)、ccEmails(array)

### `CreateWarningAlertDTO`

bizType*(string)、bizId*(integer)、ruleInstanceId(integer)、templateId(integer)、templateCode(string)、ruleItemId(integer)、warningNodeCode(string)、checkType(string)、alertTitle(string)、alertContent(string)、alertLevel(string)、handleSuggestion(string)

### `CreateWarningRuleTemplateDTO`

templateName*(string)、templateCode*(string)、ruleDescription(string)、priority*(integer)、cargoType(string)、tradeTerms(string)、portOfLoading(string)、portOfDischarge(string)、carrierCode(string)

### `ForwarderCompanyDTO`

companyName(string)、contactPerson(string)、contactPhone(string)、email(string)、ccEmails(array)、companyType(string)、collaborationMode(string)、companyCode(string)

### `GenerateChecklistDTO`

shipmentId*(integer)、portOfDischarge(string)、cargoType(string)

### `HandleAlertDTO`

handleRemark(string)

### `HandleWarningAlertDTO`

handledBy*(string)、handleRemark(string)

### `ImCallbackRequest`

requestId(string)、clientId(string)、scenario(string)、trace(object)、imContext(object)、aiContext(object)、actionContext(object)、bizData(object)

### `MailAnalysisRecordDTO`

mailId(string)、originMailFingerprint(string)、mailSubject(string)、mailType(string)、senderName(string)、senderEmail(string)、receiveTime(string)、processingStatus(string)、attachmentInfo(array)、mailThread(array)、extractedData(array)、aiConfidenceLevel(string)、aiConfidenceScore(number)、dataCompleteness(number)、extractedFieldCount(integer)、highConfidenceCount(integer)、mediumConfidenceCount(integer)、lowConfidenceCount(integer)、businessId(integer)、replyMailId(string)

### `MarkExceptionDTO`

exceptionReason*(string)、notificationChannels(array)、operatorId(string)、operatorName(string)

### `MasterDataStructuringDTO`

sourceType(string)、bizType*(string)、bizId(string)、bizStatus*(string)、requestId*(string)、businessRecordId(string)、carrierTexts(array)、polTexts(array)、transitPortTexts(array)、podTexts(array)、containerTypeTexts(array)、contextText(string)

### `MergeBookingOrdersDTO`

sourceIds*(array)

### `NodeTimeUpdateDTO`

nodeCode*(string)、plannedTime(string)、actualTime(string)、deadlineTime(string)

### `NotifyForwarderDTO`

forwarderEmail(string)、remark(string)

### `OfflineRegistration`

carrierBookingNo(string)、soNumber(string)、attachmentId(integer)

### `OpenApiBookingOrderRejectDTO`

id*(integer)、remark(string)

### `OpenApiCreateShipmentDTO`

bookingOrderId*(integer)

### `OpenApiDocumentConfirmDTO`

documentId*(integer)

### `OpenApiDocumentReviewSubmitDTO`

decisions*(array)

### `PersonInputDTO`

name(string)、age(integer)

### `ReceiptDTO`

receiptType*(string)、forwarderId(integer)、forwarderName*(string)、bookingOrderForwarderId(integer)、portOfLoading*(string)、polName(string)、polServiceType*(string)、portOfDischarge*(string)、podName(string)、podServiceType*(string)、etd*(string)、isDirect(boolean)、transitDays(integer)、carrierCode(string)、carrierName(string)、costDetails(array)、expiryTime(string)、remarks(string)、mailId(integer)

### `RequirementAcceptDTO`

forwarderName(string)、confirmInfo(string)

### `RequirementCloseDTO`

reason(string)、remark(string)

### `RequirementQuoteDTO`

requirementId(integer)、portOfLoading(string)、polName(string)、portOfDischarge(string)、podName(string)、etd(string)、polServiceType(string)、podServiceType(string)、isDirect(boolean)、transitDays(integer)、carrierCode(string)、carrierName(string)、vesselName(string)、voyageNumber(string)、costDetails(array)、responseTime(string)、expiryTime(string)、cutOffTime(string)、siCutOffTime(string)、remarks(string)

### `ResolveExceptionDTO`

completed(boolean)、resolutionNote(string)、resolvedTime(string)、operatorId(string)、operatorName(string)

### `ResolveWarningDTO`

userId*(integer)、userName(string)、handleRemark(string)

### `Result`

billId*(integer)、shipmentIds*(array)、documentType*(string)、version*(string)、revision*(integer)、decision*(string)、operatorId*(string)、decidedAt*(string)、rejectionReason(string)

### `RetryRequest`

expectedMessageId(string)、inputs(object)

### `ReuploadDocumentDTO`

documentId*(integer)、fileId(integer)、ossUrl(string)、fileName*(string)、fileSize(integer)、remarks(string)

### `SeaWaybillManifestDTO`

header(object)、billOfLading(object)、shippingParties(array)

### `SealDocumentDTO`

sealed(boolean)、reason(string)

### `SendDocumentDTO`

recipients*(array)、cc(array)、subject*(string)、body*(string)

### `SendDocumentToForwarderDTO`

documentIds*(array)、templateCode*(string)

### `StatusTimeline`

status(string)、occurredTime(string)、remark(string)

### `TriggerReminderDTO`

reason*(string)

### `TriggerWarningDTO`

templateId*(integer)、ruleItemId*(integer)、bizType*(string)、bizId*(integer)、nodeDefId(integer)、warningLevel*(string)、warningMessage*(string)、checkType(string)

### `UpdateBookingResultDTO`

soNumber(string)、blNumber(string)、carrierCode(string)、carrierName(string)、vesselName(string)、voyageNumber(string)、portOfLoading(string)、polName(string)、portOfDischarge(string)、podName(string)、polServiceType(string)、podServiceType(string)、etd(string)、eta(string)、cutOffTime(string)、siCutOffTime(string)、customsCutOffTime(string)、docCutOffTime(string)、vgmCutOffTime(string)、billType(string)、contractNumber(string)、contractType(string)、freightPaymentType(string)

### `UpdateContainerCommand`

shipmentId(integer)、containerId(integer)、containerNo(string)、preContainerNo(string)、containerType(string)、containerSize(string)、sealNo(string)、sealPhotoUrl(string)、items(array)、dataSource(string)

### `UpdateDocTypeDTO`

docTypeNameZh*(string)、docTypeNameEn*(string)、provider*(string)、confirmer*(string)、displayRule*(string)、requiredRule*(string)、displayConditions(object)、requiredConditions(object)、remark(string)

### `UpdateDocumentConfirmationDTO`

isShipperConfirmed(boolean)、isForwarderConfirmed(boolean)

### `UpdateNodeDefinitionDTO`

nodeCode(string)、nodeName(string)、nodeDescription(string)、nodeSequence(integer)、isMandatory(boolean)、isActive(boolean)、cargoType(string)、operatorName(string)

### `UpdateNodeStatusDTO`

nodeInstanceId*(integer)、nodeStatus*(string)、actualTime(string)、remark(string)

### `UpdateNodeTimeDTO`

bizType(string)、bizId(integer)、nodeCode(string)、plannedTime(string)、actualTime(string)、deadlineTime(string)、remark(string)

### `UpdateShipmentStageDTO`

targetStage*(string)

### `UpdateShipmentStatusDTO`

targetStatus*(string)、reason*(string)、atd(string)、ata(string)

### `UpdateSortOrderDTO`

direction*(string)

### `UpdateTruckingOrderStatusRequest`

truckingOrderId*(integer)、status*(string)、actualTime(string)、driverName(string)、driverPlate(string)、driverPhone(string)

### `UploadDocumentDTO`

shipmentId*(integer)、documentTypeCode(string)、stage(string)、sourceType*(string)、docDomain(string)、isRequired(boolean)、fileId(integer)、ossUrl(string)、fileName*(string)、fileSize(integer)、remarks(string)、mailRecordId(integer)

### `UrgeForwarderDTO`

remark(string)

### `VesselDataSyncDTO`

vesselName*(string)、voyageNumber*(string)、imoNumber(string)、etd(string)、eta(string)、atd(string)、ata(string)、currentPort(string)、nextPort(string)、status(string)

