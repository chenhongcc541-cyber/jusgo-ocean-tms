# API Key 获取与使用（人工操作）

1. 安装整个 jusda-ichian-platform 文件夹后，人工登录准时达智链平台的生产环境（https://www.jusda.ai/）。
2. 进入「管理中心 → 开放平台管理 → API Key 管理」。
3. 创建新的 API Key，或选择本人有权使用的已有 API Key，复制密钥。
4. 打开安装目录 SKILL.md，找到唯一的 `JUSDA_ICHIAN_API_KEY=`，在等号后填写密钥并保存。不加引号或 Bearer 前缀。
5. 返回 Agent，提出业务需求，例如“使用准时达智链平台，查询我的海运订阅”。天眼五类业务使用宿主 HTTP 能力直接调用，共用该 Key，不需要独立天眼业务脚本或用户 token。

Agent 不自动操作网页获取、创建或复制 Key，无需用户把 Key 发到聊天。已配置 Key 直接使用；缺失时引导人工填写。可选使用宿主安全环境变量 JUSDA_ICHIAN_API_KEY，非空时优先于 SKILL.md。

公共网关和服务名配置见 [连接说明](platform-connection.md)。默认生产网关为 https://www.jusda.ai/api/，各服务仅保存服务名。切换到网关尚未配置的环境前应补齐该环境 gateway_base；切换环境由 Agent 更新公共配置的 environment，见 [HTTP 使用说明](sky-vigil/http-usage.md)。

Key 失效时人工更新同一配置项；403 先核对业务/环境权限，不直接当作过期。更换 Key 后清除旧身份与分页上下文；不自动重发结果未知的写入。

含真实 Key 的 SKILL.md 仅限本人本机使用，不直接分享或提交 Git；分发前清空配置值。
