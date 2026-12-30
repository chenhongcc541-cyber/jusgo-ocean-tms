# 快递 HTTP 合同

执行方式：[宿主 HTTP 调用说明](../http-usage.md)。由 Agent 按本文的方法、路径和 DTO 直接请求，无需天眼业务脚本。

基址 `VIGIL_BASE`（兼容 SEA_BASE），认证、Long、响应检查见 [公共规则](../common-rules.md)。依据 2026-10-28 本机源码。

| 操作 | 方法与相对路径 | 请求 | 返回 |
| --- | --- | --- | --- |
| 列表 | POST `/express-subscription-record/page-search?page=0&size=20&sort=audit.createdTime,desc` | SubscriptionRecordSearchQuery | Page&lt;ExpressSubscriptionRecordSearchResult&gt; |
| 详情 | GET `/express-subscription-record/{id}` | 完整 Long URL | ExpressSubscriptionRecordDetailSearchResult |
| 统计 | POST `/express-subscription-record/quick-filter-count` | 查询条件移除 quickFilterIn | Map&lt;String,Long&gt; |
| 采集结果 | POST `/express-subscription-record/subscript/result` | `{"subscriptIds":[9223372036854775806]}` | `[{subscriptId,result}]`，result 可为 null |
| 新增（写） | POST `/express-subscription-record/subscript` | SubscriptionRecordSaveInputDTO | Long |
| 重订阅（写） | POST `/express-subscription-record/{id}/resubscribe` | 无 body | Long，可能换 ID |
| 删除（写） | POST `/express-subscription-record/delete` | Long 数组 | void/成功封装 |
| 分享（写） | GET `/share/express-freight-route-detail/create/{subscriptionRecordId}` | 无 body | ShareUrlResponse |

所有号码及 ID 示例为虚构。列表 body 例：`{"masterBillNoEq":"EXAMPLE00001","carrierCodeIn":["EXAMPLE"]}`。Controller 强制 EXPRESS，无需客户端 businessType。

当前页面 useExpress 对列表及按 ID 刷新均显式使用 `sort: ['audit.createdTime,desc']`。按页面验收时必须在 URL 保留该排序；不带 sort 的接口默认分页实测与页面不同，即使总条数相同也不能算列表逐页一致。用户指定其他排序时可按其要求执行，但要明确不是当前页面默认顺序。

## 筛选与状态

主要字段：masterBillNoEq、masterBillNoLike（contains）、billNoEq/billNoLike、carrierCodeIn、from、to、dataReceivingStatusIn、quickFilterIn、ids、idEq。旧 polEq/podEq 在 EXPRESS 分支映射到 from/to 的精确匹配；不要同时传相互冲突的新旧字段。来源为 ExternalExpressShipment.from/to，通过运单和承运商关联查询。共用 DTO 的海运/印度机场字段不纳入快递常用能力。

快捷筛选/统计键：`ETA`、`EXCEPTION`、`FAILED`、`IN_COLLECTING`。ETA 当前判断 eta 不晚于未来 3 天，可能包含已逾期记录，且排除后端签收/派件代码集合；不能简化成“未来三天所有包裹必到”。EXCEPTION 按最新轨迹事件的 isWarning。`errorCodeIn` 实际查询快递轨迹事件代码，不是采集 errorMsg 的错误编码；没有已核实字典不从中文猜码。

页面可见快捷按钮只有“运输异常→EXCEPTION、即将送达→ETA”；订阅状态另用 dataReceivingStatusIn（IN_COLLECTING/FAILED/SUCCEED）。默认筛选为 masterBillNoLike、carrierCodeIn、errorCodeIn、dataReceivingStatusIn。列表 shipping 地址取 pol/pod，详情从 expressShipment.from/to 取值，不因字段名称相似混用。

异常下拉字典只读查询：`POST MILESTONE_BASE/tenants/me/groups/milestones`，直接 body `{"groupCodeIn":["SKY_EXPRESS_ERROR"]}`，请求头 `Accept-Language: zh-CN`。响应 data 为分组数组，逐组读取 milestones.code/name；将返回 code 用于 errorCodeIn，而非凭中文生成编码。本次 SIT 已实测可用。字典项是否命中订阅以列表响应为准，不能把“有字典项”当“存在该类异常”。

状态 `SUCCEED`、`FAILED`、`IN_COLLECTING`；采集结果缓存 null 时回查列表/详情。列表有 errorMsg，详情另有 errorCode/errorMsg。失败、无数据和空事件分别处理。

## 新增与承运商

新增 body：`{"masterBillNo":"EXAMPLE00001","carrierCode":"EXAMPLE"}`，phone 可选，不凭空补值。实际绑定共用 SubscriptionRecordSaveInputDTO；carrierCode `@NotEmpty`，clientSource 默认 STANDARD；共用 DTO 另有 bookingNo、subscriptionNoType、containerNo，快递不填这些海运字段。Service 先查启用快递公司，再按号码、承运商、EXPRESS 查重。未证明所有承运商都需要电话或统一电话长度，不能强制套用中国手机号规则。

承运商主数据：POST `EXPRESS_MASTER_BASE/express-companies/page?page=0&size=100`，前端 body `{"keyword":"<可选关键词>","chainTransportEq":true,"enableEq":true}`。逐页寻找返回 code/name，核对 enable=true；返回 eventSubscriptionTypes 时保留支持范围。前端 response adapter 的 raw 可含 code/name/shortName/eventSubscriptionTypes，但不能仅凭 UI label 或名称替代 code。Java ExpressCompanyResponse 确认 code/name/remark/dataFetchFromWebSite/logo/id/enable；chainTransport 等字段的部署返回需验证。

外部网关前缀来自前端 `/juslink-common-biz-middle-master-data-management`；Java Feign 内部却使用 `master-data-management`。本次已在 SIT 实测 `https://sit.jusda.cloud/api/juslink-common-biz-middle-master-data-management/express-companies/page` 返回有效公司代码及中文名称，项目/全局本机配置已补 EXPRESS_MASTER_BASE。其他环境仍需独立确认，不能宣称 UAT 地址已验或默认复用 MASTER_BASE；见 [配置合同](../configuration.md)。中文名称查询带 `Accept-Language: zh-CN`，按 codeIn 查询后核对返回 code，不以首条代替精确匹配。

候选识别已在 Java 确认：POST `VIGIL_BASE/third-party-data/query-express`，body `{"number":"EXAMPLE00001"}`。ExternalDataService 强制 autoType=EXPRESS，返回 `[{lengthPre,comCode,name}]`；可能多个候选，必须保留并验证主数据，不能照抄前端只取首条的适配器逻辑。识别不创建订阅，但有三方依赖，远端未验证前注明限制。

## 响应字段

列表：id、businessType、masterBillNo、carrierCode、carrierName、pol、pod、phone、milestoneName、eventTime、eventDesc、dataReceivingStatus、expressMilestones、customsStageInfo、lastUpdatedTime、errorMsg、isWarning。phone 非必要不输出。

详情：id（String）、masterBillNo、carrierCode、carrierName、dataReceivingStatus、errorCode、errorMsg、phone、lastUpdatedTime、eta、expressMilestones、expressShipment、customsStageInfo、createdBy、createdTime。

expressShipment：trackingNo、expressCompanyCode、from、to、eta、deliveryExpendTime、trailUrl、code、noFindData、noFindDataDescription、events。events：eventDate、eventDesc、eventCode、areaCenter、locationName、location、eventTime（ZonedTimeResult）、isWarning。expressMilestones：name、milestone、isWarning、sequence、warningEvent。完整输出规则见 [指南](guide.md)。

SIT 页面实测补充：

- 事件详情使用 locationName 作为完整描述，eventDesc 是分类文本；事件按 eventTime.time 降序展示，原 API 数组可能正序，不能依赖源数组第一项。
- eventTime.time 为 Epoch 毫秒，zone 实测为 IANA 名称 Etc/UTC；按该时区展示，不把它当缺失时区，不根据发生地换成机场/城市时区。
- customsStageInfo 实际返回 name、eventTime、eventDesc、eventCode、location；旧前端类型出现 statusDesc 不代表当前响应使用该字段。
- 列表卡片最新事件描述使用列表 eventDesc；不能将这一规则照搬到详情每条事件，因为两个 eventDesc 的语义不同。
- 当前页面派送节点可以没有实际时间但因后续签收而点亮；Skill 保留该缺失，不能推断具体派送时间。签收节点分类不能替代 locationName 原文的签收对象/交接对象。

## 源码依据与范围

Java 相对 `sky-vigil-service/skyvigilservice/`：API `interfaces/rest/ExpressSubscriptionRecordController.java`、`ShareController.java`、`ExternalDataController.java` 与 `dto/input/SubscriptionRecordSaveInputDTO.java`；application `SubscriptionRecordQueryService.java`、`ExternalDataService.java`、`ExternalDataIntegrationService.java`、`strategy/freight/ExpressFreightSubscriptionStrategy.java`、`query/param/SubscriptionRecordSearchQuery.java`、`constant/QuickFilterEnum.java`、`query/result/express/`、`externalservice/mdm/{request/ExpressCompanyRequest,response/ExpressCompanyResponse}.java`；基础设施 `infrastructure/externalservice/mdm/MasterDataManagementClient.java`。

前端 `apps/sky-vigil-fe/src/services/container-tracking/express/{config,index,adapter}.ts`、`detail/config.ts`、`detail/adapter.ts`、`hooks/useExpressCompanies.ts`、`components/pages/ContainerTracking/Express/FilterBar/` 与 ShipmentList 交叉核对。当前 `app/(main)/container-tracking/express/detail/ExpressDetailClient.tsx` 已委托包内 ExpressDetailPage 取数/渲染，旧 detail/adapter.ts 仅作字段交叉参考；以实际部署页面逐事件对照为证，不能称旧适配器就是当前运行实现。主数据 Controller 不在本仓库，不声称其所有字段已由 Java 服务端定义证实。无源码依据的 export 不提供；不接入运维调度。
