# 快递操作指南

执行方式：[宿主 HTTP 调用说明](../http-usage.md)。由 Agent 按本文的方法、路径和 DTO 直接请求，无需天眼业务脚本。

读取 [公共规则](../common-rules.md)、[配置](../configuration.md) 和 [快递 HTTP 合同](http-api.md)。

## 查询与管理

保留完整运单号及前导零，仅清理首尾空白，不按统一长度改写。查询先用 `masterBillNoEq`，已知承运商时加 carrierCodeIn，核对运单和承运商后查详情。相同号码多个承运商须列出候选，不根据识别结果覆盖用户选择。未找到不自动订阅。

按页面筛选快递单号用 `masterBillNoLike`（contains）；定位完整运单详情用 `masterBillNoEq` + 已知 carrierCodeIn，不把模糊列表搜索误作单笔精确命中。页面默认四个条件为快递单号、快递公司、异常、状态，异常编码来自 SKY_EXPRESS_ERROR 字典，不凭中文猜码。

页面仅展示“运输异常→EXCEPTION”和“即将送达→ETA”两个快捷按钮。接口另返回 FAILED、IN_COLLECTING 统计键，不能冒充页面另外两个按钮。状态筛选用 dataReceivingStatusIn，对应订阅中/订阅失败/订阅成功。请求“运输异常”不能把采集 FAILED 当运输预警。

接口还支持 `from`、`to`，它们是运输轨迹上的出发地/目的地精确匹配，不是全文模糊城市检索，也不宣称当前页面默认有这两个筛选器。下一页、统计和重置遵循公共规则。

以页面为目标查询列表时，显式传 `sort=audit.createdTime,desc`，并保留到下一页；这是当前页面 useExpress 的固定排序。不能把不带 sort 的接口默认顺序当成页面顺序。页面重置清空筛选并回首页，仍使用该排序和既定页大小；用户另有明确排序要求时说明与页面默认的区别。

新增必须核实启用承运商与号码。当前页面提示顺丰/中通需额外提供寄件人或收件人手机号；这是写前应核对的承运商条件，不代表本轮已实际验证新增。若所选承运商需要 phone，按用户提供值填写且不在普通输出回显，不强行套用统一的中国手机号长度。可选自动识别只返回候选，不代替主数据验证。快递主数据地址没配置时，仍可查询已有订阅；停止新增所需的承运商验证，不猜主机。

重订阅、删除、分享先核对订阅身份并取得该笔明确授权。超时先回查；分享 GET 不预取、不重试。

## 输出

- 中文页面对照请求带 `Accept-Language: zh-CN`；carrierName 缺失时，通过已核实的快递主数据服务按 carrierCode 精确补全，不能默认取主数据第一条。页面只显示 logo/alt 时，名称按该记录与主数据核对，不猜图片内容。
- 列表概览：完整号码、carrierCode/name、采集状态、出发地/目的地、最新事件及时间、运输进度和清关摘要。列表卡片的地址取 pol/pod，英文逗号分段后展示前两级；详情取 expressShipment.from/to，保留全部返回片段。不能由省市信息编造街道或联系人。
- 详情按页面顺序展示“基本信息 → 运输进度与清关状态 → 事件详情、收发货信息”。基本信息保留号码与承运商；订阅人/时间仅按返回值，phone 非必要不回显。
- **事件详情的页面描述取 `locationName`，不是 `eventDesc`**。实测 eventDesc 可仅为“签收”等分类，而 locationName 含完整轨迹原文。保留 `expressShipment.events` 所有事件，按 eventTime.time 倒序，展示 locationName 与 eventTime；不能只给最新一条或按相同 eventCode 去重。locationName 缺失时页面对应 `—`，可在补充字段说明 eventDesc/eventCode，不能假称它是页面原描述。location/areaCenter 作为补充，不拼成页面多出的一列。
- 事件源优先 expressShipment.events；仅该字段未返回时兼容旧顶层 events，显式空数组不借旧字段补出假轨迹。eventTime 缺失时沿用返回 eventDate 并说明缺少可比较的时间，不以查询时刻替代。实测 API 原数组按时间正序，页面按倒序，不能把数组第一条直接认成最新。
- 时区同时支持 UTC 偏移及 `Etc/UTC` 等 IANA 名称，按返回时区展示，不凭发生地国家转换。事件时间与页面分钟精度相同，原始秒和时区可另列；同一时刻不同事件保留。
- `expressMilestones` 为里程碑，明确区分实际 actTime 与预计 estTime；清关信息单列 customsStageInfo，不把清关放行当签收。
- 运输进度按 sequence 升序，节点名优先 milestone.name；保留“投柜或驿站”“投柜或站签收”“疑难”等原标签，不强行归并成四个固定完成状态。没有 actTime 的节点即使进度线点亮，也只能标无实际时间。SST_09/SST_10 无实际时间且顶层 eta 存在时，按页面使用该 eta，明确为预计；不写成实际送达。
- 清关条保留 customsStageInfo.name、eventTime、eventDesc、eventCode。实测描述字段是 eventDesc，不是旧 TypeScript 兼容类型的 statusDesc；已清关、清关异常、运输异常与采集失败分别说明。
- 页面“数据更新时间”与接口 lastUpdatedTime 分别记录；页面加载时间不能当作货运数据重新采集时间。旧 adapter 的 updateTime 曾取 eta，不能据此把 ETA 当更新时间，当前详情由包内 ExpressDetailPage 渲染，应以实际页面和响应核对。
- 只有明确的签收事件或凭据才能称收货人已签收；派送、到达网点、预计到达都不是签收。`SUCCEED` 也不是签收。实测 `SST_12`/eventDesc=签收 对应的 locationName 可能是“Delivered to a non-FedEx clearance broker”：应说“页面节点标记签收；原始轨迹描述为清关代理交接”，不能扩张成收货人签收。投柜、驿站到件和收件人已领取也分别描述。
- `expressShipment` 缺失、空事件、noFindData/noFindDataDescription、FAILED 和权限失败分开表述。空轨迹不等于运单不存在。需要时报告“已有订阅，暂无返回轨迹”。

参考 [验证记录](../validation/results.md) 区分源码能力与真实测试。
