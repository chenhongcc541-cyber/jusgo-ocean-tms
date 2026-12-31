---
name: jusgo-schedule-uat
description: 通过随包 CLI 查询 JusGo UAT 环境的船期：按起运港与目的港筛选并分页，按船期方案编码或已核实的船期 ID 查详情，按 MMSI 查最新挂靠港记录。不用于提单、订舱、天眼订阅、实时 AIS、船期状态修改或同步。
---

# JusGo 船期

| 项目 | 说明 |
| --- | --- |
| 执行入口 | 随包 `scripts/jusgo-schedule`，需要 Python 3.8+，不额外安装依赖 |
| 业务范围 | 航线船期搜索、船期详情、按 MMSI 查挂靠港 |
| 接入环境 | UAT（`https://uat.jusda.cloud/api/`）；见 [连接配置](references/platform-connection.md) |
| 鉴权 | 从宿主安全环境变量 `JUSGO_SCHEDULE_UAT_TOKEN` 读取 UAT API Key；见 [凭证配置](references/get-token.md) |

本包为 UAT 版本（`jusgo-schedule-uat`），与生产包 `jusgo-schedule` 相互独立：网关为 `https://uat.jusda.cloud/api/`，令牌变量为 `JUSGO_SCHEDULE_UAT_TOKEN`，不读取生产令牌 `JUSGO_SCHEDULE_PROD_TOKEN`。

## 工作流

1. 识别用户意图。用户只给一串号码时，先结合对话辨别它是方案编码、船期 ID 还是 MMSI；仍有歧义才问。提单号、订舱号、IMO、路径 ID 都不能当作船期 ID 或 MMSI。
2. 按需读取 [业务指南](references/schedule/guide.md)、[HTTP 合同](references/schedule/http-api.md) 和 [CLI 用法](references/cli-usage.md)。港口使用已核实的五字码；缺少或存在同名港口歧义时先补齐，不擅自猜码。
3. 通过随包 CLI 执行已匹配的查询。未安装 Python、无法执行命令、令牌缺失或权限失败时如实报告。不改用天眼、不切换环境或账号，也不绕过 CLI 改发其他请求。
4. 检查退出码并按 [公共规则](references/common-rules.md) 解读 JSON。翻页保持原条件；多候选先核对，不默认选首条。结果保留来源时间与时区，计划、预计和实际分开。

| 用户意图 | 子命令 | 区分 |
| --- | --- | --- |
| 查两港之间的班次、比较直达或中转 | `search` | 不代表船东舱位或可订舱承诺 |
| 看某条船期的航段、共舱或截点 | `detail` | 优先使用列表返回的 `solutionCode`；也接受已知船期 ID |
| 用 MMSI 查最新挂靠港记录 | `port-call` | 只在用户询问时执行；不是实时坐标或 AIS 船位 |

只提供业务查询，不执行状态修改、主动同步、批量任务或发起订舱。搜索在服务端可能计入航线热度，并在回源时缓存船期及发布消息；因此不预取，也不自动反复查询。空结果只描述当前查询未返回记录。

## 结果展示形式（HTML 交付）

- 查询、对比、分析、报告类结果，默认生成一个自包含 HTML 页面并作为交付物展示，不需要用户在对话中额外要求“按 HTML 展示”；用户明确要求其他形式（Markdown 表格、纯文本等）时以当次要求为准。
- 页面标准：单文件、内联样式与脚本、不引用任何外部网络资源（无 CDN）、自适应布局（320px 起无横向溢出）、兼容浅色与深色主题、界面与内容使用中文；数据需注明来源环境（JusGo 船期 UAT）、查询时间与时间口径，计划/预计/实际时间分开。
- 简短确认、进度同步、纯代码/命令片段等轻量回复保持普通文本，不为它们生成页面；拿不准时优先按 HTML 处理。
- 本节只改变结果的组织与展示方式：空结果如实展示为“当前查询无记录”，不在页面中构造或替换船期；船期仍不代表舱位或订舱承诺。
