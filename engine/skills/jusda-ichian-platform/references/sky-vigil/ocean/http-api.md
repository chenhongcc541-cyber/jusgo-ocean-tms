# Sky Vigil Ocean — HTTP API Contract

执行方式：[宿主 HTTP 调用说明](../http-usage.md)。由 Agent 按本文的方法、路径和 DTO 直接请求，无需天眼业务脚本。

本文件属于 jusda-ichian-platform 天眼模块 的海运模块，操作流程见 [guide.md](guide.md)，认证和实际地址见 [统一配置](../configuration.md)。 It covers **21 logical operations / 22 HTTP route variants**. Endpoints were checked against the existing `sky-vigil-service` Java controllers, search/subscribe DTOs and the prior independent `sky-vigil-ocean` contract. 本模块使用宿主已有 HTTP 能力，不依赖配套业务脚本；允许使用 Python 等无损解析和序列化能力，Java Long 必须逐位保留。认证统一遵循配置合同。

## 1. Transport and authorization

统一使用主平台 `JUSDA_ICHIAN_API_KEY`，由用户人工按 [平台指南](../../get-api-key.md) 获取并填写。Agent 从 [平台连接配置](../../platform-connection.md) 读取服务基址与 Key 请求头。下文 SEA/SEA_BASE 表示逻辑 VIGIL_BASE，不表示沿用旧登录 token 或直连网关。所有 DTO、路径与 Long 数字精度规则仍适用，真实平台路径若有差异需先按平台合同映射。

发送前必须查重并核对身份；Java Long 用 Python 整数无损读写，不能经过 JavaScript Number。响应同时检查 HTTP 与业务 success；Key 配置成功不等于接口连通。

## 2. Capability matrix (21 operations)

| Logical action | HTTP | Relative URL and base | Safe by default? |
| --- | --- | --- | --- |
| `search` | POST | SEA `/sea-subscription-record/page-search?page=0&size=10` | read |
| `warning-types` | POST | MILESTONE `/tenants/me/groups/milestones` | read dictionary |
| `quick-filter-count` | POST | SEA `/sea-subscription-record/quick-filter-count` | read |
| `recognize-carrier` | POST | SEA `/ai-applications/completion` | AI candidate, consumes quota |
| `carriers` | POST | MASTER `/shipping-companies/page?page=0&size=1000` | read |
| `detail` V1 | GET | SEA `/sea-subscription-record/{id}` | read |
| `detail` V2 | GET | SEA `/sea-subscription-record/v2/{id}` | read |
| `containers` | GET | SEA `/sea-subscription-record/{id}/containers` | read |
| `track-detail` | GET | SEA `/sea-subscription-record/{id}/track-detail` | read |
| `vessel-track` | GET | SEA `/sea-subscription-record/{id}/vessel-track` | read |
| `warnings` | GET | SEA `/sea-subscription-record/{id}/warning-history` | read |
| `booking` | GET | SEA `/sea-subscription-record/{id}/booking` | read |
| `arrival-analysis` | GET | SEA `/sea-subscription-record/{id}/destination-arrival-analysis` | read |
| `customs-tracking` | GET | SEA `/sea-subscription-record/{id}/customs-tracking` | read-only existing association |
| `route-actual` | GET | SEA `/sea-freight-route/actual/{id}` | read collected GPS |
| `route-predicted` | GET | SEA `/sea-freight-route/predicted/{id}` | read prediction |
| `result` | POST | SEA `/sea-subscription-record/subscript/result` | read collection status |
| `subscribe` | POST | SEA `/sea-subscription-record/subscript` | **write: needs explicit user approval** |
| `resubscribe` | POST | SEA `/sea-subscription-record/{id}/resubscribe` | **write: replaces record** |
| `cancel` | POST | SEA `/sea-subscription-record/delete` | **write: deletes subscription** |
| `share` | GET | SEA `/share/sea-freight-route-detail/create/{id}` | **write-equivalent: creates link** |
| `update-booking-no` | POST | SEA `/sea-subscription-record/{id}/booking-no` | **write: updates booking** |

`{id}` always means an existing, exact sea **subscription record ID**, never a bill number, Booking No, container number, IMO or MMSI. A URL path must preserve its original decimal digits.

## 3. Search existing subscriptions

`POST {SEA_BASE}/sea-subscription-record/page-search?page=0&size=10`

Request body: Java `SubscriptionRecordSearchQuery`. Send `{}` for currently authorized subscriber's entire list. At most one *exact identifying selector* below; additional filters may be combined.

| JSON field | Example type/value | Meaning |
| --- | --- | --- |
| `billNoEq` | `"COSU6507090496"` | Exact bill OR booking number |
| `masterBillNoEq` | `"COSU6507090496"` | Exact master bill number |
| `bookingNoEq` | `"YOUR_BOOKING"` | Exact booking number |
| `containerNoIn` | `["CSNU7321580"]` | Container exact numbers |
| `idEq` | Java Long, e.g. `1234567890123456789` | Exact subscription ID |
| `billNoLike` | string | Bill or booking number fuzzy filter |
| `containerNoLike` | string | Container fuzzy filter |
| `carrierCodeIn` | string array, e.g. `["COSU"]` | Carrier filters |
| `dataReceivingStatusIn` | enum array | `IN_COLLECTING`, `SUCCEED`, `FAILED` |
| `errorCodeIn` | string array，如 `["WRCVE"]` | 海运运输异常编码过滤，取 SKY_SEA_ERROR 字典；不是响应中的采集失败码 |
| `polEq`, `podEq` | strings | Ports of loading/discharge |
| `quickFilterIn` | enum array | `EXCEPTION`, `ETA`, `AWAITING_LOADING`, `AWAITING_PICKUP`, `ETD`, `IN_TRANSIT`, `FAILED`, `IN_COLLECTING`, `DELAY` |

Pageable query parameters: `page` (zero-based), `size` (suggest 10 or 20; caller should bound), optionally `sort=audit.createdTime,desc` or `sort=audit.createdTime,asc`. Encode query parameters correctly.

Illustrative combined filter:

```http
POST {SEA_BASE}/sea-subscription-record/page-search?page=0&size=20&sort=audit.createdTime%2Cdesc
Content-Type: application/json
clientId: sky_vigil

{"billNoLike":"COSU","carrierCodeIn":["COSU"],"dataReceivingStatusIn":["SUCCEED"],"polEq":"CNYTN"}
```

Response: Spring Page `content[]`, `totalElements`, `totalPages`, `number`, `size`. Each record may contain `id`, `masterBillNo`, `bookingNo`, `subscriptionNoType`, `carrierCode`, `carrierName`, `dataReceivingStatus`, `pol`, `pod`, `lastUpdatedTime`, `errorCode`, `errorMsg`. Preserve exact IDs. **Never take the first match without checking identity.**

### Quick-filter counts

`POST {SEA_BASE}/sea-subscription-record/quick-filter-count` with the *same search-body fields* **except omit `quickFilterIn`**. Result is `Map<String,Long>` keyed by quick-filter codes, for example `{"EXCEPTION":2,"ETA":7}` (illustration, not live data). Do not infer omitted keys as authoritative without checking backend response meaning.

### 列表操作与输出合同

**查询选择与状态**

- 用户只说“列出订阅”时以 `{}` 查询第 0 页，默认每页 20 条；明确条件使用对应字段。精确提单/Booking 优先 `billNoEq`，片段使用 `billNoLike`；箱号精确使用 `containerNoIn`，片段使用 `containerNoLike`。`Like` 的前缀/包含规则由后端决定，不承诺任意位置匹配，也不擅自加 `%`。
- 中文船公司先通过 carriers 得到准确 code；港口使用已核实的代码。多选字段用数组。状态映射：订阅中→IN_COLLECTING，订阅失败→FAILED，订阅成功→SUCCEED；这是采集状态，不是货物运输阶段。
- 保存当前查询的基础 JSON、quickFilterIn、page、size、sort。业务编号与 Java Long ID 继续遵守精确性规则。
- “下一页/上一页”只改变 page，保留其他参数；以 totalPages/last/first 判断边界，越界时告知已到末页/首页。对话显示第1页对应请求page=0。
- 用户修改任一筛选、快捷选项或每页数量时回到page=0。增量要求（如“只看长荣”）叠加到明确的现有查询；“重置/清空条件”清空基础筛选与quickFilterIn，回到page=0，保留明确选择的页大小/排序。上下文不存在或有多个查询分支时，先确认续查对象，不执行猜测的全量查询。
- 页面四个快捷项为单选：运输异常EXCEPTION、即将抵港ETA、等待装船AWAITING_LOADING、等待提货AWAITING_PICKUP。切换快捷项保留基础条件；清除快捷项只删除quickFilterIn。合同中的其他枚举不能凭名称代替这四项，未验证的组合不承诺其并集/交集语义。
- 排序仅使用明确且后端支持的字段。合同示例为 `sort=audit.createdTime,desc` 或 asc；字段缺值时不声称验证了时序。翻页保持同一排序；数据在分页间更新时不承诺快照一致。

**统计**

调用 quick-filter-count 时克隆当前基础搜索 JSON，删除 quickFilterIn；不附分页或排序。返回计数表示同一基础条件范围，不是永远的全局总数，不把本页数量当作总量。键不存在时标为未返回；返回0才显示0。不同类别可能重叠，不相加推算总订阅数。

**输出结构**

先给查询条件和查询时间，再给“共N条，第P/T页，本页n条，每页size条”，随后列表：

| 显示号码/订阅类型 | 箱号 | 船公司 | 采集状态/失败原因 | 最新事件、时间及时区 | 起运港→中转→目的港 | 船名/航次 | 里程碑/ETA变更 | 异常摘要 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |

字段过多时可分成基本列表和运输摘要，仍保留相同业务号码以便关联。`displayNo` 与 `subscriptionNoType` 联合解释，不能把CONTAINER_NO当提单。保留containers数组的全部箱号；摘要截断时明确“共n箱，仅列k箱，另n-k箱未展开”。每个voyageSegments按sequence列明航段与船名航次，不只取第一条。大结果按页展示，不自动抓完全部页，不将前20条称为全部。

- `dataReceivingStatus=IN_COLLECTING`：采集中，不能当作运输中或数据已就绪；FAILED：采集失败，保留errorCode/errorMsg，NO_FIND_DATA表示当前未采集到数据，不证明货物不存在。SUCCEED只代表采集成功，不表示运输正常。
- 最新事件使用milestoneName/eventDesc/eventTime。日期按对象zone标注；跨时区列表可统一北京时间但明确标记。港口、关键里程碑使用返回字段；estTime/oldEst与actTime区别展示，缺值不补造。完整事件仍遵守详情输出规则。
- warningEvents可提供摘要；为空只能说列表未提供，不能断言从无异常。需要历史解释时再读warnings。海运列表EXCEPTION与errorCodeIn使用后端的最新异常筛选规则，不用历史warning数量或warning-history.current自行重算。
- HTTP失败或success=false时报告查询失败与错误，不能当作空结果；只读请求短暂超时可进行一次明确复核，保留首次失败事实，连续失败停止重复请求。业务写入超时仍按原规则先读回查，禁止盲目重试。
- 零结果说明在当前账号和筛选范围没有可见记录，不默默订阅。创建、重订阅、删除、分享不属于查询，继续遵守事务授权规则。

**续查示例**：基础条件 `{"carrierCodeIn":["EGLV"],"polEq":"CNYTN"}`，快捷项 `EXCEPTION`，第一页请求 `page=0&size=20`、JSON `{"carrierCodeIn":["EGLV"],"polEq":"CNYTN","quickFilterIn":["EXCEPTION"]}`。用户说“下一页”时JSON不变，只改page=1；统计请求为不含quickFilterIn的基础JSON。

### 运输异常字典（warning-types）

`POST {MILESTONE_BASE}/tenants/me/groups/milestones`，请求头复用平台 Key 认证头、clientId、Content-Type，并设置 `Accept-Language: zh-CN`。

```json
{"groupCodeIn":["SKY_SEA_ERROR"]}
```

检查HTTP状态与success，从data数组中精确取groupCode=SKY_SEA_ERROR的milestones[].name/code。不要凭groupName判断业务类型，也不要根据英文名称自行翻译编码；本部署部分英文名称和中文不一致。按当前租户字典核实用户输入，再将code数组传给 `page-search.errorCodeIn`。字典不可访问或找不到名称时告知无法确认，不能改用猜测编码查询。

2026-10-27 SIT 中文字典已验证的映射如下，后续以当前返回为准。页面最初可见十类，字典另有五种变更类型；不把首屏可见数量当作完整枚举。

| 中文名称 | errorCodeIn编码 |
| --- | --- |
| 起运港进港延误 | WGITM |
| 起运港离港延误 | WDLPT |
| 起运港甩柜 | WDUMP |
| 中转滞留 | WTSBA |
| 目的港码头拥堵 | WPCGI |
| 目的地抵达延误 | WBDAR |
| 目的港滞留 | WGTOT |
| 交货地抵达延误 | WETA |
| 滞港超期 | WSTCS |
| 用箱超期 | WRCVE |
| 开港变更 | WCYOP |
| 截港变更 | WCYCL |
| 靠泊变更 | WETB |
| 离泊变更 | WETD |
| 港口变更 | WPORT |

例：查询用箱超期发送 `{"errorCodeIn":["WRCVE"]}`；目的地抵达延误使用WBDAR，交货地抵达延误使用WETA，二者不能混用。响应记录中的errorCode（例如NO_FIND_DATA）是采集错误信息，不应用它推导运输异常类别。

本地Java查询实现中，海运errorCodeIn查运输warning.eventCode，并排除其后出现更新实际事件或更新预警的记录。这解释了有历史WBDAR却未命中列表异常的情况。warning-history.current不是列表匹配的替代字段；后端返回优先，不在Agent里重写筛选算法。

## 4. AI carrier recognition and carrier master data

### Recognize candidate (not validated)

`POST {SEA_BASE}/ai-applications/completion`

```json
{
  "appId": "<CURRENT_ENV_CARRIER_APP_ID>",
  "workspaceId": "<CURRENT_ENV_WORKSPACE_ID_IF_CONFIGURED>",
  "prompt": "船东提单号：COSU6507090496"
}
```

For a booking: `订舱单号：<NUMBER>`. For a container: `集装箱号：<NUMBER>`. An optional user query can be the prompt when appropriate, up to 2000 characters. appId 必须使用当前环境已核实的 CARRIER_APP_ID；workspaceId 仅在当前环境配置 CARRIER_WORKSPACE_ID 时发送，否则删除该字段。前端从 jusdaNativeAiConfig.AIAssistantId.CARRIER 和 AIAssistantWorkspaceId 读取，并无静态默认值。缺 appId 时不调用识别，用户仍可指定承运商；不借用历史应用 ID。这两个参数不是认证凭证。

Response has `requestId`, `outputJson` and/or `outputText`. Extract an exact candidate code only (usually `carrierCode`, `code` or `scac`), then **validate against master data**. Never treat model-generated carrier code as proven.

### List/verify supported carrier

`POST {MASTER_BASE}/shipping-companies/page?page=0&size=1000`

```json
{
  "enableEq": true,
  "chainTransportEq": true,
  "eventSubscriptionTypesIn": ["SHIPPING_BILL_NO", "SHIPPING_BILL_CONTAINER_NO"],
  "codeIn": ["COSU"]
}
```

`codeIn` optional for discovery; use exact uppercase candidate when verifying.

Type to `eventSubscriptionTypesIn` mapping:
- `MASTER_BILL_NO`: `["SHIPPING_BILL_NO","SHIPPING_BILL_CONTAINER_NO"]`.
- `BOOKING_NO`: `["SHIPPING_BOOKING_NO"]`.
- `CONTAINER_NO`: `["SHIPPING_CONTAINER_NO"]`.

Inspect returned `content[]`. Code must match exactly, carrier must not be disabled or chain-transport-ineligible, and supported types must intersect requested type. Missing `content[]` or missing type evidence = **not verified**. For MASTER_BILL_NO, if the matching carrier advertises `SHIPPING_BILL_CONTAINER_NO`, demand an additional nonempty container number before creation. Master-data authorization must not be bypassed.

## 5. Sea detail read endpoints (existing subscription only)

| API | Core response fields | Meaning |
| --- | --- | --- |
| `GET /sea-subscription-record/{id}` | V1 `masterBillNo`, `bookingNo`, `carrierCode`, `vessel`, `voyage`, `pol`, `pod`, `eta`, `ata`, `etd`, `atd`, `containers[].events[]` | General shipment detail |
| `GET /sea-subscription-record/v2/{id}` | `shipmentStatusSummary`, `vessels[]`, `places[]`, `routes[]`, `milestones[]`, `containers[].status[]` | Structured V2 view (not a superset of V1) |
| `GET /sea-subscription-record/{id}/containers` | `containers[]` with `containerNo`, `containerType`, `sealNo`, `weight`, `currentStatus`, `events[]` | Full container details and event timelines |
| `GET /sea-subscription-record/{id}/track-detail` | `ports[]`, `voyageSegments[]`, `milestones[]`, `origin`, `destination` | Ports, transshipment, milestones |
| `GET /sea-subscription-record/{id}/vessel-track` | `ports[]`, `voyageSegments[]` with vessel, voyage, `imo`, `mmsi` | Vessel legs, not live position |
| `GET /sea-subscription-record/{id}/warning-history` | `warnings[]` with `eventCode`, `eventName`, `eventTime`, `containerNos[]` | Warning history |
| `GET /sea-subscription-record/{id}/booking` | `bookingNo`, `bookingStatus`, `containers[]` with quantity, size | Read-only booking details |
| `GET /sea-subscription-record/{id}/destination-arrival-analysis` | `arrivalStatus`, `mainTime`, `firstEta`, `etaChangeCount`, `etaChangeHistory[]` | ETA/ATA, arrival status, ETA changes |
| `GET /sea-subscription-record/{id}/customs-tracking` | `seaSubscriptionRecordId`, `groups[]` | Existing related customs tracking; never creates a new customs subscription |
| `GET /sea-freight-route/actual/{id}` | vessel-keyed `Map<String,List<SeaFreightRouteGpsResponse>>` with `trackTime`, `lat`, `lon`, `mmsi`, `imo`, `vesselName` | Actual collected GPS history; may be empty |
| `GET /sea-freight-route/predicted/{id}` | `vesselName`, `pod`, `distance`, `predictionGpsInfoList[]` with `lat`, `lon` | **Predicted** vessel route, not actual movement |

Important time conventions:
- Java `ZonedTimeResult` generally uses `{"time":<UNIX_MILLISECONDS>,"zone":"UTC+8"}`. Respect the field zone.
- V1 container events `containers[].events[].time` can be a ZonedTimeResult; V2 `containers[].status[].eventTime` is a string. Do not mix.
- GPS `trackTime` unit must be verified from the source contract/actual response before formatting. Latest point can be **stale**; don't claim current AIS position without a trustworthy current timestamp.
- Null/empty route, ETA or warnings are possible even after HTTP 200; don't manufacture fields. Keep carrier/port names grounded in response.

### 查询结果展示口径

**集装箱详情与完整事件时间线**：每个箱先列箱号、箱型、封条、最新状态及位置，再列返回的全部事件，字段包含事件名称/代码、时间与时区、地点、实际/预计、预警说明。后端未返回的字段标明未提供。可以按时间升序或降序排列；同一时间戳的不同代码保留为独立事件，预警作为明确标识的事件或独立表展示。若摘要省略事件，明确标为摘要，不称为完整时间线。

| 数据或事件 | 输出含义与边界 |
| --- | --- |
| `FETA / Delivery Arrived` | 保留为“交货地抵达”。即使页面 `DELIVERY` 节点显示“送达”，也不等于收货人签收；须结合明确签收证据判断 |
| `BDAR / Vessel Arrived` | “抵港事件时间”，来源 containers.events 或 V2 containers.status |
| `POCA / Vessel Berthed` | “靠泊时间”，来源对应靠泊事件 |
| arrival-analysis 的 `mainTimeType=ATA` | “到港分析采用的 ATA”，按该接口给出的标签、时间、时区展示；可能与靠泊一致，不能覆盖抵港事件时间 |
| V2 `vessels[].podAta`、`podAtaAis`、`podAtbAis` | 分别保留业务 ATA、AIS 抵港、AIS 靠泊的字段含义。缺值保持缺值，不能互相填补成同一时间 |
| `milestones[].completedContainerCount / totalContainerCount` | 输出每个节点的记录完成箱量。0/1 显示“暂无完成记录”；部分完成显示原比例；全部完成依据该节点箱量和记录，不依赖页面图标颜色 |

**时区**：默认按事件所带港口时区展示，并在表中或分组标题明确写出时区。若统一转换为北京时间，表头明确标注，按真实 epoch 转换，不对已转换的时间再偏移。V1 的 epoch 毫秒与 zone 配合使用；V2 的无偏移时间字符串须结合其 portTimeZone，不当作 UTC。原始字符串没有可确定时区时，如实标明未知，不猜测。

**差异解释**：若抵港事件、靠泊和分析 ATA 不同，分别列值与来源。延误时长优先注明为到港分析接口给出的口径；不能用另一个事件时间重算后混称同一指标。缺少卸船、提柜或还空记录只说明没有对应数据，不自动判定流程异常。

## 6. Collecting state

`POST {SEA_BASE}/sea-subscription-record/subscript/result`

Body is an object containing **raw Long tokens**, not strings when Java binds to `List<Long>`:

```json
{"subscriptIds":[1234567890123456789]}
```

Result: `List<SubscriptResultDTO>`, with `subscriptId` (often string) and `result` (`IN_COLLECTING`, `SUCCEED`, `FAILED` or null). The result may be a temporary Redis-backed state; null is **not** success. If collecting, avoid tight loops; do not interpret HTTP success as tracking data ready.

## 7. Write / write-equivalent operations — explicit user approval required

所有写操作按公共规则核对该笔事务已有授权；授权和参数完整时无需重复询问。下文 approval/confirm 不要求另起一次确认。

### Create subscription

`POST {SEA_BASE}/sea-subscription-record/subscript`

After finding no duplicate and verifying the exact carrier in master data:

```json
{
  "subscriptionNoType": "MASTER_BILL_NO",
  "masterBillNo": "COSU6507090496",
  "carrierCode": "COSU"
}
```

For a matching carrier that advertises `SHIPPING_BILL_CONTAINER_NO`, include `"containerNo":"<CONTAINER_NO>"` **in addition** to master bill. For `BOOKING_NO` use `{"subscriptionNoType":"BOOKING_NO","bookingNo":"...","carrierCode":"..."}`; for `CONTAINER_NO` use `{"subscriptionNoType":"CONTAINER_NO","containerNo":"...","carrierCode":"..."}`. Do not add an extra master-bill container to these other modes. The Java `SubscriptionRecordSaveInputDTO` also permits `phone` and `clientSource`, but those are not part of this Skill's routine flow.

Java returns a newly created subscription `Long` (possibly gateway-wrapped). Never claim tracking data exists merely because record creation returned an ID. Check the task result and confirm successful collection before detail queries. **No user approval = no POST.**

### Re-subscribe (rebuilds record)

`POST {SEA_BASE}/sea-subscription-record/{id}/resubscribe` — no JSON body. Can delete an old subscription and create a new one; returned new ID may differ. Confirm impact and exact ID before calling. Never blindly retry.

### Cancel / delete subscription

`POST {SEA_BASE}/sea-subscription-record/delete`

**Body is a bare JSON array** of exact Java Long IDs:

```json
[1234567890123456789]
```

It is **not** `{"ids":[...]}`. Removes application subscription records, not the physical shipment. Requires explicit authorization.

### Create a sharing URL (GET has a side effect)

`GET {SEA_BASE}/share/sea-freight-route-detail/create/{id}`

Returns `ShareUrlResponse` including `url` and `shareCode` (possibly envelope-wrapped). This **creates** a share resource. 核对已有授权是否包含本次分享意图和目标；仅缺失时询问。Never prefetch or auto-retry.

### Update booking number

`POST {SEA_BASE}/sea-subscription-record/{id}/booking-no`

```json
{"bookingNo":"BOOKING123"}
```

Java `SeaSubscriptionRecordBookingNoUpdateInputDTO` requires nonblank `bookingNo`. Controller returns `void`; gateway may add its own envelope. 核对现有订阅、新 Booking 号及已有事务授权；仅缺参数或授权时询问。 After success, optionally use the read-only `booking` endpoint to verify.

## 8. Response/error handling

- **HTTP non-2xx** or **business `success:false`**, even HTTP 200, means failure. Inspect business `errorCode`, `code`, `message` without leaking secrets.
- `SUBSCRIPTION_RECORD_IS_EXIST`: already subscribed; query instead of creating again.
- `SUBSCRIPTION_RECORD_IS_NOT_EXIST`: check exact ID, authorization and tenant. Do not retry at random.
- `SUBSCRIPTION_RECORD_IS_IN_COLLECTION`: collection pending; don't present results as complete.
- 401/403, invalid `clientId`, invalid platform API Key: notify user that authorized credentials/configuration must be fixed. Never bypass or substitute another user's account.
- If a read returns an empty list, report no data visible. If a write times out, its final state is **unknown**: read to reconcile before any possible later user-approved retry.
- Do not call `GET /sea-subscription-record/update/fetch`: it is a scheduler endpoint, unrelated to normal user requests.
- Related customs **creation/removal** endpoints are intentionally **not** part of this Skill; only read existing linked customs tracking through the documented GET API.

## 9. 模块文件与分发

安装整个 `jusda-ichian-platform` 目录，包括主入口、统一配置及本目录的 guide.md/http-api.md。单独分发本文件无法提供完整工作流。所有请求方法、路径和JSON示例均为调用合同，不是实时查询结果。所有天眼请求由 Agent 使用宿主 HTTP 能力直接执行，见 [调用说明](../http-usage.md)。
