# 船期 CLI 凭证配置（UAT）

1. 获取 UAT 环境可用的准时达智链平台 API Key（`sk-` 前缀，在 UAT/测试环境「管理中心 → 开放平台管理 → API Key 管理」选择本人有权使用的 Key；签发入口以 UAT 平台实际为准）。2026-12-22 实测：生产环境的 API Key 在 UAT 返回 `API_KEY_INVALID`，不能混用；不确定时联系 JusGo 管理员。
2. 使用宿主安全凭证机制，将 **UAT API Key 原值**注入 CLI 进程的环境变量 `JUSGO_SCHEDULE_UAT_TOKEN`。不带 `Bearer ` 前缀，不作为命令行参数，不放进 `SKILL.md` 或连接配置。CLI 不读取生产变量 `JUSGO_SCHEDULE_PROD_TOKEN`。
3. 按 [CLI 用法](cli-usage.md) 执行查询。`--help` 不读取凭证，也不能证明服务连通。缺少令牌时本地停止，不发请求。

不要在聊天中发令牌，不把令牌放入 Git、日志或发行包。HTTP 401 或业务 `API_KEY_INVALID` 提示通过原渠道核对 UAT API Key；HTTP 403 提示核对环境和业务权限，不直接判为过期。更换令牌或无法确认仍属同一账号、租户时，清除旧候选、已核实 ID 与分页上下文。该配置不使用天眼的 API Key。
