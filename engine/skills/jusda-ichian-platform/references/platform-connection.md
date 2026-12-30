# 公共网关与服务配置

五类天眼业务统一读取主平台 `JUSDA_ICHIAN_API_KEY`，人工获取步骤见 [指南](get-api-key.md)。连接参数集中保存于 `platform-connection.json`，该文件不保存 Key。

## 公共配置

| 字段 | 当前配置与用途 |
| --- | --- |
| environment | uat；当前已切换到 UAT 环境，支持 dev/sit/uat/prod |
| api_key_header | Authorization，沿用原 juslink-api 的请求头结构 |
| api_key_prefix | `Bearer `，末尾保留空格 |
| environments.prod.gateway_base | `https://www.jusda.ai/api/`；默认生产网关 |
| environments.sit.gateway_base | `https://sit.jusda.ai/api/`；域名和 `/api/` 统一配置一次 |
| environments.uat.gateway_base | `https://uat.jusda.ai/api/`；当前使用的 UAT 网关（由本机配置补充） |
| environments.<环境>.gateway_base | DEV 暂空，使用前提供对应的公共网关地址 |

## 服务名

以下配置位于顶层 services，跨环境共用，只保存服务名，不包含域名或 `/api/`：

| 配置键 | 服务名 |
| --- | --- |
| VIGIL_BASE | sky-vigil-service |
| MASTER_BASE | master-data-management |
| EXPRESS_MASTER_BASE | juslink-common-biz-middle-master-data-management |
| MILESTONE_BASE | juslink-sccp-milestone |

Agent 使用宿主 HTTP 能力，URL 按 `公共 gateway_base + 服务名 + 操作相对路径` 拼接。网关末尾带或不带斜杠均可。例如海运列表：

```text
https://uat.jusda.ai/api/ + sky-vigil-service + /sea-subscription-record/page-search
```

切换环境时由 Agent 更新公共配置 environment，保留公共服务名和各环境网关设置，清除旧环境业务上下文。缺少网关/服务名时说明缺项并停止真实请求，不回退旧登录 token。

## 请求头

```text
Authorization: Bearer <由 JUSDA_ICHIAN_API_KEY 提供，不回显>
clientId: sky_vigil
Content-Type: application/json
Accept: application/json
Accept-Language: zh-CN
```

公共请求头继承旧 juslink-api。空运航司查询的 languageEq=zh_CN 是 JSON body 字段。可选 CARRIER_APP_ID/CARRIER_WORKSPACE_ID 仍按环境配置，用于海运 AI 船司识别，不影响普通订阅读取。

SIT 域名与网关前缀由用户提供，服务名和接口路径按原天眼合同迁入；此前 40 次 CLI 只读请求已验证 SIT 网关路由与 Key 鉴权；当前无脚本调用方式尚未单独重新联调。只使用 HTTPS，不跟随重定向转发 Key。不得把配置检查或 dry-run 成功当作真实连通。
