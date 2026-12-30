# 验证记录（UAT）

| 验证层级 | 结果 |
| --- | --- |
| 源码合同核对 | 核对了船期控制器、查询服务、输入/输出 DTO 和前端调用；不是部署证明 |
| 离线 CLI 测试 | 8 项通过。覆盖搜索及翻页、两种详情标识、Long 精度、挂靠港状态、合法空页、HTTP 与业务错误（含 `API_KEY_INVALID` 映射退出码 3）、缺凭证、参数校验、拒绝重定向与不自动重试，以及 UAT 配置不复用生产令牌或生产网关 |
| UAT 联调探测 | 2026-12-22 已执行：UAT 网关 `https://uat.jusda.cloud/api`，`uat.jusda.cloud` 可解析（183.56.160.148）。无令牌 `POST /api/schedule-dynamic-management/schedule/search` 返回 HTTP 200、`{"success":false,"errorCode":"403","code":"403","message":"Token是空的!"}`，路由存在。使用生产环境 API Key 返回 HTTP 200、`{"success":false,"errorCode":"API_KEY_INVALID","code":"API_KEY_INVALID","message":"API Key 不存在或已失效"}`：UAT 需单独的 UAT API Key，生产 Key 在 UAT 无效。`search`、`detail`、`port-call` 尚未用有效 UAT API Key 实测 |
| 自然语言验收 | [场景表](scenarios.md) 为预期，不代表已做宿主自动路由实测 |

复跑：在 Skill 目录执行 `python3 -B validation/test_cli.py -v`。测试用模拟响应，不发真实 HTTP 请求。真实联调前需在宿主环境配置 `JUSGO_SCHEDULE_UAT_TOKEN`（UAT API Key）。