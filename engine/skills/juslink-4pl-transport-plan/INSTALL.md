# 安装 4PL UAT 运输计划 Skill

把包内 `juslink-4pl-transport-plan/` 完整解压到 WorkBuddy 或 Cursor 已配置的技能目录，保留 `SKILL.md`、`scripts/`、`references/` 和 `tests/`。需要 Python 3.9 或更高版本，无需安装第三方库。

已安装上一版时，用本包的 `juslink-4pl-transport-plan/` 替换原 Skill。从 v5 起固定连接 UAT；v2 至 v4 连接 SIT。新版提供 `scripts/master_data.py`，可在聊天里查询 UAT 公司的名称和编码、地址、货物类型及计量单位。

在已安装的 Skill 目录运行：

```powershell
py -3 -B -X utf8 scripts/transport_plan.py post-install
```

macOS / Linux：`python3 -B scripts/transport_plan.py post-install`。Windows 没有 `py` 时，可用 `python -B -X utf8`。仅复制文件不会触发自检；需要执行命令后查看实际结果。自检不联网，不显示测试样单或令牌。

Windows 桌面可以在 AI 工具中说「配置 4PL UAT 运输计划授权」，或将上述命令的 `post-install` 换成 `authorize`。在本机掩码弹窗输入页面侧 UAT 令牌，不带 `Bearer`。运输计划使用独立 Windows 凭据 `JusLink/4PL/UAT/TransportPlanCLI`；本机未配置该凭据时读取进程环境变量 `JUSLINK_4PL_UAT_TOKEN`。在其他系统请从本机安全环境将该变量传给 AI 工具进程。

如果没有弹窗，从 **Windows 桌面**打开 PowerShell，在已安装的 Skill 目录运行下列命令。看到输入提示后粘贴令牌并按 Enter；字符不会显示，设置仍保存到同一 Windows 凭据项。此命令须在本机交互式终端手动执行，不要在 AI 聊天或后台执行器中输入令牌。

```powershell
py -3 -B -X utf8 scripts/transport_plan.py authorize --terminal
```

有令牌仅代表本机已配置，真实查询及写入权限由 UAT 业务接口判断。安装后可先说：「在 UAT 默认生成一份测试运输需求，直接给我看预览，不要提交。」需求保存后再说：「用上一张需求生成默认海运测试计划，先预览。」默认海运、整箱、FOB，使用上一张已创建需求的可安排货物。
