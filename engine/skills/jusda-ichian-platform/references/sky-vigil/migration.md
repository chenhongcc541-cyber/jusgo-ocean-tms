# 天眼模块迁移说明

主入口为 jusda-ichian-platform。按用户最新要求，天眼恢复原 juslink-api 的无脚本方式，Agent 按业务指南和 HTTP 合同使用宿主已有 HTTP 能力直接请求。

- 五类业务、接口路径、DTO、筛选、分页、状态、时区、Long 精度及事务授权边界保留。
- 共享 JUSDA_ICHIAN_API_KEY 和公共网关配置保留，Key 仍由用户人工从网页获取并填写。
- 移除天眼专用 sky-vigil.py、操作注册表和 CLI 说明；不要求安装 Python 作为天眼固定运行时。
- 原平台 scripts/tracking_example.py 保持不变，仍只是演示；其他平台入口脚本不在本次调整范围。
- 环境切换由 Agent 修改公共 JSON 的 environment。域名与 /api/ 只在当前环境 gateway_base 配置，各服务仅保存服务名。
- 通过 [HTTP 使用说明](http-usage.md) 加载对应业务指南和接口合同。宿主需支持 HTTP、配置读取和 Long 无损处理；只有聊天而无执行能力的宿主不能直接完成查询。

本次检查文件引用、业务路由保留、配置与凭证保留、原平台示例脚本完整性及无 Key 分享包。此前 CLI 的 40 次只读测试属于已完成的接口验证；本次未额外发送真实请求，不将旧测试表述为新调用方式的完整验收。

安装时放置整个 jusda-ichian-platform 目录。全局已安装版本同步更新；普通分发包不含 Key，接收方按 [平台指南](../get-api-key.md) 人工填写。包含旧 CLI 的历史验证资料仅作历史依据，不再按其中命令执行。
