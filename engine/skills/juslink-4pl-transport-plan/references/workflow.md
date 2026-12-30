# UAT 运输需求与运输计划流程

从 Skill 目录执行。下面命令使用 Windows 前缀：`py -3 -B -X utf8 scripts/workflow.py`（macOS / Linux 改用 `python3 -B scripts/workflow.py`）。

| 场景 | 命令参数 | UAT 接口 |
| --- | --- | --- |
| 查需求池、安排状态计数 | `demand-list --number "<需求单号>"`、`demand-counts` | `POST /logistics-demands/page-search`、`POST /logistics-demands/arrangement-status-counts` |
| 查需求详情 | `demand-detail <需求ID>` | `GET /logistics-demands/{id}` |
| 生成测试需求草稿和预览 | `test-demand-preview` | 只读查询参考需求与 UAT 主数据 |
| 手工新增需求 | `demand-write "<需求草稿.json>"` | `POST /logistics-demands` |
| 编辑可编辑需求 | `demand-write "<需求草稿.json>" --id <需求ID>` | `PUT /logistics-demands/{id}` |
| 查计划列表及详情 | `plan-list --number "<计划单号>"`、`plan-detail <计划ID>` | `POST /logistics-plans/page-search`、`GET /logistics-plans/{id}` |
| 从上一张需求生成默认海运测试计划 | `test-plan-preview --demand-number "<上一张已创建的 UAT 需求单号>"` | 只读查询需求详情和可安排余量 |
| 查估价 | `quote "<估价条件.json>"` | `POST /logistics-estimate/calculate` |
| 编辑待确认计划 | `plan-edit "<计划草稿.json>" --id <计划ID>` | `PUT /logistics-plans/{id}` |
| 正式确认 / 撤销确认 / 取消 | `plan-action confirm <计划ID>`、`plan-action withdraw-confirm <计划ID>`、`plan-action cancel <计划ID>` | `POST /logistics-plans/{id}/confirm` / `withdraw-confirm` / `cancel` |
| 查操作日志 | `demand-logs <需求ID>`、`plan-logs <计划ID>` | `POST /business-operation-logs/operation-records/page` |

选货、预览新计划和保存新计划见 [transport-plan.md](transport-plan.md)，用 `scripts/transport_plan.py`。查询结果用真实数据展示。列表命令可以加 `--filters "<条件.json>"` 传对应接口条件和 `--page <页码>`。例如计划列表可按 `demandNoLike` 或 `statusIn` 筛选。

`test-plan-preview` 默认采用海运、整箱、FOB、全链路港到港，测试路线为上海港 `CNSHA` → 新加坡港 `SGSIN`，测试服务商为 `lsp_email_test`。计划发运默认北京时间次日零点，到达为发运次日与来源交期的较晚者。货物来自指定需求，逐行默认使用当前可安排余量，而不是原始数量；无可安排余量时不生成计划。收发货四项从需求带入。命令只写本机草稿并查询，`ready: true` 才可请用户核对确认。确认后用 `transport_plan.py save "<返回的 draftPath>" --approval "<返回的 approval>"`；如修改日期、服务商、航线、数量等，先重跑 `transport_plan.py preview`。保存会占用预览数量，默认不正式确认。

所有 `demand-write`、`plan-edit`、`plan-action` 首次执行只预览。用户明确同意后，对同一命令追加 `--approval "<确认码>"` 提交。保存尝试有本机标记；`plan-action` 可用 `--record-dir "<可写工作目录>"`，预览和提交使用同一个目录。操作结果未核实时先查 UAT，不要重试或另做一个确认码。整单覆盖接口不提供版本号条件；Skill 在写入前重新读取并对照预览对象，业务提交仍以服务端权限、状态和校验为准。

## 新增或编辑需求草稿

测试时可直接运行 `test-demand-preview`，不用先填写单号、单据类型、交期和货物行。默认使用新的 `UAT-TEST-…` 单号、`PO`、北京时间后天的交期、普通货物 `CAT_GNC`、1 行 `MAT-UAT-001` 测试货物（100 个 `PUT_PC`、整行毛重 50 kg）。若当前 UAT 账号可查到参考需求 `NICHOLE1229001`，从中带入收发货公司和详细地址；用 `--reference-number <单号>` 可指定其他已存在的测试单。`--overrides <JSON 路径>` 覆盖已明确的单头字段、收发货方、地址或 `items`（传完整货物行数组）；`--output <JSON 路径>` 可选，已有文件不会覆盖。

该命令只生成本机草稿、返回预览。若返回 `ready: true`，用户确认后使用返回的 `draftPath` 和 `approval` 执行 `demand-write`。若返回 `ready: false`，展示已有默认值及 `pending`，补齐后用同一草稿生成新的 `demand-write` 预览。`MANUAL` 是接入方式，不能作为 `documentType`。

- 单头必填：`demandNo`（租户内唯一，服务端去首尾空格并转大写）、`documentType`（单据类型编码）、`deliveryDate`（交期 Unix 毫秒）、`cargoTypeCode`、`shipperCustomerCompanyCode`、`shipperAddress`、`consigneeCustomerCompanyCode`、`consigneeAddress`。地址至少有 `addressDetail`。
- 可选：`customerReferenceNo`、`orderDate`（Unix 毫秒）、`tradeTypeCode`、`incotermCode`、`remark`。租户、货主归属由 UAT 当前身份决定，接入方式由服务端记录为手工新增。
- `items` 至少一行。每行必填 `lineNo`（单内唯一）、`cargoCode`、`cargoName`、`quantity`（大于零）、`unitCode`、`grossWeight`（整行 KG）。可选 `netWeight`（整行 KG）、`volume`（整行 M³）、`length`、`width`、`height`（单件 CM）、`originCountryCode`、`hsCode`、`model`、`specification`。编辑的旧行保留真实 `itemId` 和行号；未提交的行按服务端规则删除。

## 在聊天里查公司、地址和字典

下列参数用于 `scripts/master_data.py`，与运输计划使用同一 UAT 页面身份。请求固定指向 UAT `/api/master-data-management`，使用当前身份的租户范围。

| 要查什么 | 命令参数 | 主数据接口 |
| --- | --- | --- |
| 发货方公司 | `companies shipper --keyword "测试"` | `POST /open/tenants/me/customer-companies/page`，业务关系 `CONSIGNOR` |
| 收货方公司 | `companies consignee --keyword "测试"` | 同上，业务关系 `CONSIGNEE` |
| 所选公司地址 | `addresses "<查询结果的公司编码>"` | `POST /open/v2/address-books/tenants/me/standard-address-books/page`；加 `--common` 只查常用地址 |
| 货物类型 | `dictionary cargo-type --keyword "普货"` | `POST /tenants/me/cargo-types/page` |
| 包装单位 | `dictionary unit --keyword "个"` | `POST /tenants/me/packageunit-types/page` |

所有查询可以用 `--page` 翻页；省略 `--keyword` 浏览可用项。公司查询展示名称及编码，地址展示地址名称和详细地址，不需要用户自己去页面找编码。新建需求时，`shipperCustomerCompanyCode`、`consigneeCustomerCompanyCode` 可先填从聊天选定的公司全称或编码，`cargoTypeCode`、`unitCode` 可填名称或编码。Skill 在预览和提交前从 UAT 重新解析唯一匹配。若未提供地址对象，有唯一常用地址时带入该地址；没有常用地址且只有一条地址时带入该地址。有多个或没有可用地址时由用户在聊天中选定或提供本次地址。已提供的详细地址不被默认地址覆盖。

## 估价和选用

必填 `transportModeCode`、`serviceModeCode`、`cargoTypeCode`、`etd`（Unix 毫秒）、`origin`、`destination`（区域编码对象，使用真实 `countryCode`、`provinceCode`、`cityCode`）。按运输段填写适用的 `incotermCode`、`pol`、`pod`、`lspCodes`、`laneId`、`containerModeCode`、`chargeWeight`、`trucks`、`containers`、`cargoQtyTotal`、`volume`。用户选定报价后，可把对应结果中的 `selectedEstimate` 放入计划段提交；不得用计划详情中的旧 `estimateId` 冒充本次计算返回的 `estimateSourceId`。

## 状态与接口边界

保存新计划先进入待确认并占用余量；编辑待确认计划按差额增减占用。正式确认重新校验并锁定计划；撤销确认后可编辑且占用不释放；取消终止计划并全量释放占用。实际资格及更新结果以 UAT 接口返回为准。

依据：4PL `LogisticsDemandController`、`LogisticsPlanController`、`LogisticsEstimateController`、操作日志页面配置和物流需求／计划的领域校验。页面侧还将生成执行订单、关闭执行计划标记为待后端接口接入，本版本没有可用接口可代为执行。来源系统自动接入不等同于手工新增；需求池可查询已接入数据。
