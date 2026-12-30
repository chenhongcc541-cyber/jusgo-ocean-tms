# 订舱协同 CLI 凭证配置（UAT）

1. 通过组织批准的 JusGo UAT 凭证渠道获取 UAT 环境 Bearer 令牌（准时达智链平台 UAT 开放平台 API Key，`sk-` 前缀；生产 API Key 在 UAT 无效）。不提供自行抓取或生成令牌的流程；不确定时联系 JusGo 管理员或测试负责人。
2. 使用宿主安全凭证机制，将 **UAT 令牌原值** 注入 CLI 进程的环境变量 `JUSGO_BOOKING_UAT_TOKEN`。不带 `Bearer ` 前缀，不作为命令行参数，不放进 `SKILL.md` 或连接配置。不得把生产令牌或船期令牌（`JUSGO_SCHEDULE_PROD_TOKEN`、`JUSGO_SCHEDULE_UAT_TOKEN`）复制到该变量，CLI 也不会读取它们。
3. 按 [CLI 用法](cli-usage.md) 执行查询。`--help` 不读取凭证，也不能证明服务连通。缺少令牌时本地停止，不发请求。

不要在聊天中发令牌，不把令牌放入 Git、日志或发行包。HTTP 401/403 或 `API_KEY_INVALID` 提示通过原渠道核对 UAT 令牌；不直接判为过期。更换令牌或无法确认仍属同一账号、租户时，清除旧候选、已核实 ID 与分页上下文。
