"""UAT transport demand selection and pending-plan creation."""

import argparse
import getpass
import hashlib
import http.client
import json
import os
import re
import sys
import unittest
import warnings
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener


BASE = "https://mpuat.jus-link.com/api/juslink-4pl-spm-app"
MDM_BASE = "https://mpuat.jus-link.com/api/master-data-management"
ARRANGEABLE = "/logistics-demands/arrangeable/page-search"
CREATE = "/logistics-plans"
TOKEN_ENV = "JUSLINK_4PL_UAT_TOKEN"
PARTY_ADDRESS_FIELDS = (
    "addressDetail companyCode companyName contactPartnerName contactName contactMobile contactPhone "
    "mobileArea telephoneArea email postCode countryCode provinceCode cityCode districtCode countryName "
    "provinceName cityName districtName faxNo administrativeAreaCode streetCode streetName locationStandardCode "
    "addressId addressName addressMnemonicCode addressAbbreviation addressCode contactPartnerId "
    "transportLocationCode telephoneNumber isDefault portCode portType extensionalData"
)


class PlanError(Exception):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def validate_token(value):
    value = (value or "").strip()
    if not value:
        raise PlanError("未授权：未配置本机 4PL UAT 令牌。")
    if not re.fullmatch(r"[A-Za-z0-9._~+/-]+=*", value):
        raise PlanError("本机 UAT 令牌格式不正确。")
    return value


def local_token():
    if sys.platform == "win32":
        import windows_auth
        try:
            value = windows_auth.read()
        except (OSError, UnicodeError):
            value = None
        if value:
            return validate_token(value)
    return validate_token(os.environ.get(TOKEN_ENV))


def terminal_token():
    if not sys.stdin.isatty():
        raise PlanError("无法安全读取令牌。请在本机交互式 PowerShell 中运行 authorize --terminal。")
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            return getpass.getpass("请粘贴 4PL UAT 令牌（输入时不显示，按 Enter 保存）：")
        except getpass.GetPassWarning:
            raise PlanError("当前终端不能隐藏输入，请换用本机 PowerShell。") from None
        except (KeyboardInterrupt, EOFError):
            return None


def authorize(*, terminal=False):
    if sys.platform != "win32":
        raise PlanError(f"请在本机配置环境变量 {TOKEN_ENV}。")
    import windows_auth
    try:
        value = terminal_token() if terminal else windows_auth.prompt()
    except (ImportError, OSError, RuntimeError):
        message = ("无法读取终端输入。请在本机交互式 PowerShell 中运行 authorize --terminal。" if terminal
                   else "无法打开本机输入窗口。请在本机 PowerShell 中运行 authorize --terminal。")
        raise PlanError(message) from None
    if not value or not value.strip():
        return "已取消，现有授权配置未更改。"
    try:
        windows_auth.save(validate_token(value))
    except (OSError, ValueError):
        raise PlanError("未能写入 Windows 凭据管理器。请从 Windows 桌面使用本人账户运行此命令。") from None
    return "已保存本机 UAT 令牌，尚未验证接口权限。"


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False)


def reject_constant(value):
    raise ValueError(f"非法 JSON 数值：{value}")


def send(path, payload, token, *, method="POST", writing=False, result_type=dict, master_data=False):
    writing = writing or path == CREATE
    unknown = "写入结果未能确认。请到 UAT 对应单据列表核对，勿重复提交。"
    body = encode(payload).encode("utf-8") if payload is not None else None
    request = Request((MDM_BASE if master_data else BASE) + path, data=body, method=method, headers={
        "Authorization": f"Bearer {token}",
        "clientId": "juslink_4pl_spm_app",
        "Accept": "application/json",
        "Accept-Language": "zh-CN",
        "Content-Type": "application/json",
    })
    try:
        with build_opener(NoRedirect()).open(request, timeout=15) as response:
            raw = response.read(4_000_001)
        if len(raw) > 4_000_000:
            raise ValueError
        result = json.loads(raw, parse_float=Decimal, parse_constant=reject_constant) if raw.strip() else None
    except HTTPError as error:
        error.close()
        if error.code in (401, 403):
            raise PlanError(f"UAT 身份认证或接口权限不足（HTTP {error.code}）。") from None
        raise PlanError(unknown if writing else f"UAT 查询失败（HTTP {error.code}）。") from None
    except (URLError, OSError, http.client.HTTPException, ValueError, RecursionError):
        raise PlanError(unknown if writing else "无法读取 UAT 查询结果。") from None
    if isinstance(result, dict) and result.get("success") is False:
        code = result.get("errorCode")
        if not isinstance(code, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", code):
            code = "未提供错误码"
        details = result.get("errorData")
        missing = details.get("missingItems") if isinstance(details, dict) else None
        fields = [
            entry["field"] for entry in (missing if isinstance(missing, list) else [])
            if isinstance(entry, dict) and isinstance(entry.get("field"), str)
            and re.fullmatch(r"[A-Za-z0-9_.\[\]]{1,120}", entry["field"])
        ]
        suffix = "；涉及字段：" + "、".join(fields) if fields else ""
        raise PlanError(f"UAT 拒绝请求（{code}）{suffix}。")
    if isinstance(result, dict) and result.get("success") is True:
        result = result.get("data")
    if not isinstance(result, result_type) or type(result) is bool:
        raise PlanError(unknown if writing else "UAT 查询响应格式不符。")
    return result


def identifier(value, field):
    if isinstance(value, (str, int)) and not isinstance(value, bool):
        value = str(value)
        if re.fullmatch(r"[1-9][0-9]{0,18}", value) and int(value) <= 2**63 - 1:
            return value
    raise PlanError(f"{field} 必须是有效的正整数 ID。")


def quantity(value, field):
    try:
        number = Decimal(str(value))
        if number.is_finite() and number > 0 and abs(number.adjusted()) <= 100:
            return number
    except (InvalidOperation, ValueError):
        pass
    raise PlanError(f"{field} 必须大于 0。")


def check_keys(data, allowed, field):
    if not isinstance(data, dict):
        raise PlanError(f"{field} 必须是对象。")
    if data.keys() - set(allowed.split()):
        raise PlanError(f"{field} 含有首版不支持的字段。")


def required_text(data, fields, prefix):
    for field in fields.split():
        value = data.get(field)
        if not isinstance(value, str) or not value.strip():
            raise PlanError(f"{prefix}{field} 必填。")


def check_times(data, prefix):
    start = data.get("plannedDepartureTime")
    end = data.get("plannedArrivalTime")
    if type(start) is not int or type(end) is not int or not 0 < start <= end <= 253402300799999:
        raise PlanError(f"{prefix}计划时间须为 Unix 毫秒，且到达不能早于发运。")


def read_json(path):
    def unique_object(pairs):
        data = dict(pairs)
        if len(data) != len(pairs):
            raise PlanError("草稿 JSON 有重复字段。")
        return data

    try:
        return json.loads(path.read_text(encoding="utf-8-sig"), parse_float=Decimal, parse_constant=reject_constant,
                          object_pairs_hook=unique_object)
    except (OSError, ValueError, RecursionError):
        raise PlanError("无法读取 UTF-8 草稿 JSON。") from None


def check_parties(data, field):
    required_text(data, "shipperCustomerCompanyCode consigneeCustomerCompanyCode", field)
    for key in ("shipperAddress", "consigneeAddress"):
        address = data.get(key)
        check_keys(address, PARTY_ADDRESS_FIELDS, field + key)
        required_text(address, "addressDetail", field + key + ".")
        for name in ("addressId", "contactPartnerId"):
            if name in address:
                address[name] = identifier(address[name], field + key + "." + name)
        party = data[key.replace("Address", "CustomerCompanyCode")]
        if address.get("companyCode", party) != party:
            raise PlanError(f"{field}{key} 的公司编码与公司编码不一致。")


def json_values(value):
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise PlanError("金额或数量必须是有限十进制数。")
        return str(value)
    if isinstance(value, list):
        return [json_values(item) for item in value]
    if isinstance(value, dict):
        return {key: json_values(item) for key, item in value.items()}
    return value


def fill_demand_parties(segment, items, token):
    roles = (("shipper", "发货方"), ("consignee", "收货方"))
    missing = [(role, label) for role, label in roles
               if f"{role}CustomerCompanyCode" not in segment or f"{role}Address" not in segment]
    if not missing:
        return
    demands = []
    for demand_id in dict.fromkeys(item["sourceDemandId"] for item in items):
        demand = send(f"/logistics-demands/{demand_id}", None, token, method="GET")
        if identifier(demand.get("id"), "来源需求 ID") != demand_id:
            raise PlanError("返回的 UAT 来源需求与请求不符。")
        demands.append(demand)

    for role, label in missing:
        company_key = f"{role}CustomerCompanyCode"
        address_key = f"{role}Address"
        companies = [demand.get(company_key) for demand in demands]
        if any(not isinstance(code, str) or not code.strip() for code in companies) or len(set(companies)) != 1:
            raise PlanError(f"来源需求没有一致的{label}公司，请选择该段的 UAT 公司和地址。")
        company = companies[0]
        if segment.get(company_key, company) != company:
            raise PlanError(f"{label}公司与来源需求不同，请为所选公司指定该段地址。")
        segment.setdefault(company_key, company)
        if address_key in segment:
            continue
        addresses = []
        for demand in demands:
            raw = demand.get(address_key)
            if not isinstance(raw, dict) or raw.get("companyCode") not in (None, "", company):
                raise PlanError(f"未找到与来源需求{label}公司一致的地址，请选择该段地址。")
            detail = raw.get("addressDetail")
            if not isinstance(detail, str) or not detail.strip():
                raise PlanError(f"来源需求缺少{label}详细地址，请选择该段地址。")
            address = {key: raw[key] for key in PARTY_ADDRESS_FIELDS.split()
                       if key in raw and raw[key] is not None and raw[key] != ""}
            address["companyCode"] = company
            addresses.append(address)
        if any(address != addresses[0] for address in addresses[1:]):
            raise PlanError(f"来源需求的{label}地址不一致，请选择该段实际地址。")
        segment[address_key] = addresses[0]


def read_draft(path, *, editing=False, token=None):
    data = read_json(path)
    check_keys(data, "planName transportModeCode incotermCode serviceModeCode carrierMode "
               "plannedDepartureTime plannedArrivalTime cargoTypeCode items segments confirmAfterSave", "计划")
    required_text(data, "transportModeCode incotermCode serviceModeCode cargoTypeCode", "")
    if "planName" in data and not isinstance(data["planName"], str):
        raise PlanError("planName 必须是文本。")
    if data.get("confirmAfterSave", False) is not False:
        raise PlanError("首版仅允许保存为待确认。")
    data["confirmAfterSave"] = False
    mode = data.setdefault("carrierMode", "FULL_CHAIN")
    if mode not in ("FULL_CHAIN", "SEGMENT"):
        raise PlanError("carrierMode 须为 FULL_CHAIN 或 SEGMENT。")
    if mode == "FULL_CHAIN":
        check_times(data, "计划头：")
    elif "plannedDepartureTime" in data or "plannedArrivalTime" in data:
        raise PlanError("分段承运须在各运输段填写时间。")

    items = data.get("items")
    if not isinstance(items, list) or not items:
        raise PlanError("每份计划至少选择一条货物行。")
    seen = set()
    for index, item in enumerate(items):
        field = f"items[{index}]"
        check_keys(item, "sourceDemandId sourceDemandItemId quantity" + (" itemId" if editing else ""), field)
        for key in ("sourceDemandId", "sourceDemandItemId"):
            item[key] = identifier(item.get(key), f"{field}.{key}")
        if "itemId" in item:
            item["itemId"] = identifier(item["itemId"], f"{field}.itemId")
        item_id = item["sourceDemandItemId"]
        if item_id in seen:
            raise PlanError(f"重复选择需求行 {item_id}。")
        seen.add(item_id)
        item["quantity"] = format(quantity(item.get("quantity"), field + ".quantity"), "f")

    segments = data.get("segments")
    if not isinstance(segments, list) or not segments or (mode == "FULL_CHAIN" and len(segments) != 1):
        raise PlanError("请选择至少一个运输段；全链路承运须且仅须一个运输段。")
    for index, segment in enumerate(segments, 1):
        field = f"segments[{index - 1}]."
        check_keys(segment, "segmentSeq transportModeCode plannedDepartureTime plannedArrivalTime polCode "
                   "podCode lspCode containerModeCode shipperCustomerCompanyCode shipperAddress "
                   "consigneeCustomerCompanyCode consigneeAddress containers trucks selectedEstimate"
                   + (" segmentId" if editing else ""), field[:-1])
        if "segmentId" in segment:
            segment["segmentId"] = identifier(segment["segmentId"], field + "segmentId")
        if type(segment.get("segmentSeq")) is not int or segment["segmentSeq"] != index:
            raise PlanError(f"{field}segmentSeq 必须从 1 连续编号。")
        required_text(segment, "lspCode", field)
        if mode == "SEGMENT":
            required_text(segment, "transportModeCode", field)
            check_times(segment, field)
        elif set(segment) & {"transportModeCode", "plannedDepartureTime", "plannedArrivalTime"}:
            raise PlanError(f"{field}全链路承运的运输方式和时间须填写在计划头。")
        transport = segment.get("transportModeCode", data["transportModeCode"])
        if transport == "TPM_SEA":
            required_text(segment, "polCode podCode", field)
        for key in ("polCode", "podCode", "containerModeCode"):
            if key in segment:
                required_text(segment, key, field)
        if not editing and mode == "FULL_CHAIN" and token is not None:
            fill_demand_parties(segment, items, token)
        check_parties(segment, field)
        if "selectedEstimate" in segment:
            quote = segment["selectedEstimate"]
            check_keys(quote, "estimateSourceId estimateNo laneId lspCode transportMode minTransitTime "
                       "maxTransitTime estimateGroups", field + "selectedEstimate")
            required_text(quote, "estimateNo", field + "selectedEstimate.")
            quote["estimateSourceId"] = identifier(quote.get("estimateSourceId"), field + "estimateSourceId")
            if quote.get("lspCode", segment["lspCode"]) != segment["lspCode"] or quote.get("transportMode", transport) != transport:
                raise PlanError(f"{field}报价服务商或运输方式与本段不一致。")
        for key, prefix, count in (("containers", "container", "containerQty"), ("trucks", "truck", "truckQty")):
            rows = segment.get(key, [])
            if not isinstance(rows, list):
                raise PlanError(f"{field}{key} 必须是数组。")
            if rows and (key == "containers") != (transport in ("TPM_SEA", "TPM_AIR")):
                raise PlanError(f"{field}{key} 与段运输方式不匹配。")
            for row in rows:
                codes = f"{prefix}CategoryCode {prefix}SizeCode"
                options = "needShipperOwnContainer" if key == "containers" else "mode needCustomsSupervision"
                check_keys(row, f"{codes} {count} {options}", field + key)
                required_text(row, codes, field + key + ".")
                if type(row.get(count)) is not int or not 0 < row[count] <= 2**31 - 1:
                    raise PlanError(f"{field}{key}.{count} 必须为正整数。")
    return json_values(data)


def get_rows(result):
    rows = result.get("content")
    if not isinstance(rows, list):
        raise PlanError("可安排需求响应缺少货物行列表。")
    for demand in rows:
        if not isinstance(demand, dict) or not isinstance(demand.get("items"), list):
            raise PlanError("可安排需求响应格式不符。")
        for row in demand["items"]:
            if not isinstance(row, dict):
                raise PlanError("可安排需求货物行格式不符。")
            remaining = row.get("arrangeableQty")
            if remaining is None:
                remaining = row.get("remainingQty")
            yield {
                "demandNo": demand.get("demandNo"),
                "sourceDemandId": identifier(demand.get("id"), "需求单 ID"),
                "sourceDemandItemId": identifier(row.get("itemId"), "需求行 ID"),
                "lineNo": row.get("lineNo"),
                "cargoName": row.get("cargoName"),
                "cargoTypeCode": row.get("cargoTypeCode") or demand.get("cargoTypeCode"),
                "incotermCode": demand.get("incotermCode"),
                "unitCode": row.get("unitCode"),
                "available": remaining,
            }


def check_availability(draft, token, plan_id=None):
    selected = draft["items"]
    available = {}
    for start in range(0, len(selected), 20):
        filters = {"demandCargoItemIdIn": [
            item["sourceDemandItemId"] for item in selected[start:start + 20]
        ]}
        if plan_id is not None:
            filters["planId"] = plan_id
        result = send(ARRANGEABLE + "?page=0&size=20", filters, token)
        available.update(((row["sourceDemandId"], row["sourceDemandItemId"]), row) for row in get_rows(result))
    verified = []
    for item in selected:
        key = item["sourceDemandId"], item["sourceDemandItemId"]
        row = available.get(key)
        if row is None:
            raise PlanError(f"当前可安排范围中找不到需求行 {key[1]}，请重新选货。")
        remaining = quantity(row["available"], f"需求行 {key[1]} 的当前可安排量")
        if Decimal(item["quantity"]) > remaining:
            raise PlanError(f"需求行 {key[1]} 大于当前可安排量 {remaining}，请调整数量。")
        verified.append({**row, "requested": item["quantity"]})
    return verified


def digest(draft, token):
    # Bind approval to both the reviewed payload and the current local identity.
    data = encode(json_values([BASE, draft, token])).encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def claim_attempt(directory, fingerprint):
    attempt = directory / f".4pl-plan-{fingerprint}.attempt"
    if attempt.exists():
        raise PlanError("此预览已有提交记录。请到 UAT 对应单据列表核对，勿重复提交。")
    try:
        with attempt.open("x", encoding="utf-8") as file:
            file.write("4PL UAT：已开始一次写入尝试，请在 UAT 对应单据列表核对结果。\n")
    except FileExistsError:
        raise PlanError("此预览已有提交记录。请到 UAT 对应单据列表核对，勿重复提交。") from None
    except OSError:
        raise PlanError("无法写入本地提交记录，本次未发送保存请求。") from None


def create(draft, token, approval, path):
    fingerprint = digest(draft, token)
    if approval != fingerprint:
        raise PlanError("确认码不匹配。请重新预览，并重新取得用户明确同意。")
    if (path.parent / f".4pl-plan-{fingerprint}.attempt").exists():
        raise PlanError("此预览已有提交记录。请到 UAT 计划列表核对，勿重复提交。")
    check_availability(draft, token)
    claim_attempt(path.parent, fingerprint)
    result = send(CREATE, draft, token)
    return saved_plan(result)


def saved_plan(result):
    if not result.get("planId") or not result.get("planNo") or result.get("status") != "PENDING_CONFIRM":
        raise PlanError("保存响应未能核实为待确认。请到 UAT 计划列表核对，勿重复提交。")
    return {key: result[key] for key in ("planId", "planNo", "status")}


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="4PL UAT 运输计划")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("post-install")
    authorization = commands.add_parser("authorize")
    authorization.add_argument("--terminal", action="store_true", help="在本机交互式终端隐藏输入令牌")
    search = commands.add_parser("search")
    search.add_argument("--demand-no", required=True)
    search.add_argument("--page", type=int, default=1)
    commands.add_parser("preview").add_argument("draft", type=Path)
    submit = commands.add_parser("save")
    submit.add_argument("draft", type=Path)
    submit.add_argument("--approval", required=True)
    args = parser.parse_args()
    try:
        if args.command == "post-install":
            tests = unittest.defaultTestLoader.discover(str(Path(__file__).resolve().parents[1] / "tests"))
            result = unittest.TextTestRunner().run(tests)
            passed = result.testsRun > 0 and result.wasSuccessful()
            print(f"离线安装验证：{'通过' if passed else '未通过'}（{result.testsRun} 项）。")
            print("用途：在 4PL UAT 新建及查询运输需求、选货和估价、编排运输计划及处理计划状态。")
            try:
                local_token()
                print("授权状态：本机已配置令牌，接口权限待验证。")
                print("下一步：准备新建运输需求，或提供实际 UAT 需求编号查询可安排货物行。")
            except PlanError as error:
                print(str(error))
                print("下一步：在 Windows AI 工具中说「配置 4PL UAT 运输计划授权」，或按 INSTALL.md 配置。")
            return 0 if passed else 1
        if args.command == "authorize":
            print(authorize(terminal=args.terminal))
            return 0
        token = local_token()
        if args.command == "search":
            if args.page < 1 or not args.demand_no.strip():
                raise PlanError("请输入需求编号和有效页码。")
            result = send(ARRANGEABLE + f"?page={args.page - 1}&size=20",
                          {"demandNoLike": args.demand_no.strip()}, token)
            output = {"page": args.page, "totalPages": result.get("totalPages"),
                      "rows": list(get_rows(result))}
        else:
            path = args.draft.resolve()
            draft = read_draft(path, token=token)
            if args.command == "preview":
                output = {"environment": "UAT", "expectedStatus": "待确认", "payload": draft,
                          "selectedRows": check_availability(draft, token), "approval": digest(draft, token)}
            else:
                output = create(draft, token, args.approval, path)
        print(json.dumps(output, ensure_ascii=False, indent=2, default=str))
        return 0
    except PlanError as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
