# 天眼海运操作指南

执行方式：[宿主 HTTP 调用说明](../http-usage.md)。由 Agent 按本文的方法、路径和 DTO 直接请求，无需天眼业务脚本。

本文件是 jusda-ichian-platform 天眼模块 的海运业务模块。先读取 [统一配置](../configuration.md)，再依据下列意图选择操作并读取 [HTTP 合同](http-api.md)。本模块保留原 sky-vigil-ocean-http 已验收的列表、详情、事件、时间口径及异常字典规则，使用宿主已有 HTTP 能力直接请求。

配置失效时停止调用；不读取其他 Skill 来寻找替代凭证。以下既有英文接口术语和规则保持原义。

Read [`http-api.md`](http-api.md) for all **21 logical operations (22 HTTP route variants)**, exact paths and JSON shapes **before** sending requests.

Operation index: `search`, `quick-filter-count`, `warning-types`, `recognize-carrier`, `carriers`, `detail` (V1 and V2), `containers`, `track-detail`, `vessel-track`, `warnings`, `booking`, `arrival-analysis`, `customs-tracking`, `route-actual`, `route-predicted`, `result`, `subscribe`, `resubscribe`, `cancel`, `share` and `update-booking-no`.

## Mandatory operation rules

1. **Identify the business number type**: master bill, booking number, container number, or existing subscription ID. A bill/booking/container number is **not** a subscription ID. Before any `/{id}` detail endpoint, query `POST /sea-subscription-record/page-search` and identify the exact matching subscribed record.
2. A missing result only means **no accessible existing subscription**. It does not prove a shipment does not exist. Never create a subscription silently during a read-only query.
3. **Read-only is the default.** For `subscribe`, `resubscribe`, `cancel`, `update-booking-no` and `share`, 核对目标 ID、承运人、订阅类型、修改或分享意图及该笔事务已有授权；仅缺少必要参数或授权时询问，完整授权不重复确认。 The HTTP tool's permissions are not a substitute for consent.
4. **Before subscribing**, verify the exact carrier code in `master-data-management` and check `enable`, `chainTransport`, and supported `eventSubscriptionTypes`. If `MASTER_BILL_NO` carrier supports `SHIPPING_BILL_CONTAINER_NO`, demand an additional `containerNo`. If validation fails or no master-data access, do not write. AI carrier recognition is only a candidate, not validation.
5. **Share creation uses GET, but still writes a share record**. Never prefetch or auto-retry `GET /share/sea-freight-route-detail/create/{id}`. 核对该笔已有授权，缺失才询问。
6. **Keep Java Long IDs precise.** Preserve every digit as a decimal string in Agent state and URL paths. When posting `idEq`, `subscriptIds` or deletion list of Long values, send **raw JSON numeric tokens** with exact digits; do not use an HTTP client that silently rounds unsafe JavaScript Numbers. If lossless serialization cannot be guaranteed, refuse that request and explain the limitation.
7. Check HTTP status **and** business `success`. `HTTP 200 + success:false` is a failure. A subscription response containing an ID means record creation, **not** tracking data readiness. Use `subscript/result` to check.
8. `vessel-track` contains vessel legs and IMO/MMSI, not a live AIS location. `route-actual` represents available actual GPS history, `route-predicted` represents predicted route. Report timestamps, missing data, and freshness honestly.
9. After write requests with unknown/timeout results, perform a **read** to verify state; do not blindly retry. `resubscribe` may replace a record and return a new ID. Deleting a subscription does not stop real shipping.
10. Respect backend tenant checks and the configured account scope. Do not guess credentials or echo the platform API Key. 认证规则见 [统一配置](../configuration.md)，共享 Key 按主平台指南人工获取并配置；本文件不复制凭证。

## Pick an operation from user intent

| User request | Workflow |
| --- | --- |
| 查提单/订舱号/箱号 | Search → match exact accessible subscription ID → get V1/V2 detail |
| 查某箱运输事件 | Search → `containers`; optionally `track-detail` |
| 查挂港/船舶航次 | Search → `vessel-track` and `track-detail` |
| 查实际船舶航迹 | Search → `route-actual`, verify latest `trackTime` |
| 查预测航线 | Search → `route-predicted`, distinguish prediction |
| 查 ETA/到港/延误 | Search → `arrival-analysis` + `warnings` |
| 查 Booking/关务关联 | Search → `booking` or read-only `customs-tracking` |
| 查某类异常/预计抵港的订阅 | `page-search` with filters; `quick-filter-count` for summary |
| 查询采集任务状态 | `subscript/result` |
| 新建订阅 | Search for duplicate → optional AI recognize → **validate carrier** → 核对已有授权，缺失才询问 → POST subscribe → check result |
| 重新订阅/删除/修改 Booking/分享 | Locate record → 核对已有事务授权，缺失才询问 → single API action → read to verify if appropriate |

## 列表查询与分页

查询海运列表、搜索/筛选、快捷统计、下一页或重置时，执行 [`http-api.md` 的“列表操作与输出合同”](http-api.md#列表操作与输出合同)。

- 基础搜索、快捷筛选和页码分别保存；下一页保留筛选、页大小与排序。变更筛选回到第 0 页，重置清空筛选。历史上下文不明确时先确认，不能把下一页默认为全量查询。
- 输出当前筛选、总条数、当前页/总页数和本页数量，再列号码及订阅类型、箱号、承运人、采集状态、最新事件及时间/时区、港口与航段、关键里程碑和异常摘要。明确分页或省略范围。
- 快捷统计保留相同基础搜索条件，仅移除 `quickFilterIn`；空列表、超时、采集中、采集失败和运输异常分别说明。
- 海运 `errorCodeIn` 使用运输异常字典编码，通过新增的只读 `warning-types` 查询当前租户 `SKY_SEA_ERROR` 字典。响应记录的 `errorCode` 可能是采集错误码，两者不可混用。没有对应字典证据时不猜编码。
- 列表“当前异常”依据后端筛选，预警历史和 warning-history 的 current 标记不能替代列表筛选口径。写操作仍按事务单独获得授权。

## 查询结果输出规则

集装箱详情、完整运输事件、里程碑和到港分析按 [`http-api.md` 的“查询结果展示口径”](http-api.md#查询结果展示口径) 输出。

- 用户查询集装箱详情或完整时间线时，逐条保留返回的运输与预警事件，包含 `FETA / Delivery Arrived`（交货地抵达）；同一时间的不同事件分别列出。概览可以摘要，但须标明为摘要。
- “交货地抵达”、页面“送达”里程碑、卸船、提柜和收货人签收分别描述。只有明确的签收凭据才能称为签收；没有卸船或提柜记录时，说明“暂无对应记录”，不推断货物已提走。
- 到港事件、靠泊事件和到港分析 ATA 分别标注数据来源与时区；值不一致时保留差异，不合并为唯一“实际到港时间”。查询到港情况或比较页面与事件时，补查 `arrival-analysis` 和 `containers`；需要区分 AIS 与业务 ATA 时补查 V2。
- 里程碑完成情况依据 `track-detail.milestones` 的完成箱量和事件记录。`0/1` 表示 0 个箱有该节点完成记录，不能因为进度线或绿色勾选而说已完成，也不能仅凭 0/1 认定异常。

## How to execute

Read the HTTP contract, then use the actual HTTP tool available in the current host. Never assume curl, shell, browser automation, or a specific connector exists. If no HTTP capability exists, explain that there is no way to execute live API calls from documentation alone.

Use the exact method and request body in the reference. Backend responses may be raw Java JSON or gateway envelopes like `{"success":true,"data":...}`. Be careful when selecting among multiple records. Do not repeat queries unnecessarily or automatically trigger any scheduler endpoints.

