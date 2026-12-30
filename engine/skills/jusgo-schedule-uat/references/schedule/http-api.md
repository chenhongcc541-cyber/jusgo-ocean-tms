# JusGo 船期 HTTP 合同

依据 JusGo 前端船期服务与船期服务源码的 `ScheduleController`、`ScheduleQueryInputDTO`、`ScheduleQueryService`、列表/详情输出 DTO 和 `PortCallQueryResult`。服务地址、凭证和请求头见 [连接配置](../platform-connection.md)。2026-12-22 已探测 UAT 网关与路由（无令牌返回 403「Token是空的!」），用生产 Key 调用返回 API_KEY_INVALID；需 UAT API Key，search/detail/port-call 尚未用有效令牌实测。

| 操作 | 方法与相对路径 | 响应 |
| --- | --- | --- |
| 分页搜索 | `POST /schedule/search?page=0&size=10` | Spring `Page<SchedulePageItemOutputDTO>` |
| 方案详情 | `GET /schedule/solution/{solutionCode}` | `ScheduleDetailOutputDTO`；从本地读取 |
| ID 详情 | `GET /schedule/{id}` | `ScheduleDetailOutputDTO`；Long ID，不是业务号码 |
| 查询挂靠港 | `GET /schedule/port-call/{mmsi}` | `PortCallQueryResult`；按 MMSI 查飞驼挂靠港记录 |

## 搜索

JSON body 直接传筛选对象，不包 `{data: ...}`；分页和排序放 URL。示例为非实时调用合同：

```json
{"polCode":"CNSHA","podCode":"USLAX","etd":"2027-01-05","weeksOut":"2","isTransit":"0","carrierCode":"MSK"}
```

| 字段 | 含义 |
| --- | --- |
| `polCode`, `podCode` | 港口五字码，CLI 要求两端齐全 |
| `etd`, `weeksOut` | 日期 `YYYY-MM-DD`；周数是字符串形式的 1–8；本地查询缺省使用服务端当天起 8 周 |
| `carrierCode` | 单一船司；服务端可能经主数据映射为飞驼代码，本地匹配船司代码或 SCAC |
| `isTransit` | 字符串 `"0"` 直达、`"1"` 中转，省略代表不加该筛选 |

源码 DTO 另有 `eta`、`routeCode`、`transitPortEn`、`vessel`、`transportMode`、`status`；本版不提供这些 CLI 参数，也不承诺其本地/回源过滤一致性。页码从 0 起，默认 10 条，后端最多 50 条；本地默认按 `etd` 升序。默认本地查询 `VALID` 状态，但不能将这一条件套到回源响应上。

本地有匹配时不回源；本地没有匹配且同时提供 ETD 与周数才尝试飞驼。首屏有结果时可能记录航线查询热度；回源有数据时可能异步缓存并在首屏发布航线查询消息。不直接调用飞驼接口。部分上游错误会由服务折叠成空页。

页对象包括 `content`、`totalElements`、`totalPages`、`number`、`size`、`last` 等。列表没有船期 Long ID；匹配后用 `solutionCode` 查详情。核心字段为 `solutionCode`、`scac`、`carriercd`、`vessel`、`voyage`、`polCode/podCode`、`polTimeZone/podTimeZone`、`staticEtd/staticEta`、`etd/eta`、`atd/ata`、`isTransit`、`transits`、`totalDuration`、`transitTime`、`status`、`updateTime`、`fetchedAt`。`totalDuration` 是预计航程天数，`transitTime` 是计划航程天数，不能互换。

## 详情与挂靠港

- 详情以 `id`、`solutionCode` 标识，船司字段为 `carrierCode`/`scac`，直达/中转字段为 `transit`。保留 `transits` 与 `shareCabins`、起运/目的港时间及时区和各 `*Cutoff` 字段。方案详情查询在本地找不到时可返回业务码 `500003`（船期不存在），不保证固定 HTTP 404。
- 挂靠港结果包含 `status`（上游 HTTP 状态）、`statusCode`、`message`、`content`。`20000` 表示上游返回数据，仍按实际 `content` 展示（实测 `content` 可能为 null，按空列表处理）；`20001` 表示无数据；其他状态为业务失败（异常可能为 `50001`）。字段含 `departurePortCode`、`arrivalPortCode`、港口名及 `departureTimeZone`/`arrivalTimeZone`，还有 `atPortArrival`、`atPortDeparture`、`atAnchorArrival`、`atAnchorDeparture`、`atBerthArrival`、`atBerthDeparture` 等。时区按实际格式标注，不猜整数时区的换算单位。

Spring 裸响应和网关 `{"success":true,"data":...}` 都需按业务结构校验。HTTP 或业务失败都不是空数据。`PUT /schedule/{id}/status/{status}`、`POST /schedule/sync/{polCode}/{podCode}`、`POST /schedule/sync/top50` 不在 CLI 调用范围内。
