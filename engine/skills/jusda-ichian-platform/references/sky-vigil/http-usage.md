# 天眼 HTTP 调用说明

天眼模块恢复原 juslink-api 的调用方式：Agent 阅读业务指南和 HTTP 合同，使用宿主已有的 HTTP 能力直接请求。包内不提供 sky-vigil 业务脚本，也不要求固定的 Python 环境、后端或 MCP server。宿主必须能够读取本地配置、发送带请求头的 HTTPS 请求，并无损处理业务 ID；不具备执行能力时如实说明，不能假装已调用。

## 配置与 URL

1. 读取主 SKILL.md 的唯一 `JUSDA_ICHIAN_API_KEY=` 配置，非空环境变量同名值优先。Key 由用户人工按 [指南](../get-api-key.md) 获取，不自动登录网页取 Key，不索要旧天眼用户 token。
2. 读取 [公共连接配置](../platform-connection.json)。使用 environment 选定当前环境及其 gateway_base；从顶层 services 读取服务名。
3. 请求 URL 为 `gateway_base.rstrip('/') + '/' + 服务名 + 操作相对路径`，再按合同附查询参数。域名和 `/api/` 只配置在公共网关中，不重复加入服务名。

| 逻辑基址 | services 键 | 用途 |
| --- | --- | --- |
| VIGIL_BASE / SEA_BASE / SEA | VIGIL_BASE | 五类业务、海运 GPS、分享、识别 |
| MASTER_BASE / MASTER | MASTER_BASE | 海运船公司、空运航司主数据 |
| EXPRESS_MASTER_BASE | EXPRESS_MASTER_BASE | 快递公司主数据 |
| MILESTONE_BASE / MILESTONE | MILESTONE_BASE | 节点和异常字典 |

生产环境海运列表示例（不包含凭证，也不是实时结果）：

```http
POST https://www.jusda.ai/api/sky-vigil-service/sea-subscription-record/page-search?page=0&size=20
Content-Type: application/json
clientId: sky_vigil
Accept: application/json
Accept-Language: zh-CN

{}
```

认证头按 api_key_header 与 api_key_prefix 组装，当前为 `Authorization: Bearer <JUSDA_ICHIAN_API_KEY 的实际值>`。通过宿主可用的安全凭证机制读取并发送，不在回复、日志或命令行参数中回显。只向已配置的可信 HTTPS 网关发送，不跟随重定向转发 Key。

## 参数与响应

- 只调用各模块 HTTP 合同中的用户业务接口；按公共规则和指南选择 DTO，不把 `{data: ...}` 作为 HTTP 外层。
- 搜索默认 page=0、size=20；快递、中国关务、美国关务按页面口径默认 sort=audit.createdTime,desc。后续翻页保留全部筛选与排序。统计移除 quickFilterIn，不附分页。
- Long ID 保持完整十进制数字。不要使用 JavaScript JSON.parse 将大整数解析成 Number；使用宿主无损 JSON 能力或原始响应处理。POST Long 字段及数组保留无损 JSON 数字 token，不擅自改成字符串。宿主不能保证精度时停止 ID 相关请求并说明限制，不强制安装 Python。
- 同时检查 HTTP 状态与业务 success；嵌套封装先确认成功再解包，裸 DTO/数组也按实际结构解释。HTTP200 + success=false 是失败，空结果不自动新增。
- 根据各指南保留全部事件、时区与实际/预计区别。采集缓存 result=null 不等于失败，预测航迹为空不编造位置。
- 新增、重订阅、删除、更新 Booking、创建分享需该笔事务明确授权。分享 GET 仍是写操作；写入结果未知时先只读回查，不自动重发。不调用 update/fetch、批量调度或回调。

## 切换环境

用户说“切到 UAT”时，仅更新 platform-connection.json 的 environment 为 uat，保留服务名、Key 和各环境配置；清除旧环境候选、已核实 ID 和分页上下文。切换本身不发业务请求。若目标 gateway_base 为空，先完成切换，再提示补齐真实网关；使用目标环境配置的网关。变更 Key 或不能确认同账号同租户时，也清除旧业务身份与结果。

## 配置检查与测试

由 Agent 检查 Key 是否已填写、当前环境 gateway_base 是否为可信 HTTPS 地址、services 是否仅为服务名、认证头和前缀是否完整。只报告配置状态，不显示 Key，也不把配置完备当作真实连接成功。需要连接测试时，按用户任务调用已有订阅的只读列表并同时确认 HTTP 与业务成功。

此前通过 CLI 完成的 40 次 SIT 只读请求验证了同一网关、Key、请求头与接口路径；它们不代表当前宿主 HTTP 执行方式已经重新联调。删除封装不改变业务协议，后续真实调用仍按上述合同验证。
