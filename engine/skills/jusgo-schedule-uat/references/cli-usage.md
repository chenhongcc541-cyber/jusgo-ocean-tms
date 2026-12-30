# 船期 CLI 用法

解压后保留整个 `jusgo-schedule-uat/`。以下命令从该目录执行，样例参数只演示语法，不代表 UAT 环境有对应记录。无需向 Agent 提供凭证内容，配置方式见 [凭证说明](get-token.md)。

```bash
python3 scripts/jusgo-schedule --help
python3 scripts/jusgo-schedule search --pol CNSHA --pod USLAX --etd 2027-01-05 --weeks-out 2 --transit direct --page 0 --size 10
python3 scripts/jusgo-schedule detail --solution-code EXAMPLE-SOLUTION
python3 scripts/jusgo-schedule detail --id 9223372036854775806
python3 scripts/jusgo-schedule port-call --mmsi 123456789
```

- `search`：`--pol`、`--pod` 必填，接受五字码并转为大写。可选 `--etd YYYY-MM-DD`、`--weeks-out 1..8`、`--carrier 单一船公司代码`、`--transit direct|transit`、`--page`（默认 0）、`--size`（默认 10，范围 1–50）、`--sort etd,asc|etd,desc`。不传 `--transit` 即不加该筛选。排序参数映射到服务端；回源结果不承诺遵守自定义排序。
- `detail`：`--solution-code` 和 `--id` 二选一，不自动从一种标识切换成另一种。
- `port-call`：`--mmsi` 为 9 位数字字符串，不用 IMO 或船期 ID 替代。

成功时 stdout 输出一行 `{"success":true,"data":...}`，退出码为 0；合法空结果也为 0。失败时 stderr 输出脱敏的 JSON 错误；参数错误由参数解析器直接提示。不会自动重试。

| 退出码 | 含义 |
| --- | --- |
| `0` | 成功（含合法空结果） |
| `2` | 参数、连接配置或凭证缺失/格式错误 |
| `3` | HTTP 401/403 或识别到的等价业务鉴权错误 |
| `4` | 其他 HTTP/业务错误，包括详情未找到 |
| `5` | 网络异常、重定向、响应过大或响应结构不符 |

不要以退出码 0 或 `--help` 作为“已实际发船”“服务已联调”的依据；具体结果解读见 [业务指南](schedule/guide.md)。
