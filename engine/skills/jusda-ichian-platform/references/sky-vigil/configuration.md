# 天眼环境与统一认证

天眼使用宿主 HTTP 能力直接调用，共用主平台 `JUSDA_ICHIAN_API_KEY`；不依赖天眼业务脚本，不读取旧 configuration.local.md 或独立用户 token。

- 人工获取和填写 Key：[平台指南](../get-api-key.md)。
- 公共网关、服务名和认证头：[连接说明](../platform-connection.md) 与 [JSON 配置](../platform-connection.json)。
- 调用与环境切换：[HTTP 使用说明](http-usage.md)。

当前环境由公共配置的 environment 指定，默认 prod。切换到 dev/sit/uat/prod 时直接修改该字段，保留其他配置，并清除旧环境候选、已核实 ID 及分页上下文；不自动发业务请求。目标 gateway_base 缺失时提示补齐，不回退其他环境。Key 或账号/租户变化也使旧业务身份和结果失效。

公共 gateway_base 含域名与 /api/；顶层 services 仅保存各服务名。快递主数据使用独立服务名。所有天眼业务共用平台 Key，目标环境是否获授权由服务端确认。

认证头当前为 Authorization: Bearer <平台 Key>，并附 clientId=sky_vigil、Content-Type=application/json、Accept=application/json、Accept-Language=zh-CN。空运中文航司主数据查询的 languageEq=zh_CN 为 JSON body 字段，不是请求头。

401 或明确 Key 无效：停止并提示人工核对；403：说明权限不足；HTTP200 + success=false：按业务失败处理。网络错误不自动换环境或旧 token；写入超时先只读回查，不盲目重发。不把 Key 当 JWT 解析来判断有效性。
