---
name: jusda-ichian-platform
description: 准时达智链平台供应链业务工具。当用户需要天眼海运、空运、快递、中国关务、美国关务的订阅查询、详情、轨迹、异常、统计，或明确授权相应订阅管理时使用；天眼使用宿主已有 HTTP 能力直接调用。港口洞察与外部风险尚未接入，不用于通用物流知识问答或其他国家关务查询。
---

# 准时达智链平台

以本 Skill 作为统一入口。天眼模块由 Agent 使用宿主已有 HTTP 能力直接调用，不依赖随包业务脚本；平台原有的其他操作及示例脚本按各自章节执行。天眼模块从用户提供的 `juslink-api` 迁入；业务接口合同、筛选和展示口径保留在 references 中，按需加载。无需另装 `juslink-api` 或启动 MCP server。

## 基础信息

| 项目 | 说明 |
| --- | --- |
| 接入方式 | 天眼：Skill + 宿主 HTTP 能力；不强制 Python 或独立服务 |
| 已接入模块 | 天眼：海运、空运、快递、中国关务、美国关务 |
| 天眼执行方式 | 按各业务 HTTP 合同直接请求；见 [调用说明](references/sky-vigil/http-usage.md) |
| 统一认证 | 平台 `JUSDA_ICHIAN_API_KEY`，五类天眼业务共同读取 |
| Key 获取 | 用户人工登录网页获取并填写，见 [指南](references/get-api-key.md) |
| 未接入能力 | 港口洞察、外部风险洞察；不得当作可执行能力 |

## Workflow

1. 从下方业务操作匹配用户意图。单独号码或“提单/清关”有歧义时先用当前上下文，仍不明确才询问；“美国空运清关”归美国关务，普通航空货运归空运。
2. 天眼先读 [配置](references/sky-vigil/configuration.md)、[公共规则](references/sky-vigil/common-rules.md)、[HTTP 调用说明](references/sky-vigil/http-usage.md)，再只读所选模块的业务指南与 HTTP 合同。
3. 根据对应业务合同补齐参数。已有有效参数、凭证和事务授权直接使用；缺失才询问。使用宿主 HTTP 能力，只调用所选业务合同明确列出的路径，不调用任意运维接口。
4. 先查询现有订阅，精确核对号码、承运人及业务身份，再以已核实的完整 Long ID 查详情；多候选不默认取第一条。空结果不自动订阅。
5. 同时检查 HTTP 状态和业务 success；按各指南的字段、时间与状态口径答复。不把演示、请求预览、配置保存或历史验证当作本次真实查询成功。

## 统一平台 API Key

五类天眼业务共用以下配置，沿用平台原有规则，由用户人工登录网页获取并填写；Agent 不自动登录、创建或抓取 Key。

```text
JUSDA_ICHIAN_API_KEY=
```

读取顺序：宿主环境变量 `JUSDA_ICHIAN_API_KEY`（非空时优先），否则读取本文件上方唯一的同名配置行。Key 不在回复、命令行参数或日志中回显，不另行索要天眼用户 token。获取、填写和更新步骤见 [指南](references/get-api-key.md)。

天眼通过宿主 HTTP 能力调用，平台网关连接参数独立维护于 [连接配置](references/platform-connection.md)。当前 SIT 已按用户提供的网关前缀和原 juslink-api 的服务名、认证头结构完成配置；其他环境或真实开放接口映射如有缺项，执行前会明确提示并停止。配置完成不等于真实接口已验证。

## 业务操作

### 1. 获取 API Key

按 [平台指南](references/get-api-key.md) 告知用户人工获取并填写平台 API Key；已有 Key 时直接使用，不自动访问网页取 Key。

### 2. 天眼业务（宿主 HTTP）

| 用户意图 | 业务模块 | 读取资料 |
| --- | --- | --- |
| 海运、提单、Booking、箱号、船舶轨迹 | `ocean` | [指南](references/sky-vigil/ocean/guide.md)、[HTTP 合同](references/sky-vigil/ocean/http-api.md) |
| 空运、航空主运单、MAWB、航班 | `air` | [指南](references/sky-vigil/air/guide.md)、[HTTP 合同](references/sky-vigil/air/http-api.md) |
| 快递、包裹、运单、签收 | `express` | [指南](references/sky-vigil/express/guide.md)、[HTTP 合同](references/sky-vigil/express/http-api.md) |
| 中国关务、报关单、国内进出口清关 | `customs-china` | [指南](references/sky-vigil/customs-china/guide.md)、[HTTP 合同](references/sky-vigil/customs-china/http-api.md) |
| 美国关务、AMS、ISF、HBL、放行/扣留 | `customs-us` | [指南](references/sky-vigil/customs-us/guide.md)、[HTTP 合同](references/sky-vigil/customs-us/http-api.md) |

读取公共网关、服务名和认证配置，按所选业务 HTTP 合同的方法、路径及 DTO 直接请求。公共网关含域名和 `/api/`，服务配置只保存服务名。详情前先查现有订阅并精确核对身份；中国关务没有独立 result 接口。具体见 [HTTP 调用说明](references/sky-vigil/http-usage.md)。

### 3. 物流追踪（示例）

保留原平台模板演示，只用于展示 CLI 格式，不连接业务接口：

```bash
python3 "${SKILL_PATH}/scripts/tracking_example.py" --bl "SAMPLE-BL-001" --demo
```

实际物流查询使用业务操作 2；不向用户展示演示数据作为真实货物状态。

## 公共业务边界与错误处理

- 新增、重订阅、删除、更新 Booking、分享需该笔事务明确授权；有完整授权不重复询问。分享虽是 GET 也会创建资源。宿主允许发请求不等于用户已授权该笔业务写入。
- 默认查询；不调用调度 `update/fetch`、批量任务或外部回调。真实写入不用于迁移测试，超时先只读回查，不盲目重试。
- Long ID 使用宿主无损 JSON 能力和完整十进制字符串保存；不经过 JavaScript Number。请求 Long 字段保留 JSON 数字 token。
- 保留分页条件、各业务状态区别、全部事件和时区；采集成功不代表到达、签收或放行。详见 [公共规则](references/sky-vigil/common-rules.md)。
- 参数缺失先补齐；401/明确 Key 无效提示用户人工核对平台 API Key；403 单独说明业务权限；200 + success=false 是失败；空结果仅代表当前条件下无可访问订阅。
- [历史验证记录](references/sky-vigil/validation/results.md) 来自迁入包，表示过去的验证范围，不证明当前宿主或其他环境已连接。迁移验证见 [迁移说明](references/sky-vigil/migration.md)。
- 用户填写 Key 后，本机 SKILL.md 属于含凭证文件，不提交 Git 或直接分发；发行包保持 Key 为空。只启用本平台主入口，避免旧入口重复触发。

## 结果展示形式（HTML 交付）

- 查询、分析、对比、轨迹梳理、统计报告类结果，默认生成一个自包含 HTML 页面并作为交付物展示，不需要用户在对话中额外要求“按 HTML 展示”；用户明确要求其他形式（Markdown 表格、纯文本等）时以当次要求为准。
- 页面标准：单文件、内联样式与脚本、不引用任何外部网络资源（无 CDN）、自适应布局（320px 起无横向溢出）、兼容浅色与深色主题、界面与内容使用中文；数据需注明来源环境（准时达智链 UAT）、查询时间与时间口径，实际/预计/原预计时间分开。
- 简短确认、进度同步、纯代码/命令片段等轻量回复保持普通文本，不为它们生成页面；拿不准时优先按 HTML 处理。
- 本节只改变结果的组织与展示方式，不改变数据边界：不伪造轨迹，空结果如实展示，页面不回显 API Key。
