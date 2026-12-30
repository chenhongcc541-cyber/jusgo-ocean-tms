# 中国关务操作指南

执行方式：[宿主 HTTP 调用说明](../http-usage.md)。由 Agent 按本文的方法、路径和 DTO 直接请求，无需天眼业务脚本。

读取 [公共规则](../common-rules.md)、[配置](../configuration.md) 和 [中国关务 HTTP 合同](http-api.md)。此模块查询中国进出口关务，不代替运输业务。

## 输入与匹配

- 用户明确报关单号，使用 `declarationNoLike`；明确提单号，使用 `masterBillNoLike`；仅在号码类型不确定且业务已确定时用 `businessNoLike` 查询两个字段的候选。
- 用户指定进口/出口时加 `ieTypeEq="I"/"E"`。查询未指定方向可先只读查候选；新增必须确认方向，不能因 UI 默认进口就代用户作选择。
- Like 在当前查询实现中是 contains，不是精确或前缀匹配。逐页核对返回字段与用户号码是否完全相同，并按 ieType 等身份区分。未翻完不能断言无匹配；多个精确候选列出 ID、号码及方向，请用户选择。
- 列表返回的号码不足时可只读查候选详情核对，仍不能自动采用第一条。没有可访问订阅不自动创建，不说“没有报关”。
- 定位完成后用 ID 查详情。中国关务没有已发现的独立采集结果路由，采集状态从列表 subscribeStatus、errorCode/errorMessage 读取；需要更新时重复同条件列表只读回查。

## 页面列表口径

对照页面列表时固定 `sort=audit.createdTime,desc`，默认 page=0、size=20；翻页保持排序和筛选。默认搜索为报关单号、提单号、进口/出口；页面卡片号码优先显示 declarationNo，缺失才显示 masterBillNo，因此按提单筛选后卡片可能展示报关单号，仍须核对 API 的两个原字段。

页面唯一快捷按钮“报关异常”对应 `DECLARATION_EXCEPTION`；接口统计另有 IMPORT/EXPORT，方向搜索使用 ieTypeEq。统计保留号码、方向等基础条件，只移除 quickFilterIn。采集失败不是报关异常；页面失败卡片没有查看详情入口，不据此推断报关状态。

同提单、同方向可能有多个精确候选，并非重复数据可自动合并。详情号码也可能与订阅输入不同：列表保留订阅输入，详情可能补出报关单号或仅返回脱敏值。保留 `*`、`#` 和前导零；脱敏号码不能反推原文，也不能当成已核实的完整精确身份。需要选择时列出 ID、两个号码、方向和摘要。

## 输出

概览显示提单号/报关单号、进出口方向、采集状态、最新 milestoneName/eventDesc/eventTime、更新时间。详情按 `categories` 申报分类 → `swNodes` 业务节点 → `events` 逐层保留全部事件，含事件来源 eventSrc、eventCode、status/swStatus、时间和关联号码，不只取每节点最新一条。

`customsNodes` 可能含补齐的默认里程碑；只有实际事件/时间证据才能称完成。绿线、节点名或已有模板不能证明放行。报关单号若来自某 category/eventSrc，应标明来源，不能把第一分类号码当作整票唯一身份。

清关放行、查验、结关分别按原返回描述和代码解释；关务放行不等于运输送达或收货签收。采集成功不等于关务放行。

详情对应“基本信息 → 报关进度 → 追踪详情”。进度按 customsNodes.sequence 升序，保留动态名称（例如原放行位置变为“退单”）、isWarning/warning 和实际时间；缺时间仍显示缺失。追踪分类保持 categories 返回顺序，分类内节点按 max(lastTime, events.time) 倒序，节点内事件按 time 倒序，同时间保持原顺序，不按代码或状态去重。事件文案优先 swStatus、其次 status、再 eventCode；单事件卡片徽标仅取 swStatus，缺徽标不代表没有原始状态。

页面“全部”包含完整分类；“运输工具/舱单/报关/物流信息”只是页面分组筛选，不是额外 HTTP 路由。用户要求完整轨迹时不能只取“报关”分类；单证、舱单中的“允许放行/提运单放行”须保留其节点和来源，不泛化为一般进出口报关单已放行。最新退单/查验与历史放行并存时，分别报告最新异常和历史记录，不能据历史放行断言当前正常。

列表 eventTime 为 Long，详情 eventTime 为 ZonedTimeResult；category/swNode/event 内 Instant 字段与 localDateTime 分别保留。前端中国关务适配器用 UTC0 格式展示 localDateTime 优先值，这只是页面展示约定；不能据字段名或 UI 自动把所有业务时间当北京时间。对比页面与 API 时标注原字段和值、展示时区及差异。

SIT 实测 events.time、lastUpdatedTime 为毫秒数字，详情 eventTime.zone=null。页面事件及进度时间按 UTC0 墙钟展示，不额外加 8 小时；缺失 zone 仍明确“原时区未提供，按页面 UTC0 展示”。详情“数据更新时间”来自 lastUpdatedTime，并按浏览器本地时区显示（本次 UTC+8）；列表同名标签来自本次查询/渲染时间，不是后台采集时间。`localDateTime` 本轮样本均为空，其优先规则仅为源码核对。

新增/重订阅/删除/分享按公共逐事务授权执行；新增至少有一种号码并明确方向，关联海运 ID 仅在用户明确需要时填入。缺数据、权限失败和详情失败分别说明，不自动尝试 `/validate` 或调度刷新。

参见 [验证记录](../validation/results.md)。
