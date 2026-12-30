# 中国关务 HTTP 合同

执行方式：[宿主 HTTP 调用说明](../http-usage.md)。由 Agent 按本文的方法、路径和 DTO 直接请求，无需天眼业务脚本。

依据 2026-10-28 本机源码；基址 `VIGIL_BASE`（兼容 SEA_BASE），公共认证、分页、Long 规则见 [公共规则](../common-rules.md)。

| 操作 | 方法与相对路径 | 请求 | 返回 |
| --- | --- | --- | --- |
| 列表 | POST `/customs-subscription-record/page-search?page=0&size=20&sort=audit.createdTime,desc` | CustomsSubscriptionRecordSearchQuery | Page&lt;CustomsSubscriptionRecordSearchOutputDTO&gt; |
| 详情 | GET `/customs-subscription-record/{id}` | 完整 Long URL | CustomsSubscriptionRecordDetailOutputDTO |
| 统计 | POST `/customs-subscription-record/quick-filter-count` | 同查询条件，去掉 quickFilterIn | Map&lt;String,Long&gt; |
| 新增（写） | POST `/customs-subscription-record/subscript` | CustomsSubscriptionRecordSaveInputDTO | Long |
| 重订阅（写） | POST `/customs-subscription-record/{id}/resubscribe` | 无 body | Long，可能换 ID |
| 删除（写） | POST `/customs-subscription-record/delete` | Long 数组 | void/成功封装 |
| 分享（写） | GET `/share/china-customs-detail/create/{subscriptionRecordId}` | 无 body | ShareUrlResponse |

Controller 将查询 customsTypeEq、新增 customsType 强制设为 DOMESTIC。不存在已发现的 `/subscript/result`，不照搬其他模块；采集状态从列表读取。前端 `/validate`、export 与旧的 customs-route-detail 分享路径未得到当前 Controller 支持，不调用。

## 查询 DTO 与统计

```json
{"declarationNoLike":"EXAMPLE_DECLARATION","ieTypeEq":"I"}
```

或 `{"masterBillNoLike":"EXAMPLE_BILL","ieTypeEq":"E"}`。示例号码为占位，不可用于真实业务写入。

CustomsSubscriptionRecordSearchQuery 字段：masterBillNoLike、declarationNoLike、ieTypeEq、customsTypeEq、businessNoLike、quickFilterIn、subscriptionStatusEq、motEq、statusIdEq。中国关务常用前两类号码、方向、采集状态、quickFilterIn；statusIdEq 通过 UsCustomsRecord 关联判断，不用于中国关务状态筛选。

两个 Like 均 contains；businessNoLike 在主提单/报关单之间 OR；其他同时传入的条件 AND。没有 masterBillNoEq、declarationNoEq、carrierCodeIn 或 idEq，不能照搬运输 DTO。身份精确匹配必须在返回结果中完成。

中国关务统计键和常用快捷筛选：`IMPORT`、`EXPORT`、`DECLARATION_EXCEPTION`；最后者依据运输里程碑节点 isWarning，不等于采集 FAILED。共用枚举还有 FAILED/IN_COLLECTING，但中国统计默认只返回上述三项；筛选采集状态优先 subscriptionStatusEq，值 `SUCCEED`、`FAILED`、`IN_COLLECTING`。

页面只展示 DECLARATION_EXCEPTION 快捷按钮，方向条件为 ieTypeEq；列表固定按 audit.createdTime,desc 排序，翻页不可省略。当前中国页面没有采集状态搜索项；API subscriptionStatusEq 属于额外查询能力，不把其他页面或兼容层的 dataReceivingStatusIn 当作当前 Java DTO 字段。

## 新增与关联

```json
{"masterBillNo":"EXAMPLE_BILL","ieType":"I"}
```

或 `{"declarationNo":"EXAMPLE_DECLARATION","ieType":"E"}`；两个号码可以同时提供，应完整保留。DTO 字段：masterBillNo、declarationNo、ieType（IETypeEnum I/E）、subscriptionRecordId、customsType。customsType 由 Controller 指定，无需客户端传；不添加 DTO 未声明的 countryCode/carrierCode/mot。

DomesticCustomsSubscriptionStrategy 明确校验至少一个非空号码；独立新增的 ieType 未发现同等显式强校验，Skill 要求方向明确是操作约束，不声称 Java 会拒绝所有缺失情况。DomesticCustomsBusinessKeyResolver 负责号码身份与重复判定，不自行拼业务键。

subscriptionRecordId 可选，代表关联已有海运订阅；服务校验它存在且 businessType=SEA，并对国内关联要求 ieType 非空。它不是关务订阅自身 ID，不能用空运 ID 或未核实号码代替；涉及关联时写入授权应覆盖该关系。Long 保持无损原始数字。

## 返回与时间

列表核心：id（Long）、masterBillNo、declarationNo、ieType、milestoneName、eventDesc、eventTime（Long）、customsNodes、subscribeStatus、errorCode、errorMessage、lastUpdatedTime。共用输出 DTO 还含国际关务字段，字段缺失不推断中国业务有对应能力。

详情核心：id、masterBillNo、declarationNo、ieType、milestoneName、eventDesc、eventTime（ZonedTimeResult）、customsNodes、lastUpdatedTime、categories、customsType、createdBy、createdTime；没有独立 subscribeStatus，回查列表状态。

categories：id、masterBillNo、declarationNo、ieType、displayName、businessCode、blType、lastTime、businessKey、swNodes。swNodes：id、categoryId、title、key、eventSrc、lastTime、masterBillNo、declarationNo、events。events：id、nodeId、eventCode、swStatus、status、time、localDateTime、masterBillNo、declarationNo。customsNodes：time、code、name、sequence、isWarning、warning；内部 actualEvent 为 JsonIgnore，不能假设响应里有它。

SIT 实测 lastUpdatedTime 与 events.time 为 Epoch 毫秒，localDateTime=null，详情 eventTime.zone=null；不能因 DTO 源类型 Instant 就强制按 ISO 字符串解析。详情可能补全列表未返回的报关单号，也可能返回带星号的脱敏号码或“—”；不得还原掩码或将占位符作为真实号码。页面显示与排序细节见 [指南](guide.md)。

## 源码依据

Java 相对 `sky-vigil-service/skyvigilservice/`：API `interfaces/rest/CustomsSubscriptionRecordController.java`、ShareController、`dto/input/customs/CustomsSubscriptionRecordSaveInputDTO.java`、`dto/output/CustomsSubscriptionRecord{Search,Detail}OutputDTO.java`；application `CustomsSubscriptionRecord{Command,Query}Service.java`、`query/param/CustomsSubscriptionRecordSearchQuery.java`、`command/CustomsSubscriptionRecordSaveCommand.java`、`strategy/customs/DomesticCustomsSubscriptionStrategy.java`、`constant/CustomsQuickFilterEnum.java`、`query/result/customs/`。

前端 `apps/sky-vigil-fe/src/services/customs/china/{index,config,adapter.}.ts` 及 `components/pages/customs/china/SubscriptionBar/index.tsx` 用于核对输出与输入约定。实际部署差异见 [验证记录](../validation/results.md)。禁止调用 `/update/fetch`。
