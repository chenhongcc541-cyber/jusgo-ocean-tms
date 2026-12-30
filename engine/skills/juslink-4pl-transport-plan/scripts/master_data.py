"""Read company, address and cargo dictionaries in the signed-in UAT tenant."""

import argparse
import json
import sys

import transport_plan as plan


COMPANIES = "/open/tenants/me/customer-companies/page"
ADDRESSES = "/open/v2/address-books/tenants/me/standard-address-books/page"
ROLES = {"shipper": "CONSIGNOR", "consignee": "CONSIGNEE"}
DICTIONARIES = {"cargo-type": "cargo-types", "unit": "packageunit-types"}


def page(path, filters, token, number, size=20, sort="", *, master_data=True):
    if number < 1:
        raise plan.PlanError("页码必须大于 0。")
    result = plan.send(f"{path}?page={number - 1}&size={size}{sort}", filters, token, master_data=master_data)
    content = result.get("content")
    if not isinstance(content, list) or any(not isinstance(row, dict) for row in content):
        raise plan.PlanError("UAT 分页响应格式不符。")
    return {
        "page": number,
        "totalPages": result.get("totalPages"),
        "totalElements": result.get("totalElements"),
        "rows": content,
    }


def company_page(role, keyword, token, number=1):
    filters = {"businessRelationIn": [ROLES[role]]}
    if keyword:
        filters["keyword"] = keyword.strip()
    result = page(COMPANIES, filters, token, number)
    result["rows"] = [
        {"code": row["companyCode"], "name": row.get("companyName"), "shortName": row.get("companySimpleName")}
        for row in result["rows"] if row.get("companyCode")
    ]
    return result


def normalize_address(row, company_code):
    address = {
        "companyCode": company_code,
        "addressId": str(row["id"]) if row.get("id") is not None else None,
        "addressName": row.get("name"),
        "addressDetail": row.get("detailedAddress"),
        "addressMnemonicCode": row.get("mnemonicCode"),
        "postCode": row.get("postalCode"),
    }
    for source, target in (("country", "country"), ("subdivision", "province"),
                           ("city", "city"), ("county", "district")):
        region = row.get(source)
        if isinstance(region, dict):
            address[target + "Code"] = region.get("code")
            address[target + "Name"] = region.get("name")
    return {key: value for key, value in address.items() if isinstance(value, str) and value.strip()}


def address_page(company_code, token, number=1, common=False):
    if not company_code.strip():
        raise plan.PlanError("请选择一个 UAT 公司。")
    filters = {"companyCodeIn": [company_code.strip()]}
    if common:
        filters["addressTagIn"] = ["INCOMMON"]
    result = page(ADDRESSES, filters, token, number, sort="&sort=audit.createdTime,desc")
    result["rows"] = [normalize_address(row, company_code.strip()) for row in result["rows"]]
    return result


def dictionary_page(kind, token, number=1, keyword=None, size=20):
    filters = {"enabledEq": True}
    if keyword:
        filters["nameLike"] = keyword.strip()
    result = page(f"/tenants/me/{DICTIONARIES[kind]}/page", filters, token, number, size)
    result["rows"] = [
        {"code": row.get("generalCode") or row["code"],
         "name": row.get("zhName") or row.get("nameLocal") or row.get("name") or row.get("usName")}
        for row in result["rows"] if row.get("generalCode") or row.get("code")
    ]
    return result


def all_pages(load):
    result = load(1)
    yield from result["rows"]
    total = result["totalPages"]
    if type(total) is not int or not 0 <= total <= 100:
        raise plan.PlanError("无法确认查询完整性，请缩小 UAT 主数据查询范围。")
    for number in range(2, total + 1):
        yield from load(number)["rows"]


def exact_choice(rows, value, label):
    key = value.strip().casefold()
    matches = {row["code"]: row for row in rows if key in (
        str(row["code"]).casefold(), str(row.get("name") or "").strip().casefold(),
    )}
    if len(matches) != 1:
        reason = "有多个同名选项" if matches else "没有匹配的记录"
        raise plan.PlanError(f"UAT {label}中{reason}：{value}。请从查询返回的候选项选择。")
    return next(iter(matches.values()))


def default_address(company_code, token, label):
    choices = address_page(company_code, token, common=True)
    if choices["totalElements"] == 0:
        choices = address_page(company_code, token)
    if choices["totalElements"] == 1 and len(choices["rows"]) == 1:
        return choices["rows"][0]
    raise plan.PlanError(f"无法为{label}唯一选定地址。请从该公司的 UAT 地址候选项选择，或提供本次详细地址。")


def resolve_demand_fields(draft, token):
    cargo_options = list(all_pages(lambda number: dictionary_page("cargo-type", token, number, size=100)))
    cargo_value = draft["cargoTypeCode"]
    if cargo_value.strip() == "普货" and not any(row["name"] == "普货" for row in cargo_options):
        cargo_value = "CAT_GNC"
    cargo = exact_choice(cargo_options, cargo_value, "货物类型")
    draft["cargoTypeCode"] = cargo["code"]
    units = list(all_pages(lambda number: dictionary_page("unit", token, number, size=100)))
    unit_labels = {}
    for item in draft["items"]:
        unit = exact_choice(units, item["unitCode"], "包装单位")
        item["unitCode"] = unit["code"]
        unit_labels[unit["code"]] = unit["name"]
    names = {"cargoType": cargo, "units": unit_labels}
    for role, label in (("shipper", "发货方"), ("consignee", "收货方")):
        key = role + "CustomerCompanyCode"
        value = draft[key]
        company = exact_choice(all_pages(lambda number: company_page(role, value, token, number)), value, label)
        names[role] = company
        draft[key] = company["code"]
        address_key = role + "Address"
        if address_key not in draft:
            draft[address_key] = default_address(company["code"], token, label)
        address = draft[address_key]
        if not isinstance(address, dict):
            raise plan.PlanError(f"{label}地址必须是对象。")
        if address.get("companyCode", value) in (value, company["code"]):
            address["companyCode"] = company["code"]
        address.setdefault("companyName", company["name"] or company["code"])
    return names


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="查询当前身份的 UAT 主数据")
    commands = parser.add_subparsers(dest="command", required=True)
    company = commands.add_parser("companies")
    company.add_argument("role", choices=ROLES)
    company.add_argument("--keyword")
    address = commands.add_parser("addresses")
    address.add_argument("company_code")
    address.add_argument("--common", action="store_true")
    dictionary = commands.add_parser("dictionary")
    dictionary.add_argument("kind", choices=DICTIONARIES)
    dictionary.add_argument("--keyword")
    for command in (company, address, dictionary):
        command.add_argument("--page", type=int, default=1)
    args = parser.parse_args()
    try:
        token = plan.local_token()
        if args.command == "companies":
            result = company_page(args.role, args.keyword, token, args.page)
        elif args.command == "addresses":
            result = address_page(args.company_code, token, args.page, args.common)
        else:
            result = dictionary_page(args.kind, token, args.page, args.keyword)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except plan.PlanError as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
