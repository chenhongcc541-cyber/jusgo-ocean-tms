# 美国关务 HTTP 合同

执行方式：[宿主 HTTP 调用说明](../http-usage.md)。由 Agent 按本文的方法、路径和 DTO 直接请求，无需天眼业务脚本。

基址 VIGIL_BASE（兼容 SEA_BASE），当前 Java 注释为“国际关务（美国）”。认证与分页遵循 [公共规则](../common-rules.md)，依据 2026-10-28 本机源码。

| 操作 | 方法与相对路径 | 请求 | 返回 |
| --- | --- | --- | --- |
| 列表 | POST `/international-customs-subscription-record/page-search?page=0&size=20&sort=audit.createdTime,desc` | CustomsSubscriptionRecordSearchQuery | Page&lt;CustomsSubscriptionRecordSearchOutputDTO&gt; |
| 详情 | GET `/international-customs-subscription-record/{id}` | 完整 Long URL | UsCustomsDetailOutputDTO |
| 统计 | POST `/international-customs-subscription-record/quick-filter-count` | 查询条件去掉 quickFilterIn | Map&lt;String,Long&gt; |
| 采集结果 | POST `/international-customs-subscription-record/subscript/result` | `{"subscriptIds":[9223372036854775806]}` | `[{subscriptId,result}]`，result 可为 null |
| 新增（写） | POST `/international-customs-subscription-record/subscript` | InternationalCustomsSubscriptionRecordSaveInputDTO | Long |
| 重订阅（写） | POST `/international-customs-subscription-record/{id}/resubscribe` | 无 body | Long，可能换 ID |
| 删除（写） | POST `/international-customs-subscription-record/delete` | Long 数组 | void/成功封装 |
| 分享（写） | GET `/share/us-customs-detail/create/{subscriptionRecordId}` | 无 body | ShareUrlResponse |

Controller 强制 INTERNATIONAL。GET 分享是写入，需事务明确授权；以上 ID 为虚构。`/validate` 在前端存在但当前 Controller 未定义，不调用；不调用 `/update/fetch`。

## 查询和新增

查询 body 例：`{"masterBillNoLike":"EXAMPLE_BILL","motEq":"O"}`。字段为 masterBillNoLike、declarationNoLike、businessNoLike、ieTypeEq、customsTypeEq、quickFilterIn、subscriptionStatusEq、motEq、statusIdEq。号码查询都是 contains，无 masterBillNoEq/carrierCodeIn/idEq；返回候选必须精确核对。statusIdEq 为 Integer，通过 UsCustomsRecord 关联查询；仅按已知返回编码过滤。

统计/常用快捷键：`IS_HELD`、`ISF_FAILED`、`FAILED`、`IN_COLLECTING`。ISF_FAILED 当前查询 isfFiled=false，空运不据此声称必须申报 ISF。列表 subscribeStatus 使用 SUCCEED/FAILED/IN_COLLECTING，不接受前端 SUCCESS 默认值作为真实采集结论。

SIT 页面只有 ISF_FAILED、IS_HELD 两个快捷按钮；默认搜索为 masterBillNoLike、motEq、subscriptionStatusEq。列表固定 audit.createdTime,desc 排序，翻页不可省略。statusIdEq=19/9 已分别按本次返回的 Closed/In Progress 样本实测，但不据此构造完整状态码表。

新增海运形状：`{"mot":"O","masterBillNo":"EXAMPLE_BILL","carrierCode":"EXAMPLE_SCAC"}`。

新增空运形状：`{"mot":"A","masterBillNo":"00001234","carrierCode":"123"}`。

DTO 实际字段仅 masterBillNo、carrierCode、subscriptionRecordId、customsType、mot；不添加未声明的 countryCode、ieType、declarationNo、phone。mot 是 String，O/A 由前端 TransportMode 及 Java 分支核对，并非 DTO 的枚举强校验。

InternationalCustomsSubscriptionStrategy.validateSubscriptionParameters 当前为空，validate 另做业务键查重；不能宣称后端已严格验证 mot、号码和承运人匹配。Skill 在写入前要求参数完整并验证承运人，缺少部署证据则明确限制。Command 注释明确美国 carrierCode：海运为 carrierCode、空运为 mawbPrefix。countryCode 是内部 Command 字段，关联逻辑指定 US，不对外泛化国家。

subscriptionRecordId 可选，服务校验为存在的 SEA 订阅，属于海运关务关联，不是“任何运输订阅 ID”；不应自动填入。国际业务键当前由 masterBillNo、carrierCode、customsType 组成，未含 mot，不能因运输方式不同就自动忽略重复订阅错误。

## 详情 DTO

`UsCustomsDetailOutputDTO` 顶层 header、hblDetails、events、createdBy、createdTime。

- header：masterBlNo、mawbNumber、flightNo、arrivalDate、mode、carrierCode、vesselName、voyageNo、departurePortName、arrivalPortName、atd、ata、statusId、statusDesc、isf、firmsCode、houseCount。港口 Name 字段的注释是代码，不假设一定为可读名称。
- hblDetails：houseNo、releasedDate、lastDispositionCode、lastDispositionDesc、lastEventDate、holdDispositionCode、holdDispositionDesc、holdDate、holdRemoveDate、inBondNumber、inbondAuthDate、inbondArrivalDate、inbondExportDate、inbondCompleteDate、boardedPackage、manifestPackage。
- events：eventDate、dispositionCode、dispositionDesc、blNo、blType（M/H）。完整输出保留所有分单和事件，不照搬前端第一条推断或缺省值。

SIT 四条详情实际仅返回以上顶层结构，没有 lastUpdatedTime；createdTime 是订阅时间，不能替代采集更新时间。header.statusId/statusDesc 为业务状态，即使 Closed 仍需逐分单核对扣留。日期实测为无时区字符串（含只有日期的值），不能按中国关务 UTC0 规则或用户本机时区强行换算；页面展示、同名分单多行和事件排序见 [指南](guide.md)。

列表使用共用 CustomsSubscriptionRecordSearchOutputDTO：id、masterBillNo、carrierCode、carrierName、mot、subscribeStatus、customsStatus、vesselName、voyageNo、departurePort、arrivalPort、atd、ata、houseCount、holdHouseCount、holdHouseNos、hasHoldWarning、isfFiled、lastUpdatedTime、errorCode、errorMessage 等。customsStatus 与详情 statusId/statusDesc 不强行互转。

## 源码依据和差异

Java 相对 `sky-vigil-service/skyvigilservice/`：API `interfaces/rest/InternationalCustomsSubscriptionRecordController.java`、ShareController、`dto/input/customs/InternationalCustomsSubscriptionRecordSaveInputDTO.java`、`dto/output/UsCustomsDetailOutputDTO.java`、CustomsSubscriptionRecordSearchOutputDTO；application CustomsSubscriptionRecordCommandService/CustomsSubscriptionRecordQueryService、`query/param/CustomsSubscriptionRecordSearchQuery.java`、`command/CustomsSubscriptionRecordSaveCommand.java`、`strategy/customs/InternationalCustomsSubscriptionStrategy.java`、`constant/CustomsQuickFilterEnum.java`、SubscriptionTaskStatusQueryService。

前端 `apps/sky-vigil-fe/src/services/customs/usg/{config,adapter.}.ts`、`components/pages/customs/usg/SubscriptionBar/index.tsx`、`hooks/useAirLines.ts`。Java 返回类型与前端 legacy AirManifests/Houses/Events 等兼容字段分开，不将旧三方原始模型误作新详情 DTO。源码状态/筛选差异及实测情况见 [验证记录](../validation/results.md)。
