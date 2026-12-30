# JusGo 船期连接配置（UAT）

配置保存在 [platform-connection.json](platform-connection.json)，不保存令牌。

| 配置 | 值 |
| --- | --- |
| 环境 | 仅 UAT |
| 网关 | `https://uat.jusda.cloud/api/` |
| `SCHEDULE_BASE` | `schedule-dynamic-management` |
| 服务基址 | `https://uat.jusda.cloud/api/schedule-dynamic-management` |
| 鉴权 | `Authorization: Bearer <UAT API Key>` |
| CLI 默认请求头 | 保留 `clientId: jus_go`；UAT 域名与路由已探测，尚未用有效 UAT Key 实测 |
| 内容协商 | `Accept: application/json`；发送 JSON 请求体时带 `Content-Type: application/json` |

URL 由公共网关、服务名和 [HTTP 合同](schedule/http-api.md) 中的操作路径拼接。CLI 只接受发行版确认的 UAT 服务地址，不接受任意 URL、不跟随重定向、不绕过 TLS 校验。只读取 UAT 令牌变量 `JUSGO_SCHEDULE_UAT_TOKEN`，不回退生产变量 `JUSGO_SCHEDULE_PROD_TOKEN`；配置方式见 [凭证说明](get-token.md)。

## 探测记录（2026-12-22）

- `uat.jusda.cloud` 可解析（183.56.160.148）；`POST /api/schedule-dynamic-management/schedule/search` 无令牌返回 HTTP 200、`{"success":false,"errorCode":"403","code":"403","message":"Token是空的!"}`，路由存在。
- 使用生产环境 API Key 请求返回 HTTP 200、`{"success":false,"errorCode":"API_KEY_INVALID","code":"API_KEY_INVALID","message":"API Key 不存在或已失效"}`：UAT 需单独的 UAT API Key，生产 Key 在 UAT 无效。CLI 已把 `API_KEY_INVALID` 映射为退出码 3（`UNAUTHORIZED`）。
- 尚未用有效 UAT API Key 完成真实查询联调；`search`、`detail`、`port-call` 均待实测。
