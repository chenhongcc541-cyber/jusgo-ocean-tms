# 空运 HTTP 合同

执行方式：[宿主 HTTP 调用说明](../http-usage.md)。由 Agent 按本文的方法、路径和 DTO 直接请求，无需天眼业务脚本。

版本依据：2026-10-28 本机 Java 源码。业务基址 `VIGIL_BASE`（兼容 `SEA_BASE`），认证与分页遵循 [公共规则](../common-rules.md)。HTTP body 直接传 DTO，不包 `{data: ...}`。

| 操作 | 方法与相对路径 | 请求 | 返回 |
| --- | --- | --- | --- |
| 列表 | POST `/air-subscription-record/page-search?page=0&size=20` | SubscriptionRecordSearchQuery | Page&lt;AirSubscriptionRecordSearchResult&gt; |
| 详情 | GET `/air-subscription-record/{id}` | URL 完整 Long | AirSubscriptionRecordDetailSearchResult |
| 统计 | POST `/air-subscription-record/quick-filter-count` | 同查询 DTO，移除 quickFilterIn | Map&lt;String,Long&gt; |
| 采集结果 | POST `/air-subscription-record/subscript/result` | `{"subscriptIds":[9223372036854775806]}` | `[{"subscriptId":"9223372036854775806","result":"SUCCEED"}]`，result 可为 null |
| 新增（写） | POST `/air-subscription-record/subscript` | SubscriptionRecordSaveInputDTO | 新订阅 Long |
| 重订阅（写） | POST `/air-subscription-record/{id}/resubscribe` | 无 body | Long，可能换 ID |
| 删除（写） | POST `/air-subscription-record/delete` | Long 数组 | void/网关成功封装 |
| 分享（写） | GET `/share/air-freight-route-detail/create/{subscriptionRecordId}` | 无 body | ShareUrlResponse |

例示 ID/号码均为虚构，不可直接用于真实操作。采集结果来自短期缓存；null 回查列表，不宣判失败。Controller 固定 `businessType=AIR`，新增固定 `sourceType=FREIGHTOWER`；客户端不另传这些字段。

## 查询与新增

按号码查询 body：`{"masterBillNoEq":"00001234","carrierCodeIn":["123"]}`。列表和统计均为直接 JSON 对象；分页、排序放 URL。

主要筛选字段：`masterBillNoEq`、`masterBillNoLike`（实现为 contains）、`billNoEq`、`billNoLike`、`carrierCodeIn`、`polEq`、`podEq`、`idEq`、`ids`、`dataReceivingStatusIn`、`quickFilterIn`。共用 DTO 另有 booking/container/印度机场字段，不作为普通空运能力暴露。`errorCodeIn` 的非 SEA 实现走快递事件查询，未核实空运正确口径，暂不提供空运异常码筛选；延误使用 DELAY。

快捷筛选及统计键：`ETD`、`IN_TRANSIT`、`ETA`、`FAILED`、`DELAY`、`IN_COLLECTING`（QuickFilterEnum.getAirQueryTotal）。其中 ETA 当前按最新实际 DEP 事件筛选，不能解释成海运的未来 7 天 ETA；DELAY 根据航班延误预警及后续到达事件判断，不能用历史 warningEvents 替代当前列表条件。

新增最小形状：`{"masterBillNo":"00001234","carrierCode":"123"}`。实际绑定共用 `SubscriptionRecordSaveInputDTO`，不是同目录 `AirSubscriptionRecordSaveInputDTO`。共用字段另含 bookingNo、subscriptionNoType、containerNo、phone、clientSource；普通空运不填海运字段。carrierCode 有 `@NotEmpty`，clientSource 缺省 STANDARD。Service 飞驼策略校验启用航司、重复订阅与承运人支持；不把前端号码正则误称 Java DTO 的强校验。

采集状态：`SUCCEED`、`FAILED`、`IN_COLLECTING`；列表 `dataReceivingStatus`、errorCode、errorMsg。详情无独立采集状态字段时沿用已查询列表，不能凭有详情判成功。

## 中文页面筛选与展示合同

中文页面请求统一带 `Accept-Language: zh-CN`。按页面筛选提单号使用 masterBillNoLike（contains）；按完整运单定位单笔详情优先 masterBillNoEq + carrierCodeIn，两者是不同用户意图。页面默认还展示航司 carrierCodeIn、订阅状态 dataReceivingStatusIn；更多搜索可添加起运港 polEq 和目的港 podEq。下一页保留这些条件，重置同时清除基础条件与快捷项。

页面四个快捷按钮顺序和参数：航班延误→DELAY；即将离港→ETD；正在中转→IN_TRANSIT；即将抵港→ETA。接口六个统计键中的 FAILED/IN_COLLECTING 不能冒充额外两个页面快捷按钮；订阅状态筛选使用“订阅中→IN_COLLECTING、订阅失败→FAILED、订阅成功→SUCCEED”。页面即将抵港说明为“当前节点为离港”，并非未来 N 天到达承诺。

页面货物追踪表六列：节点、描述、时间、发生地、航班、货物；events 按事件时间倒序，不用 lines/details 或预警摘要代替。节点从下述字典映射，不能只信可能为空的 statueName。时间保留原值和 zone；本次 SIT 样本实际返回 UTC，按 UTC 展示即可与页面相符，不套用机场当地时区。

## 节点字典（只读补充）

`POST MILESTONE_BASE/tenants/me/groups/milestones`，请求头 `Accept-Language: zh-CN`，直接 body `{"groupCodeIn":["SKY_AIR","SKY_AIR_ERROR"]}`。响应封装 data 为分组数组，各组 milestones 含 code/name；按返回分组及 milestones 顺序构造 code→name 映射，不能把分组对象本身当事件。字典无法取得时节点显示 `--`，保留 eventCode 作为补充并说明名称未验证，不从英文描述编造节点。

该补充路径已在 SIT 页面 Network 观察到并以独立 HTTP 中文请求验证。前端依据 `services/center-services/milestone/{config,adapter.}.ts` 及 `air-freight/detail/utils/cargoTracking.ts`。字典只读，不授予分享或订阅写入权限。

## 航司主数据

POST `MASTER_BASE/airlines/page?page=0&size=1000`。前端请求 `{"enableEq":true,"chainTransportEq":true}`；按前缀定位可加 `iso3NumIn:["123"]`，应翻页或说明覆盖范围。Java AirLineCompanyRequest 已确认 keyword、iso2CodeIn、iso3NumIn、languageEq、chainTransportEq、iso2CodeLike、iso3NumLike、nameLike；它未声明 enableEq，前端虽传该字段，不能据此保证服务端过滤。核对实际返回 `enable=true`；若返回 chainTransport，要求 true；只靠请求条件但无返回证明时记录运链条件待部署验证，不宣称后端已验证。

详情补全航司名称只需按 carrierCode 对应 `iso3NumIn` 精确查找，中文请求加 `languageEq:"zh_CN"` 及 `Accept-Language: zh-CN`；必须核对返回 iso3Num，不能照抄前端只取第一条。显示已有订阅的历史航司名称时不额外加仅启用过滤，避免将当前停用误认为历史承运商不存在；新增前的有效承运商验证仍按上段执行。若响应有 website/logo，可作用户需要的补充，不必默认访问官网。

响应 Page.content 的代码使用 `iso3Num`，名称 name；Java 响应另含 iso2Code、logo、enable。不能用 iso2Code/name 作为新增 carrierCode。主数据 Controller 不在当前仓库，查询字段的部署兼容性需真实只读测试。

## 返回字段

列表：id、businessType、masterBillNo、carrierCode、carrierName、origin、dest、pieces、weight、lastUpdatedTime、lines、dataReceivingStatus、errorCode、errorMsg、milestoneName、eventDesc、eventTime、warningEvents。

详情：id（String）、masterBillNo、carrierCode、origin、dest、pieces、weight、lastUpdatedTime、lines、events、details、warningEvents、createdBy、createdTime。lines 为 name/milestone/flightNo/sequence；details 为 origin/dest/carrier/flightNo/flightDate/departDate/arrDate/pieces/weight/um/weightUM/status/statusDate。events 的精确拼写及输出见 [指南](guide.md)。

## 源码与排除项

Java 相对于 `sky-vigil-service/skyvigilservice/`：

- `skyvigilservice-api/src/main/java/com/jusdaglobal/skyvigilservice/interfaces/rest/AirSubscriptionRecordController.java`、`ShareController.java`、`dto/input/SubscriptionRecordSaveInputDTO.java`、SubscriptIdsDTO/SubscriptResultDTO。
- `skyvigilservice-application/src/main/java/com/jusdaglobal/skyvigilservice/application/` 下 `query/param/SubscriptionRecordSearchQuery.java`、`SubscriptionRecordQueryService.java`、`SubscriptionRecordFacadeService.java`、`SubscriptionTaskStatusQueryService.java`、`constant/QuickFilterEnum.java`、`strategy/freight/FreightowerAirFreightSubscriptionStrategy.java`、`FreightSubscriptionStrategyFactory.java`、`query/result/air/` 及 MilestoneResult/ZonedTimeResult。
- 前端 `apps/sky-vigil-fe/src/` 下 `services/container-tracking/air-freight/index.ts`、`detail/adapter..ts`、`detail/utils/{cargoTracking,routeInfo}.ts`、`hooks/useAirLines.ts`、`utils/regex.ts`。

不调用 `/update/fetch`。前端 export 未在 Controller 找到，不提供；旧前端分享 POST 与 Java GET 冲突，以本合同 GET 为源码依据，仍需远端验证。迁移后统一使用主平台 API Key；真实网关路径与认证由平台连接配置及映射合同确定。
