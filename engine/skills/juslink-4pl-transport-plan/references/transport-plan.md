# 运输计划接口与草稿格式

固定网关：`https://mpuat.jus-link.com/api/juslink-4pl-spm-app`。使用本机 4PL UAT 页面令牌、`clientId: juslink_4pl_spm_app`；YApi 登录会话仅用于查文档。

| 步骤 | API／计算 | 依据 |
| --- | --- | --- |
| 查可安排需求行 | `POST /logistics-demands/arrangeable/page-search?page=0&size=20`，`demandNoLike` 或 `demandCargoItemIdIn` | 4PL 页面配置与 `LogisticsDemandController` |
| 预览、提交前复核 | 按选择的行 ID 再查可安排范围，对照来源需求 ID 和数量 | `LogisticsDemandCargoItemDTO`，分配校验以服务端实时结果为准 |
| 保存为待确认 | `POST /logistics-plans`，固定 `confirmAfterSave: false` | [YApi 218707](https://apidoc.jusda.int/project/664/interface/api/218707)，`LogisticsPlanSaveInputDTO` 与 `LogisticsPlanSaveValidator` |

YApi 新建接口文档标记为未完成。安装包已作离线验证，真实 UAT 的部署和权限需通过试用确认。保存成功须返回 `planId`、`planNo`、`PENDING_CONFIRM`。计划在本次保存时即占用需求余量；正式确认由后续业务操作执行。

## 草稿字段

- 计划头：`planName` 可选；`transportModeCode`、`incotermCode`、`serviceModeCode`、`cargoTypeCode` 必填。`carrierMode` 为 `FULL_CHAIN` 或 `SEGMENT`，默认 `FULL_CHAIN`。
- `items`：每行填写 `sourceDemandId`、`sourceDemandItemId`、`quantity`。ID 从查询结果原样传入，数量可用十进制字符串保留精度。不同单位不要汇总。编辑时保留原计划明细 `itemId` 和运输段 `segmentId`；新增行或段不传这些 ID。
- `segments`：每段从 1 起连续填写 `segmentSeq`，以及 `lspCode`、`shipperCustomerCompanyCode`、`shipperAddress`、`consigneeCustomerCompanyCode`、`consigneeAddress`；两个地址对象各至少有 `addressDetail`。有可靠的国家、省、市、区编码等主数据时可随地址填写。新建全链路计划时可省略上述四个收发货字段；脚本从 `GET /logistics-demands/{id}` 读取已选货物行所属需求的公司和地址。只在来源值一致且可核实时补齐，并保留用户明确指定的值。预览和保存都读取来源，值变化会使原确认码失效。编辑计划及分段承运仍按实际段填写。
- 全链路承运只有一个运输段，在计划头填 `plannedDepartureTime`、`plannedArrivalTime`；分段承运在各段填 `transportModeCode` 和两项计划时间。时间用 Unix 毫秒；预览时按用户明确的时区显示，如仅给日期需落实所采用的时间口径。
- 海运段必填 `polCode`、`podCode`。`containerModeCode` 按租户和运式配置选择。可选配载：海运／空运使用 `containers`，每行含 `containerCategoryCode`、`containerSizeCode`、`containerQty`；其他运式用 `trucks`，每行含 `truckCategoryCode`、`truckSizeCode`、`truckQty`。

## 命令

下例以 Windows 为例，参数用实际值替换：

```powershell
py -3 -B -X utf8 scripts/transport_plan.py search --demand-no "<真实需求号>"
py -3 -B -X utf8 scripts/transport_plan.py preview "<本机草稿.json>"
py -3 -B -X utf8 scripts/transport_plan.py save "<同一份本机草稿.json>" --approval "<预览输出的确认码>"
```

`preview` 只查询，不占用余量；`save` 前再次复核可安排量。保存尝试会在草稿目录留下只含提示文本的本地标记，阻止同目录再次提交相同预览。该标记不是服务端幂等凭证；连接中断时，应先查 UAT 计划列表核对。
