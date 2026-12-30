"""UAT demand management and transport-plan lifecycle operations."""

import argparse
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from decimal import Decimal, InvalidOperation
from pathlib import Path

import transport_plan as plan
from master_data import all_pages, page, resolve_demand_fields


DEMANDS = "/logistics-demands"
PLANS = plan.CREATE
TEST_DEMAND_REFERENCE = "NICHOLE1229001"
BUSINESS_TIMEZONE = timezone(timedelta(hours=8))
ACTIONS = {
    "confirm": (("PENDING_CONFIRM",), "CONFIRMED", "复核占用并锁定计划，保留现有占用。"),
    "withdraw-confirm": (("CONFIRMED",), "PENDING_CONFIRM", "解锁计划，保留现有占用。"),
    "cancel": (("PENDING_CONFIRM", "CONFIRMED"), "CANCELLED", "终止计划并释放现有占用。"),
}


def draft_demand(path, editing, token):
    data = plan.read_json(path)
    plan.check_keys(data, "demandNo documentType deliveryDate customerReferenceNo orderDate tradeTypeCode "
                    "incotermCode cargoTypeCode remark shipperCustomerCompanyCode shipperAddress "
                    "consigneeCustomerCompanyCode consigneeAddress items", "运输需求")
    plan.required_text(data, "demandNo documentType cargoTypeCode", "")
    data["demandNo"] = data["demandNo"].strip().upper()
    plan.required_text(data, "shipperCustomerCompanyCode consigneeCustomerCompanyCode", "")
    for field in ("deliveryDate", "orderDate"):
        if field == "deliveryDate" or field in data:
            value = data.get(field)
            if type(value) is not int or not 0 < value <= 253402300799999:
                raise plan.PlanError(f"{field} 须为 Unix 毫秒。")
    items = data.get("items")
    if not isinstance(items, list) or not items:
        raise plan.PlanError("至少填写一条货物行。")
    line_numbers = set()
    for index, item in enumerate(items):
        field = f"items[{index}]."
        plan.check_keys(item, "lineNo cargoCode cargoName quantity unitCode grossWeight netWeight volume "
                        "length width height originCountryCode hsCode model specification"
                        + (" itemId" if editing else ""), field[:-1])
        plan.required_text(item, "lineNo cargoCode cargoName unitCode", field)
        item["lineNo"] = item["lineNo"].strip()
        if item["lineNo"] in line_numbers:
            raise plan.PlanError(f"需求内货物行号重复：{item['lineNo']}。")
        line_numbers.add(item["lineNo"])
        if "itemId" in item:
            item["itemId"] = plan.identifier(item["itemId"], field + "itemId")
        item["quantity"] = format(plan.quantity(item.get("quantity"), field + "quantity"), "f")
        for name in ("grossWeight", "netWeight", "volume", "length", "width", "height"):
            if name == "grossWeight" or name in item:
                try:
                    value = Decimal(str(item.get(name)))
                    if not value.is_finite() or value < 0 or abs(value.adjusted()) > 100:
                        raise InvalidOperation
                except (InvalidOperation, ValueError):
                    raise plan.PlanError(f"{field}{name} 须为非负数。") from None
                item[name] = str(value)
    master_data = None if editing else resolve_demand_fields(data, token)
    plan.check_parties(data, "")
    return plan.json_values(data), master_data


def detail(endpoint, entity_id, token):
    result = plan.send(f"{endpoint}/{entity_id}", None, token, method="GET")
    if plan.identifier(result.get("id"), "UAT 返回的单据 ID") != entity_id:
        raise plan.PlanError("UAT 返回的单据与请求 ID 不一致。")
    return result


def review(context, directory, approval, token):
    if approval is None:
        nonce = uuid4().hex
        fingerprint = plan.digest([nonce, context], token)
        return {"environment": "UAT", **context, "approval": f"{nonce}.{fingerprint}"}
    if not re.fullmatch(r"[0-9a-f]{32}\.[0-9a-f]{64}", approval):
        raise plan.PlanError("确认码格式不匹配，请重新预览。")
    nonce, fingerprint = approval.split(".")
    if fingerprint != plan.digest([nonce, context], token):
        raise plan.PlanError("单据或拟提交内容已变化。请重新预览，并重新取得用户明确同意。")
    plan.claim_attempt(directory, fingerprint)
    return None


def check_existing_ids(draft, current, field, id_field):
    rows = current.get(field)
    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
        raise plan.PlanError(f"单据详情缺少 {field}，不能执行整单覆盖。")
    available = {plan.identifier(row.get(id_field), id_field) for row in rows}
    retained = [row[id_field] for row in draft[field] if id_field in row]
    if len(retained) != len(set(retained)) or set(retained) - available:
        raise plan.PlanError(f"{field} 中含重复或非当前单据的 ID。")


def demand_save(path, entity_id, approval, token):
    draft, master_data = draft_demand(path, editing=entity_id is not None, token=token)
    endpoint = DEMANDS
    context = {"action": "新增运输需求", "payload": draft}
    if master_data is not None:
        context["masterData"] = master_data
    if entity_id is not None:
        context["action"] = "编辑运输需求（整单覆盖）"
        endpoint += f"/{entity_id}"
        current = detail(DEMANDS, entity_id, token)
        if current.get("editable") is not True:
            raise plan.PlanError("当前运输需求不可编辑，请核对来源方式和占用情况。")
        check_existing_ids(draft, current, "items", "itemId")
        context["current"] = current
    preview = review(context, path.parent, approval, token)
    if preview is not None:
        return preview
    result = plan.send(endpoint, draft, token, method="POST" if entity_id is None else "PUT",
                       writing=True, result_type=(int, str))
    try:
        saved_id = plan.identifier(result, "需求 ID")
    except plan.PlanError:
        raise plan.PlanError("保存后未取得有效需求 ID。请到 UAT 需求池按需求单号核对，勿重复提交。") from None
    if entity_id is not None and saved_id != entity_id:
        raise plan.PlanError("保存返回的需求 ID 与请求不一致。请到 UAT 需求池核对，勿重复提交。")
    return {"demandId": saved_id, "demandNo": draft["demandNo"]}


def demand_by_number(number, token):
    candidates = all_pages(lambda page_number: page(
        DEMANDS + "/page-search", {"demandNoLike": number}, token, page_number, master_data=False,
    ))
    for candidate in candidates:
        if candidate.get("demandNo") == number:
            source = detail(DEMANDS, plan.identifier(candidate.get("id"), "需求 ID"), token)
            if source.get("demandNo") != number:
                raise plan.PlanError("UAT 返回的详情不是所选运输需求。")
            return source
    raise plan.PlanError(f"UAT 未找到运输需求 {number}。")


def fill_test_demand_parties(draft, reference_number, token):
    source = demand_by_number(reference_number, token)
    for role in ("shipper", "consignee"):
        company_key = role + "CustomerCompanyCode"
        address_key = role + "Address"
        source_company = source.get(company_key)
        if not source_company:
            continue
        draft.setdefault(company_key, source_company)
        source_address = source.get(address_key)
        if (draft[company_key] == source_company and address_key not in draft
                and isinstance(source_address, dict) and source_address.get("addressDetail")):
            address_fields = ("addressDetail", "countryCode", "provinceCode", "cityCode", "districtCode")
            draft[address_key] = {key: source_address[key] for key in address_fields if source_address.get(key)}


def write_test_draft(draft, output_path, filename_suffix):
    path = (output_path or Path(f"{uuid4().hex[:12]}.{filename_suffix}.json")).resolve()
    try:
        with path.open("x", encoding="utf-8") as output:
            json.dump(draft, output, ensure_ascii=False, indent=2)
    except FileExistsError:
        raise plan.PlanError("目标草稿已存在，请选一个新的草稿路径。") from None
    except OSError:
        raise plan.PlanError("无法保存本机草稿，请指定可写的输出路径。") from None
    return path


def test_demand_preview(reference_number, overrides_path=None, output_path=None):
    now = datetime.now(BUSINESS_TIMEZONE)
    due = (now + timedelta(days=2)).replace(hour=0, minute=0, second=0, microsecond=0)
    draft = {
        "demandNo": f"UAT-TEST-{now:%Y%m%d}-{uuid4().hex[:8].upper()}",
        "documentType": "PO",
        "deliveryDate": int(due.timestamp() * 1000),
        "cargoTypeCode": "CAT_GNC",
        "items": [{"lineNo": "1", "cargoCode": "MAT-UAT-001", "cargoName": "UAT测试货物",
                   "quantity": "100", "unitCode": "PUT_PC", "grossWeight": "50"}],
    }
    if overrides_path is not None:
        overrides = plan.read_json(overrides_path)
        if not isinstance(overrides, dict):
            raise plan.PlanError("草稿覆盖内容须为 JSON 对象。")
        draft.update(overrides)

    reference_number = reference_number.strip().upper()
    if not reference_number:
        raise plan.PlanError("参考需求单号不能为空。")
    notes = []
    token = None
    reference_used = False
    try:
        token = plan.local_token()
        keys = {"shipperCustomerCompanyCode", "shipperAddress", "consigneeCustomerCompanyCode", "consigneeAddress"}
        if keys - draft.keys():
            fill_test_demand_parties(draft, reference_number, token)
            reference_used = True
    except plan.PlanError as error:
        notes.append(str(error))

    draft = plan.json_values(draft)
    path = write_test_draft(draft, output_path, "uat-test-demand")

    common = {"draftPath": str(path), "testData": True, "referenceDemandNo": reference_number if reference_used else None}
    if token:
        try:
            preview = demand_save(path, None, None, token)
            return {**common, "ready": True, **preview}
        except plan.PlanError as error:
            if str(error) not in notes:
                notes.append(str(error))
    return {**common, "environment": "UAT", "action": "测试运输需求草稿", "ready": False,
            "payload": draft, "pending": notes}


def test_plan_preview(demand_number, output_path=None):
    token = plan.local_token()
    demand_number = demand_number.strip().upper()
    if not demand_number:
        raise plan.PlanError("请提供刚创建的 UAT 运输需求单号。")
    source = demand_by_number(demand_number, token)
    source_id = plan.identifier(source.get("id"), "需求 ID")
    source_items = source.get("items")
    if not isinstance(source_items, list) or not source_items:
        raise plan.PlanError("这张 UAT 需求没有可用于生成计划的货物行。")

    # Use the same arrangeable query as plan preview/save, not the original ordered quantity.
    item_ids = [plan.identifier(item.get("itemId"), "需求行 ID") for item in source_items]
    items = []
    for start in range(0, len(item_ids), 20):
        batch = item_ids[start:start + 20]
        result = plan.send(plan.ARRANGEABLE + "?page=0&size=20",
                           {"demandCargoItemIdIn": batch}, token)
        for row in plan.get_rows(result):
            if row["sourceDemandId"] == source_id and row["sourceDemandItemId"] in batch:
                items.append({"sourceDemandId": source_id, "sourceDemandItemId": row["sourceDemandItemId"],
                              "quantity": str(plan.quantity(row["available"], "可安排余量"))})
    if not items:
        raise plan.PlanError("这张 UAT 需求当前没有可安排余量，未生成测试计划。")

    tomorrow = (datetime.now(BUSINESS_TIMEZONE) + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    departure = int(tomorrow.timestamp() * 1000)
    delivery = source.get("deliveryDate")
    arrival = max(departure + 86_400_000, delivery if type(delivery) is int else 0)
    draft = {
        "planName": f"{demand_number}-海运测试", "carrierMode": "FULL_CHAIN",
        "transportModeCode": "TPM_SEA", "incotermCode": "INT_FOB", "serviceModeCode": "SEL_P2P",
        "cargoTypeCode": source.get("cargoTypeCode"), "plannedDepartureTime": departure, "plannedArrivalTime": arrival,
        "items": items,
        "segments": [{"segmentSeq": 1, "polCode": "CNSHA", "podCode": "SGSIN",
                      "containerModeCode": "CTM_FCL", "lspCode": "lsp_email_test"}],
    }
    path = write_test_draft(draft, output_path, "uat-test-plan")
    context = {"environment": "UAT", "action": "新建海运测试计划", "testData": True,
               "draftPath": str(path), "sourceDemandNo": demand_number}
    try:
        payload = plan.read_draft(path, token=token)
        selected = plan.check_availability(payload, token)
    except plan.PlanError as error:
        return {**context, "ready": False, "payload": draft, "pending": [str(error)]}
    return {**context, "ready": True, "expectedStatus": "待确认", "payload": payload,
            "selectedRows": selected, "approval": plan.digest(payload, token)}


def plan_edit(path, entity_id, approval, token):
    draft = plan.read_draft(path, editing=True)
    current = detail(PLANS, entity_id, token)
    if current.get("status") != "PENDING_CONFIRM":
        raise plan.PlanError("仅待确认计划可编辑。")
    check_existing_ids(draft, current, "items", "itemId")
    check_existing_ids(draft, current, "segments", "segmentId")
    context = {
        "action": "编辑待确认计划（整单覆盖）",
        "current": current,
        "payload": draft,
        "effect": "按修改后的货物行和数量重新计算占用；未提交的行、运输段、选用报价不会保留。",
    }
    rows = plan.check_availability(draft, token, entity_id)
    preview = review(context, path.parent, approval, token)
    if preview is not None:
        return {**preview, "selectedRows": rows}
    result = plan.saved_plan(plan.send(f"{PLANS}/{entity_id}", draft, token, method="PUT", writing=True))
    if str(result["planId"]) != entity_id:
        raise plan.PlanError("保存返回的计划 ID 与请求不一致，请到 UAT 计划列表核对，勿重复提交。")
    return result


def action(name, entity_id, approval, token, directory):
    current = detail(PLANS, entity_id, token)
    allowed, expected, effect = ACTIONS[name]
    if current.get("status") not in allowed:
        raise plan.PlanError(f"当前计划状态 {current.get('status')} 不允许执行此操作。")
    preview = review({"action": name, "current": current, "expectedStatus": expected, "effect": effect},
                     directory, approval, token)
    if preview is not None:
        return preview
    plan.send(f"{PLANS}/{entity_id}/{name}", None, token, writing=True, result_type=type(None))
    try:
        updated = detail(PLANS, entity_id, token)
    except plan.PlanError:
        raise plan.PlanError("操作已提交，但无法复查结果。请到 UAT 计划列表核对，勿重复提交。") from None
    if updated.get("status") != expected:
        raise plan.PlanError("操作后的状态未能核实，请到 UAT 计划列表核对，勿重复提交。")
    return {"planId": entity_id, "planNo": updated.get("planNo"), "status": expected}


def quote(path, token):
    payload = plan.read_json(path)
    plan.check_keys(payload, "transportModeCode serviceModeCode cargoTypeCode origin destination etd "
                    "incotermCode pol pod lspCodes laneId containerModeCode chargeWeight trucks "
                    "containers cargoQtyTotal volume", "估价")
    plan.required_text(payload, "transportModeCode serviceModeCode cargoTypeCode", "估价.")
    if type(payload.get("etd")) is not int or not all(isinstance(payload.get(key), dict) and payload[key]
                                                     for key in ("origin", "destination")):
        raise plan.PlanError("估价须填写发运时间（Unix 毫秒）及始发、目的地址。")
    quotations = plan.send("/logistics-estimate/calculate", plan.json_values(payload), token, result_type=list)
    for row in quotations:
        if not isinstance(row, dict) or not row.get("estimateSourceId") or not row.get("estimateNo"):
            continue
        snapshot_fields = ("estimateSourceId", "estimateNo", "laneId", "lspCode", "transportMode",
                           "minTransitTime", "maxTransitTime")
        row["selectedEstimate"] = {key: row[key] for key in snapshot_fields if row.get(key) is not None}
        row["selectedEstimate"]["estimateGroups"] = [
            {"estimateGroup": group.get("estimateGroup"), "chargeItems": [
                {key: fee[key] for key in ("chargeItemCode", "amountIncludeTax", "totalAmountIncludeTax",
                                          "totalAmountExcludeTax", "currencyCode", "taxRate", "unitCode",
                                          "lspCode", "estimateGroup", "remark") if fee.get(key) is not None}
                for fee in (group.get("estimateItemList") or [])
            ]} for group in (row.get("estimateGroup") or [])
        ]
    return quotations


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="4PL UAT 运输需求及运输计划全流程")
    commands = parser.add_subparsers(dest="command", required=True)
    command = commands.add_parser("test-demand-preview", help="生成 UAT 测试运输需求默认草稿并预览")
    command.add_argument("--reference-number", default=TEST_DEMAND_REFERENCE)
    command.add_argument("--overrides", type=Path)
    command.add_argument("--output", type=Path)
    command = commands.add_parser("test-plan-preview", help="用上一张 UAT 运输需求生成海运测试计划预览")
    command.add_argument("--demand-number", required=True)
    command.add_argument("--output", type=Path)
    for name in ("demand-list", "plan-list", "demand-counts"):
        command = commands.add_parser(name)
        command.add_argument("--number")
        command.add_argument("--page", type=int, default=1)
        command.add_argument("--filters", type=Path, help="可选查询条件 JSON")
    for name in ("demand-detail", "plan-detail"):
        commands.add_parser(name).add_argument("id")
    for name in ("demand-logs", "plan-logs"):
        command = commands.add_parser(name)
        command.add_argument("id")
        command.add_argument("--page", type=int, default=1)
    for name in ("demand-write", "plan-edit"):
        command = commands.add_parser(name)
        command.add_argument("draft", type=Path)
        command.add_argument("--id", required=name == "plan-edit")
        command.add_argument("--approval")
    command = commands.add_parser("plan-action")
    command.add_argument("action", choices=ACTIONS)
    command.add_argument("id")
    command.add_argument("--approval")
    command.add_argument("--record-dir", type=Path, default=Path.cwd())
    commands.add_parser("quote").add_argument("draft", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "test-demand-preview":
            output = test_demand_preview(args.reference_number, args.overrides, args.output)
            print(json.dumps(output, ensure_ascii=False, indent=2, default=str))
            return 0
        if args.command == "test-plan-preview":
            output = test_plan_preview(args.demand_number, args.output)
            print(json.dumps(output, ensure_ascii=False, indent=2, default=str))
            return 0
        token = plan.local_token()
        entity_id = getattr(args, "id", None)
        if entity_id is not None:
            entity_id = plan.identifier(entity_id, "单据 ID")
        endpoint = DEMANDS if args.command.startswith("demand-") else PLANS
        if args.command.endswith("-list") or args.command == "demand-counts":
            if args.page < 1:
                raise plan.PlanError("页码必须大于 0。")
            filters = plan.read_json(args.filters) if args.filters else {}
            if not isinstance(filters, dict):
                raise plan.PlanError("查询条件须是 JSON 对象。")
            if args.number:
                filters["demandNoLike" if endpoint == DEMANDS else "planNoLike"] = args.number
            suffix = ("/arrangement-status-counts" if args.command == "demand-counts"
                      else f"/page-search?page={args.page - 1}&size=20")
            output = plan.send(endpoint + suffix, plan.json_values(filters), token)
        elif args.command.endswith("-detail"):
            output = detail(endpoint, entity_id, token)
        elif args.command.endswith("-logs"):
            if args.page < 1:
                raise plan.PlanError("页码必须大于 0。")
            business_type = "LOGISTICS_DEMAND" if endpoint == DEMANDS else "LOGISTICS_PLAN"
            output = plan.send(f"/business-operation-logs/operation-records/page?page={args.page - 1}&size=20",
                               {"businessTypeIn": [business_type], "entityIdIn": [entity_id]}, token)
        elif args.command == "demand-write":
            output = demand_save(args.draft.resolve(), entity_id, args.approval, token)
        elif args.command == "plan-edit":
            output = plan_edit(args.draft.resolve(), entity_id, args.approval, token)
        elif args.command == "plan-action":
            output = action(args.action, entity_id, args.approval, token, args.record_dir.resolve())
        else:
            output = quote(args.draft, token)
        print(json.dumps(output, ensure_ascii=False, indent=2, default=str))
        return 0
    except plan.PlanError as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
