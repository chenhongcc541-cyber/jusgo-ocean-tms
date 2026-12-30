# 美国关务操作指南

执行方式：[宿主 HTTP 调用说明](../http-usage.md)。由 Agent 按本文的方法、路径和 DTO 直接请求，无需天眼业务脚本。

先读 [公共规则](../common-rules.md)、[配置](../configuration.md) 与 [美国关务 HTTP 合同](http-api.md)。International Controller 当前接入美国业务，不能泛化为所有国家。

## 身份和流程

- `mot="O"` 海运，carrierCode 为已核实船公司代码；不能把航司数字前缀当 SCAC。`mot="A"` 空运，carrierCode 为 MAWB 3 位数字前缀，masterBillNo 为 8 位单号；完整 11 位或标准带横线号码按空运方式拆分，保留前导零。
- 查询已知运输方式时加 motEq；未知时先只读查候选，根据返回 mode/mot 和承运人说明差异。写入缺少运输方式必须先确认，不套用前端默认 O。前缀与承运人冲突先澄清，不静默覆盖。
- 列表使用 masterBillNoLike（或 businessNoLike）→ 翻页 → 精确核对返回 masterBillNo、carrierCode、mot → 用关务订阅 ID 查详情。同号不同承运商/运输方式不能默认选第一条；这里没有 carrierCodeIn 查询字段，需本机核对。
- 若需要承运人主数据，海运沿用已配置 MASTER_BASE 的海运合同；空运使用 `/airlines/page` 数字前缀规则。识别仅作候选，不能代替有效性验证。
- 新增需明确号码、mot、承运人，先查重并取得该笔授权。subscriptionRecordId 只有用户要求关联海运订阅时才填，不能把空运订阅 ID 填进该海运关联字段。
- 采集回查可用 subscript/result；缓存 null 回查列表 subscribeStatus。重订阅/删除/分享遵循公共授权与超时回查流程。

## 页面列表口径

对照 SIT 页面使用 `sort=audit.createdTime,desc`，默认 page=0、size=20，翻页保留排序及全部筛选。默认搜索为提单号 masterBillNoLike、运输方式 motEq、订阅状态 subscriptionStatusEq。页面两个快捷按钮“ISF未申报”“海关扣留”分别为 ISF_FAILED、IS_HELD；FAILED/IN_COLLECTING 是接口额外统计项，不是页面额外快捷按钮。统计只去掉 quickFilterIn，保留号码、运输方式及状态等基础条件。

列表展示订阅输入号码，空运可能仅有 8 位单号，详情 header.masterBlNo/mawbNumber 则返回完整带前缀 MAWB；按对应运输方式核对，不将展示差异误判为另一票。列表航班可能用字母航司代码，详情为数字 carrierCode + flightNo，分别保留原字段。承运人名称可沿用已精确核对的同一订阅列表 carrierName，或按配置查询主数据补全，不能把数字前缀改成猜测名称。

失败卡片可能提示“未查询到任何数据”，且不显示详情入口。这是当前订阅的采集结果，不证明号码或货物不存在；同提单号实测可存在不同承运商的一成一败两条记录，仍须按 carrierCode、mot 区分。

## 输出

概览：运输方式、主提单/MAWB、承运人、港口或机场、船名航次/航班、采集状态、关务 statusId/statusDesc、ISF（仅海运）、扣留摘要及更新时间。列表没有明确 statusId 时不能从描述反推编码。

详情按三部分输出：`header` 原始状态和运输信息；每条 `hblDetails` 的放行、扣留/解除及 In-Bond 信息；全部 `events` 按时间、dispositionCode/dispositionDesc、blNo 和 blType 分列。blType=M/H 分别主/分提单，未知值原样保留，不默认解释为 H。

- header.mode=A 时可展示 mawbNumber、flightNo、arrivalDate，不能强套海运船名/ISF；O 时展示 masterBlNo、vesselName/voyageNo、isf。Boolean 缺失为未知，不用 false 代替。
- `releasedDate` 是对应分提单放行证据；某一 HBL 放行不代表所有分单都放行。扣留代码、holdDate、holdRemoveDate 分开报告，历史扣留不能自动称当前扣留。
- 当前策略 active hold 按“非空 holdDispositionCode 且无 holdRemoveDate”；快捷 IS_HELD 查询按“holdDate 非 null 且 holdRemoveDate null”，两者有差异，报告筛选来源，不偷偷统一。
- 状态码仅按实际 statusId/statusDesc 和返回事件解释，不编造完整码表；源码出现 -9/-19 失败分支，部署结果仍须实测。ISF=false 仅是未申报标记，不代表全部清关失败。
- 放行、申报、到港、签收分别描述。header ATA/arrivalDate 与 customs events 是不同字段，不合并成唯一“已送达”。普通字符串无时区就说明未提供，不能替用户补成北京时间。
- 前端适配器给 DTO 填的 `subscribeStatus='SUCCESS'` 是展示默认值，不是服务端 SubscriptionTaskStatus；必须以列表/采集结果为准。

## 详情展示与保留范围

详情依次为基本头部、HBL 表格、事件详情。HBL 表格保留返回顺序，列为号码、放行日期、最后事件时间、最后处置代码、扣留代码、扣留日期、扣留解除日期；每行还可展开 In-Bond 编号、授权/到达/出口/完成日期。`代码 (描述)` 优先使用实际返回描述，无描述保留代码；空字段标缺失，不补造时间。

同一个 houseNo 可能返回多行，且 In-Bond 编号、最后事件不同，必须全部保留，不能按号码去重或只取第一行。页面同名分单标签会汇总其关联事件，标签数量也不等于 HBL 行数；无事件的分单不会自动生成事件标签。

事件按 eventDate 倒序，保留描述、分钟时间、处置代码、关联提单和 MBL/HBL 类型。同时间不同事件、甚至重复返回的相同事件也不去重。逐项复现当前页面时，同时间按前端生成的 `${masterBlNo}-${原数组索引}-${eventDate}` 字符串倒序；该值只是展示排序依据，不当作业务事件 ID。默认“全部”；MBL 标签按 blType=M 或与主单号相等匹配，HBL 标签按号码匹配；空运无横线的事件主单号可凭 blType=M 正确归属。未知 blType 仍保留原值，不照抄前端缺省 H。

主单 Closed 不保证所有分单已放行。实测 Closed 空运主单仍有两条未解除扣留，且某行 releasedDate 与未解除 hold 同时存在；并列报告两者，扣留不能被放行日期或主单状态覆盖。海运 isf=false 也可能与历史 Security Filing on File 事件并存，分别标明“当前返回标记”和“历史事件”，不自动改写为已申报。

SIT 日期实测为不带时区的字符串，页面直接显示其月/日和时分，未平移 8 小时。输出完整日期时保留原年份，并说明原时区未提供；日期精度只有日时，页面补出的 00:00 不当作来源提供的精确时刻。本轮详情 DTO 没有 lastUpdatedTime，页面“数据获取时间”由前端取当前时间；列表“数据更新时间”同样为查询/渲染时间。实际采集更新时间须另取列表 lastUpdatedTime，不把当前查询称为刚采集。

参见 [验证记录](../validation/results.md)。
