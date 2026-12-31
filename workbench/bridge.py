#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Local bridge for the standalone JusGo ocean TMS workflow page.

The bridge binds to 127.0.0.1, serves index.html and exposes a small JSON API.
It reuses the already-installed DSH Skill CLI wrappers, so tokens stay in the
DSH credential store and are never sent to the browser.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse


HERE = Path(__file__).resolve().parent
INDEX_HTML = HERE / "index.html"
TZ_SHANGHAI = timezone(timedelta(hours=8))
MAX_SAFE_INTEGER = 9007199254740991
PROPOSAL_TTL_SECONDS = 30 * 60
MAX_BODY_BYTES = 256 * 1024


class WorkbenchError(Exception):
    def __init__(self, message, code="WORKBENCH_ERROR", status=400, detail=None):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status = status
        self.detail = detail


class CliError(WorkbenchError):
    def __init__(self, message, code="CLI_ERROR", exit_code=None, uncertain=False, detail=None):
        super().__init__(message, code=code, status=502, detail=detail)
        self.exit_code = exit_code
        self.uncertain = uncertain


def locate_plugin_dir():
    candidates = []
    if os.environ.get("JUSGO_TMS_PLUGIN_DIR"):
        candidates.append(Path(os.environ["JUSGO_TMS_PLUGIN_DIR"]).expanduser())
    candidates.extend([
        # workbench/ lives inside the plugin repository; the parent is the Skill engine.
        Path(__file__).resolve().parents[1],
        Path.home() / "Desktop" / "JusGo国际海空资料汇报归集" / "Coding" / "jusgo-ocean-tms",
        Path.home() / ".dsh" / "profiles" / "desktop" / "node_modules" / "@juslink" / "jusgo-ocean-tms",
    ])
    for candidate in candidates:
        try:
            root = candidate.resolve()
            if (root / "engine" / "skills" / "jusgo-booking-uat" / "scripts" / "jusgo-booking-uat-env").is_file():
                return root
        except OSError:
            continue
    raise WorkbenchError(
        "未找到现有 JusGo TMS 插件。可设置 JUSGO_TMS_PLUGIN_DIR 指向 jusgo-ocean-tms 目录。",
        code="PLUGIN_NOT_FOUND",
        status=500,
    )


def to_client(value):
    """Convert integers that a browser would round to exact strings."""
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, int) and abs(value) > MAX_SAFE_INTEGER:
        return str(value)
    if isinstance(value, list):
        return [to_client(item) for item in value]
    if isinstance(value, dict):
        return {key: to_client(item) for key, item in value.items()}
    return value


def text(value):
    if value is None:
        return ""
    return str(value).strip()


def as_bool(value, default=False):
    return value if isinstance(value, bool) else default


def as_int(value, default=None):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def as_number(value, default=None):
    try:
        if isinstance(value, bool):
            return default
        result = float(value)
        if result.is_integer():
            return int(result)
        return result
    except (TypeError, ValueError):
        return default


def require_id(value, label="ID"):
    raw = str(value if value is not None else "")
    if not re.fullmatch(r"[1-9][0-9]{0,19}", raw):
        raise WorkbenchError(label + " 必须是正整数 ID。", code="INVALID_ID")
    return raw


def require_order_number(value, label="订舱单号"):
    raw = text(value)
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", raw):
        raise WorkbenchError(label + " 格式无效。", code="INVALID_PARAM")
    return raw


def require_solution_code(value):
    raw = text(value)
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", raw):
        raise WorkbenchError("船期方案编码格式无效。", code="INVALID_PARAM")
    return raw


def normalize_datetime(value):
    raw = text(value)
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", raw):
        return raw + ":00"
    return raw


def shanghai_datetime_from_ms(value):
    if not isinstance(value, (int, float)):
        return ""
    return datetime.fromtimestamp(value / 1000, TZ_SHANGHAI).strftime("%Y-%m-%dT%H:%M:%S")


def shanghai_date_from_ms(value):
    if not isinstance(value, (int, float)):
        return ""
    return datetime.fromtimestamp(value / 1000, TZ_SHANGHAI).strftime("%Y-%m-%d")


def utc_iso(timestamp):
    return datetime.fromtimestamp(timestamp, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso_utc(value):
    raw = text(value)
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    parsed = datetime.fromisoformat(raw)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.timestamp()


def compact_address(address):
    if not isinstance(address, dict):
        return None
    out = {}
    if text(address.get("companyName")):
        out["companyName"] = text(address.get("companyName"))
    if text(address.get("contactPerson")):
        out["contactPerson"] = text(address.get("contactPerson"))
    if text(address.get("phone")):
        out["phone"] = text(address.get("phone"))
    if text(address.get("addressDetail")):
        out["addressDetail"] = text(address.get("addressDetail"))
    return out or None


def party_info(company, address):
    address = address if isinstance(address, dict) else {}
    parts = [text(company), text(address.get("addressDetail")),
             text(address.get("contactName") or address.get("contactPerson")),
             text(address.get("contactPhone") or address.get("phone"))]
    return " ".join(part for part in parts if part)


def map_container(raw):
    if not isinstance(raw, dict):
        return None
    type_code = text(raw.get("containerSizeCode") or raw.get("containerTypeCode") or raw.get("containerType"))
    if type_code.startswith("CTT_"):
        type_code = type_code[4:]
    quantity = as_int(raw.get("containerQty", raw.get("quantity")))
    if not type_code or not quantity or quantity <= 0:
        return None
    category = "SOC" if raw.get("needShipperOwnContainer") else text(raw.get("containerCategory")) or "COC"
    if category not in ("SOC", "COC"):
        category = "COC"
    return {
        "containerType": type_code,
        "containerTypeCode": type_code,
        "quantity": quantity,
        "containerCategory": category,
    }


UNIT_TEXT = {
    "PUT_PIECEJIAN": "件",
    "PUT_PIECE": "件",
    "PUT_PALLET": "托盘",
    "PUT_CASE": "箱",
}


def template_cargo_match(template, item):
    if not isinstance(template, dict):
        return None
    rows = template.get("cargoItems") if isinstance(template.get("cargoItems"), list) else []
    for row in rows:
        if not isinstance(row, dict):
            continue
        if text(row.get("poNumber")) and text(row.get("poNumber")) == text(item.get("sourceDemandNo")) \
                and text(row.get("itemName")) == text(item.get("cargoName")):
            return row
    for row in rows:
        if isinstance(row, dict) and text(row.get("itemName")) == text(item.get("cargoName")):
            return row
    if len(rows) == 1:
        return rows[0]
    return None


ALLOWED_ORDER_FIELDS = {
    "shipperName", "shipperInfo", "consigneeName", "consigneeInfo",
    "notifyPartyName", "notifyPartyInfo", "portOfLoading", "polName",
    "polServiceType", "etd", "portOfDischarge", "podName", "podServiceType",
    "eta", "polTimezone", "podTimezone", "vesselName", "voyageNumber",
    "scheduleCode", "serviceMode", "tradeTerms", "designatedCarrier",
    "isSplitBill", "loadingType", "isGuaranteed", "isDirect",
    "isInlandShipping", "isCustomsDeclaration", "proxyInsurance",
    "containers", "transits", "cargoType", "totalPackages", "totalGrossWeight",
    "totalVolume", "cargoDescription", "remarks", "emailToForwarder", "emailCc",
    "shipperAddress", "consigneeAddress", "notifyPartyAddress", "forwarderId",
    "forwarderName", "forwarders", "attachments", "cargoItems", "submit",
}


def build_booking_payload(plan, template=None, schedule_prefill=None, forwarder_override=None, now=None):
    """Build a BookingOrderDTO from a transport plan and optional verified UAT records."""
    if not isinstance(plan, dict) or not plan.get("id"):
        raise WorkbenchError("运输计划详情为空或格式不正确。", code="INVALID_PLAN")
    plan_no = text(plan.get("planNo"))
    plan_name = text(plan.get("planName"))
    segments = plan.get("segments") if isinstance(plan.get("segments"), list) else []
    segment = next((s for s in segments if isinstance(s, dict) and s.get("polCode") and s.get("podCode")), None)
    if not segment:
        raise WorkbenchError("运输计划没有可用的海运段，无法确定起运港和目的港。", code="PLAN_ROUTE_MISSING")
    pol = text(segment.get("polCode")).upper()
    pod = text(segment.get("podCode")).upper()
    pol_name = text(segment.get("polName")) or pol
    pod_name = text(segment.get("podName")) or pod

    def same_route(record, label):
        if not isinstance(record, dict):
            return
        other_pol = text(record.get("portOfLoading")).upper()
        other_pod = text(record.get("portOfDischarge")).upper()
        if other_pol and other_pod and (other_pol != pol or other_pod != pod):
            raise WorkbenchError(
                label + " 的航线是 " + other_pol + "→" + other_pod + "，与运输计划 " + pol + "→" + pod + " 不一致。",
                code="ROUTE_MISMATCH",
                status=409,
            )

    same_route(template, "参考订舱单")
    same_route(schedule_prefill, "所选船期")

    items = plan.get("items") if isinstance(plan.get("items"), list) else []
    if not items:
        raise WorkbenchError("运输计划没有货物行，无法生成订舱单。", code="PLAN_ITEMS_MISSING")
    raw_containers = segment.get("containers") if isinstance(segment.get("containers"), list) else []
    if not raw_containers:
        raw_containers = []
        for item in segments:
            if isinstance(item, dict) and isinstance(item.get("containers"), list):
                raw_containers.extend(item.get("containers"))
    containers = [mapped for mapped in (map_container(c) for c in raw_containers) if mapped]

    first_item = items[0] if isinstance(items[0], dict) else {}
    source_shipper = first_item.get("shipperAddress") if isinstance(first_item.get("shipperAddress"), dict) else segment.get("shipperAddress")
    source_consignee = first_item.get("consigneeAddress") if isinstance(first_item.get("consigneeAddress"), dict) else segment.get("consigneeAddress")
    source_shipper = source_shipper if isinstance(source_shipper, dict) else {}
    source_consignee = source_consignee if isinstance(source_consignee, dict) else {}
    shipper_name = text(source_shipper.get("companyName"))
    consignee_name = text(source_consignee.get("companyName"))

    plan_departure = segment.get("plannedDepartureTime")
    if plan_departure is None:
        plan_departure = plan.get("plannedDepartureTime")
    plan_arrival = segment.get("plannedArrivalTime")
    if plan_arrival is None:
        plan_arrival = plan.get("plannedArrivalTime")
    etd = shanghai_datetime_from_ms(plan_departure)
    eta = shanghai_datetime_from_ms(plan_arrival)
    if schedule_prefill:
        etd = normalize_datetime(schedule_prefill.get("etd")) or etd
        eta = normalize_datetime(schedule_prefill.get("eta")) or eta

    template = template if isinstance(template, dict) else {}
    prefill = schedule_prefill if isinstance(schedule_prefill, dict) else {}
    fwd_source = forwarder_override if isinstance(forwarder_override, dict) else None
    if fwd_source:
        forwarder_id = as_int(fwd_source.get("id") or fwd_source.get("forwarderId"))
        forwarder_name = text(fwd_source.get("companyName") or fwd_source.get("forwarderName"))
        forwarder_email = text(fwd_source.get("email"))
        contact_person = text(fwd_source.get("contactPerson"))
        contact_phone = text(fwd_source.get("contactPhone"))
        forwarder_source = "手动选择货代"
    else:
        first_forwarder = (template.get("forwarders") or [None])[0] if isinstance(template.get("forwarders"), list) else None
        first_forwarder = first_forwarder if isinstance(first_forwarder, dict) else {}
        forwarder_id = as_int(template.get("forwarderId") or first_forwarder.get("forwarderId"))
        forwarder_name = text(template.get("forwarderName") or first_forwarder.get("forwarderName"))
        forwarder_email = text(template.get("emailToForwarder") or first_forwarder.get("email"))
        contact_person = text(first_forwarder.get("contactPerson"))
        contact_phone = text(first_forwarder.get("contactPhone"))
        forwarder_source = "参考订舱单 " + text(template.get("orderNumber")) if template else ""

    forwarder_entry = None
    if forwarder_id and forwarder_name:
        forwarder_entry = {
            "forwarderId": forwarder_id,
            "forwarderName": forwarder_name,
            "email": forwarder_email,
        }
        if contact_person:
            forwarder_entry["contactPerson"] = contact_person
        if contact_phone:
            forwarder_entry["contactPhone"] = contact_phone

    cargo_items = []
    for item in items:
        if not isinstance(item, dict):
            continue
        cargo_name = text(item.get("cargoName"))
        quantity = as_number(item.get("quantity"))
        if not cargo_name or quantity is None:
            continue
        tpl_item = template_cargo_match(template, item)
        row = {
            "poNumber": text(item.get("sourceDemandNo")) or None,
            "itemName": cargo_name,
            "quantity": quantity,
        }
        unit_code = text(item.get("unitCode"))
        unit = UNIT_TEXT.get(unit_code) or (text(tpl_item.get("unit")) if tpl_item else "") or unit_code
        if unit:
            row["unit"] = unit
        gross = as_number(item.get("grossWeight"))
        if gross is not None:
            row["grossWeight"] = gross
        volume = as_number(item.get("volume"))
        if volume is not None:
            row["cbm"] = volume
        hs_code = text(item.get("hsCode")) or (text(tpl_item.get("hsCode")) if tpl_item else "")
        if hs_code:
            row["hsCode"] = hs_code
        row = {key: value for key, value in row.items() if value is not None}
        cargo_items.append(row)

    cargo_names = []
    for item in items:
        name = text(item.get("cargoName"))
        if name and name not in cargo_names:
            cargo_names.append(name)

    total_packages = sum(as_number(item.get("quantity"), 0) or 0 for item in items if isinstance(item, dict))
    total_weight = sum(as_number(item.get("grossWeight"), 0) or 0 for item in items if isinstance(item, dict))
    total_volume = sum(as_number(item.get("volume"), 0) or 0 for item in items if isinstance(item, dict))

    notify_address = compact_address(template.get("notifyPartyAddress"))
    notify_name = text(template.get("notifyPartyName")) or (text(notify_address.get("companyName")) if notify_address else "")
    notify_info = text(template.get("notifyPartyInfo"))
    if not notify_info and notify_name:
        notify_info = party_info(notify_name, notify_address)

    pol_name_final = text(prefill.get("polName")) or (text(template.get("polName")) if template else "") or pol_name
    pod_name_final = text(prefill.get("podName")) or (text(template.get("podName")) if template else "") or pod_name

    schedule_code = text(prefill.get("scheduleCode"))
    is_direct = as_bool(prefill.get("isDirect"), as_bool(template.get("isDirect"), False)) if prefill else as_bool(template.get("isDirect"), False)
    payload = {
        "shipperName": shipper_name,
        "shipperInfo": party_info(shipper_name, source_shipper),
        "consigneeName": consignee_name,
        "consigneeInfo": party_info(consignee_name, source_consignee),
        "portOfLoading": pol,
        "polName": pol_name_final,
        "polServiceType": text(template.get("polServiceType")) or "CY",
        "etd": etd,
        "portOfDischarge": pod,
        "podName": pod_name_final,
        "podServiceType": text(template.get("podServiceType")) or "CY",
        "eta": eta,
        "serviceMode": {"SEL_P2P": "PORT_TO_PORT"}.get(text(plan.get("serviceModeCode")), text(plan.get("serviceModeCode"))),
        "tradeTerms": text(plan.get("incotermCode")).replace("INT_", "", 1),
        "loadingType": text(segment.get("containerModeCode")).replace("CTM_", "", 1),
        "isGuaranteed": as_bool(template.get("isGuaranteed"), False),
        "isDirect": is_direct,
        "isSplitBill": as_bool(template.get("isSplitBill"), False),
        "isInlandShipping": as_bool(template.get("isInlandShipping"), False),
        "isCustomsDeclaration": as_bool(template.get("isCustomsDeclaration"), False),
        "proxyInsurance": as_bool(template.get("proxyInsurance"), False),
        "containers": containers,
        "transits": prefill.get("transits") if isinstance(prefill.get("transits"), list) else [],
        "cargoType": text(plan.get("cargoTypeCode")),
        "totalPackages": total_packages,
        "totalGrossWeight": total_weight,
        "totalVolume": total_volume,
        "cargoDescription": " / ".join(cargo_names) or text(template.get("cargoDescription")),
        "shipperAddress": compact_address(source_shipper),
        "consigneeAddress": compact_address(source_consignee),
        "cargoItems": cargo_items,
        "attachments": [],
        "submit": False,
    }
    if forwarder_id:
        payload["forwarderId"] = forwarder_id
    if forwarder_name:
        payload["forwarderName"] = forwarder_name
    if forwarder_email:
        payload["emailToForwarder"] = forwarder_email
    if forwarder_entry:
        payload["forwarders"] = [forwarder_entry]
    if notify_name:
        payload["notifyPartyName"] = notify_name
    if notify_info:
        payload["notifyPartyInfo"] = notify_info
    if notify_address:
        payload["notifyPartyAddress"] = notify_address
    if text(template.get("emailCc")):
        payload["emailCc"] = text(template.get("emailCc"))
    if schedule_code:
        payload["scheduleCode"] = schedule_code
    if text(prefill.get("vesselName")):
        payload["vesselName"] = text(prefill.get("vesselName"))
    if text(prefill.get("voyageNumber")):
        payload["voyageNumber"] = text(prefill.get("voyageNumber"))
    if text(prefill.get("designatedCarrier")):
        payload["designatedCarrier"] = text(prefill.get("designatedCarrier"))
    if text(prefill.get("polTimezone")):
        payload["polTimezone"] = text(prefill.get("polTimezone"))
    if text(prefill.get("podTimezone")):
        payload["podTimezone"] = text(prefill.get("podTimezone"))

    base_remark = text(template.get("remarks")) if template and plan_no and plan_no in text(template.get("remarks")) else ""
    if not base_remark:
        base_remark = ("来源运输计划 " + plan_no).strip()
    if schedule_code and schedule_code not in base_remark:
        base_remark += "｜船期方案 " + schedule_code
    payload["remarks"] = base_remark
    payload = {key: value for key, value in payload.items() if value is not None and key in ALLOWED_ORDER_FIELDS}
    unknown = sorted(set(payload) - ALLOWED_ORDER_FIELDS)
    if unknown:
        raise WorkbenchError("内部错误：预览包含不支持的字段 " + "、".join(unknown), code="INVALID_PROPOSAL", status=500)

    checks = []
    route_ok = bool(pol and pod and etd and eta)
    checks.append({
        "key": "route",
        "label": "运输计划航线与日期",
        "status": "ok" if route_ok else "missing",
        "source": "4PL 计划 " + plan_no,
        "detail": (pol + " → " + pod + "；ETD " + (etd or "—") + " / ETA " + (eta or "—")) if route_ok else "缺少航线或计划时间",
    })
    cargo_ok = bool(cargo_items and containers and shipper_name and consignee_name)
    checks.append({
        "key": "cargo",
        "label": "货物、箱量与收发货方",
        "status": "ok" if cargo_ok else "missing",
        "source": "4PL 计划货物行与运输段",
        "detail": (str(total_packages) + " 件 / " + str(total_weight) + " KG / " + str(total_volume) + " M³；"
                   + "；".join(str(c["quantity"]) + " × " + c["containerType"] + " " + c["containerCategory"] for c in containers)) if cargo_ok else "缺少货物行、箱量或收发货方",
    })
    if schedule_prefill:
        checks.append({
            "key": "schedule",
            "label": "船期方案",
            "status": "ok" if schedule_code else "missing",
            "source": "JusGo 船期 UAT",
            "detail": schedule_code + "；ETD " + etd + " / ETA " + eta + (("；" + text(prefill.get("vesselName")) + "/" + text(prefill.get("voyageNumber"))) if text(prefill.get("vesselName")) else ""),
        })
    else:
        checks.append({
            "key": "schedule",
            "label": "船期方案",
            "status": "skipped",
            "source": "未选用船期",
            "detail": "直接按运输计划创建订舱单；不写入船名、航次或船期方案码。",
        })
    ops_ok = bool(forwarder_id and forwarder_name and forwarder_email and pol_name_final and pod_name_final)
    checks.append({
        "key": "operations",
        "label": "订舱操作字段",
        "status": "ok" if ops_ok else "missing",
        "source": forwarder_source or "缺少货代",
        "detail": (forwarder_name + " / " + forwarder_email + "；" + text(payload.get("polServiceType")) + "/" + text(payload.get("podServiceType"))) if ops_ok else "缺少订舱货代、货代邮箱、港口名称或服务类型",
    })
    checks.append({
        "key": "notify",
        "label": "通知人",
        "status": "ok" if notify_name else "optional-missing",
        "source": "参考订舱单 " + text(template.get("orderNumber")) if template and notify_name else "未提供",
        "detail": notify_name or "运输计划不含通知人；创建前请核对是否需要补充。",
    })

    warnings = []
    if not schedule_prefill:
        warnings.append("未选择船期：将直接按运输计划创建订舱单，不写入船名、航次或船期方案码。")
    if template:
        warnings.append("订舱货代、CY 服务类型、通知人、保舱/直达等订舱操作字段来自参考订舱单 " + text(template.get("orderNumber")) + "；计划字段与所选船期字段优先。")
    if schedule_prefill and as_bool(template.get("isDirect"), False) and not as_bool(prefill.get("isDirect"), True):
        warnings.append("所选船期为中转，与参考订舱单的直达标记不同；预览按所选船期写入 isDirect=false，请确认是否接受。")
    if not template and not notify_name:
        warnings.append("没有参考订舱单的通知人信息；请确认 UAT 是否允许缺省。")
    if not template and not forwarder_override:
        warnings.append("没有参考订舱单或手选货代，无法自动补齐订舱货代字段。")
    if plan_departure and shanghai_date_from_ms(plan_departure) < datetime.now(TZ_SHANGHAI).date().isoformat():
        warnings.append("计划 ETD " + shanghai_date_from_ms(plan_departure) + " 已早于当前日期 " + datetime.now(TZ_SHANGHAI).date().isoformat() + "；如需按当前市场推荐，请在船期步骤改按当前日期查询。")
    if not notify_name:
        warnings.append("未带入通知人（Notify Party）；预览不补造该字段。")

    return {
        "payload": payload,
        "checks": checks,
        "warnings": warnings,
        "ready": all(check["status"] != "missing" for check in checks),
        "sources": {
            "plan": "4PL 运输计划 " + plan_no,
            "schedule": "JusGo 船期 UAT · " + schedule_code if schedule_code else None,
            "template": "参考订舱单 " + text(template.get("orderNumber")) if template else None,
            "forwarder": forwarder_source or None,
        },
        "summary": {
            "pol": pol,
            "pod": pod,
            "etd": etd,
            "eta": eta,
            "scheduleCode": schedule_code or None,
            "forwarderName": forwarder_name or None,
            "templateOrderNumber": text(template.get("orderNumber")) or None,
        },
    }


class ProposalStore:
    def __init__(self, ttl_seconds=PROPOSAL_TTL_SECONDS, now=None):
        self._ttl = ttl_seconds
        self._now = now or time.time
        self._lock = threading.RLock()
        self._items = {}

    def _prune(self, current):
        expired = [key for key, item in self._items.items() if item["expiresAt"] < current]
        for key in expired:
            self._items.pop(key, None)
        if len(self._items) > 40:
            for key in sorted(self._items, key=lambda k: self._items[k]["createdAt"])[:-30]:
                self._items.pop(key, None)

    def create(self, workbench, request_meta):
        now = self._now()
        with self._lock:
            self._prune(now)
            proposal_id = str(uuid.uuid4())
            item = {
                "id": proposal_id,
                "createdAt": now,
                "expiresAt": now + self._ttl,
                "status": "preview",
                **request_meta,
            }
            self._items[proposal_id] = item
        return item

    def begin_attempt(self, proposal_id):
        now = self._now()
        with self._lock:
            self._prune(now)
            item = self._items.get(proposal_id)
            if not item:
                raise WorkbenchError("订舱预览不存在或已过期，请重新生成预览。", code="PROPOSAL_NOT_FOUND", status=404)
            if item["status"] != "preview":
                raise WorkbenchError("该订舱预览已经提交过一次，不会再次提交；请先核对 UAT 是否已生成订舱单，再决定是否重新预览。", code="ALREADY_ATTEMPTED", status=409)
            item["status"] = "attempted"
            item["attemptedAt"] = now
            return item

    def finish(self, proposal_id, status, outcome):
        with self._lock:
            item = self._items.get(proposal_id)
            if item:
                item["status"] = status
                item["outcome"] = outcome

    def get_public(self, proposal_id):
        with self._lock:
            item = self._items.get(proposal_id)
            if not item:
                return None
            # Do not expose the payload or internal status from this helper.
            return {"id": item["id"], "expiresAt": item["expiresAt"], "status": item["status"]}


class Workbench:
    def __init__(self, plugin_dir=None, cli=None, ttl_seconds=PROPOSAL_TTL_SECONDS, now=None):
        self.plugin_dir = Path(plugin_dir).resolve() if plugin_dir else locate_plugin_dir()
        self._cli = cli or self._default_cli
        self._now = now or time.time
        self.csrf_token = secrets.token_urlsafe(32)
        self.proposals = ProposalStore(ttl_seconds=ttl_seconds, now=self._now)

    def _default_cli(self, kind, args, timeout):
        specs = {
            "transport": ("juslink-4pl-transport-plan", "scripts/juslink-4pl-env", ["workflow.py"]),
            "booking": ("jusgo-booking-uat", "scripts/jusgo-booking-uat-env", []),
            "schedule": ("jusgo-schedule-uat", "scripts/jusgo-schedule-uat-env", []),
        }
        if kind not in specs:
            raise WorkbenchError("未知的 Skill 类型。", code="UNKNOWN_SKILL", status=500)
        skill, wrapper, prefix = specs[kind]
        wrapper_path = self.plugin_dir / "engine" / "skills" / skill / wrapper
        if not wrapper_path.is_file():
            raise WorkbenchError("现有 Skill 引擎缺失：" + str(wrapper_path), code="ENGINE_MISSING", status=500)
        cwd = wrapper_path.parent.parent
        command = [sys.executable, "-B", str(wrapper_path), *prefix, *[str(item) for item in args]]
        try:
            return subprocess.run(command, cwd=str(cwd), text=True, capture_output=True, timeout=timeout, check=False)
        except subprocess.TimeoutExpired:
            raise CliError("调用现有 Skill 超时，结果未确认。", code="TIMEOUT", exit_code=None, uncertain=True)
        except OSError as exc:
            raise CliError("无法启动现有 Skill 引擎：" + str(exc), code="ENGINE_UNAVAILABLE", exit_code=None, uncertain=True)

    def call(self, kind, args, timeout=70):
        result = self._cli(kind, list(args), timeout)
        stdout = (getattr(result, "stdout", "") or "").strip()
        stderr = (getattr(result, "stderr", "") or "").strip()
        exit_code = getattr(result, "returncode", None)
        parsed_err = None
        if stderr:
            try:
                parsed_err = json.loads(stderr)
            except ValueError:
                parsed_err = None
        if exit_code != 0:
            if isinstance(parsed_err, dict):
                raw_code = parsed_err.get("errorCode") or parsed_err.get("error") or "CLI_ERROR"
                raw_message = parsed_err.get("message") or parsed_err.get("error") or ("现有 Skill 返回退出码 " + str(exit_code))
                if parsed_err.get("error") and not str(raw_message).startswith(str(parsed_err.get("error"))):
                    raw_message = str(parsed_err.get("error")) + "：" + str(raw_message)
                message = str(raw_message)
            else:
                message = stderr[:600] or ("现有 Skill 返回退出码 " + str(exit_code))
            raise CliError(message, code=str(raw_code if isinstance(parsed_err, dict) else "CLI_ERROR"), exit_code=exit_code,
                           uncertain=(exit_code in (None, 5)), detail=parsed_err)
        if not stdout:
            raise CliError("现有 Skill 返回了空响应。", code="INVALID_OUTPUT", exit_code=exit_code)
        try:
            parsed = json.loads(stdout)
        except ValueError:
            raise CliError("现有 Skill 返回了无法解析的 JSON。", code="INVALID_OUTPUT", exit_code=exit_code)
        if isinstance(parsed, dict) and parsed.get("success") is False:
            message = parsed.get("message") or parsed.get("error") or "现有 Skill 业务失败。"
            raise CliError(str(message), code=str(parsed.get("errorCode") or parsed.get("error") or "BUSINESS_FAILURE"),
                           exit_code=exit_code, detail=parsed)
        if isinstance(parsed, dict) and parsed.get("success") is True and "data" in parsed:
            return parsed["data"]
        return parsed

    def bootstrap(self):
        return {
            "environment": "UAT",
            "today": datetime.now(TZ_SHANGHAI).date().isoformat(),
            "generatedAt": datetime.now(TZ_SHANGHAI).isoformat(timespec="seconds"),
            "csrfToken": self.csrf_token,
            "transportPlanSkill": "juslink-4pl-transport-plan",
            "scheduleSkill": "jusgo-schedule-uat",
            "bookingSkill": "jusgo-booking-uat",
        }

    def plans(self, params):
        page = as_int(params.get("page"), 1)
        if page < 1 or page > 9999:
            raise WorkbenchError("page 必须是 1–9999 的整数。", code="INVALID_PARAM")
        return self.call("transport", ["plan-list", "--page", str(page)])

    def plan_context(self, params):
        plan_id = require_id(params.get("id"), "计划 ID")
        plan = self.call("transport", ["plan-detail", plan_id])
        items = plan.get("items") if isinstance(plan, dict) and isinstance(plan.get("items"), list) else []
        demand_nos = []
        for item in items:
            if isinstance(item, dict):
                no = text(item.get("sourceDemandNo"))
                if no and no not in demand_nos:
                    demand_nos.append(no)
        orders = []
        errors = []
        for demand_no in demand_nos[:5]:
            try:
                data = self.call("booking", ["order-search", "--po-number", demand_no, "--page", "0", "--size", "50"])
                content = data.get("content") if isinstance(data, dict) else None
                for row in content or []:
                    if isinstance(row, dict) and row.get("id") not in (None, ""):
                        orders.append(row)
            except CliError as exc:
                errors.append({"demandNo": demand_no, "code": exc.code, "message": exc.message})
        deduped = {}
        for row in orders:
            key = str(row.get("id"))
            if key not in deduped:
                deduped[key] = row
        related = sorted(deduped.values(), key=lambda row: as_number(row.get("createdTime"), 0) or 0, reverse=True)
        reference = None
        reference_error = None
        if related:
            try:
                reference = self.call("booking", ["order-detail", "--id", str(related[0].get("id"))])
            except CliError as exc:
                reference_error = {"code": exc.code, "message": exc.message}
        segments = plan.get("segments") if isinstance(plan, dict) and isinstance(plan.get("segments"), list) else []
        segment = next((s for s in segments if isinstance(s, dict) and s.get("polCode") and s.get("podCode")), {})
        departure = segment.get("plannedDepartureTime") if isinstance(segment, dict) else None
        if departure is None and isinstance(plan, dict):
            departure = plan.get("plannedDepartureTime")
        return {
            "plan": plan,
            "relatedOrders": related,
            "referenceOrder": reference,
            "referenceOrderError": reference_error,
            "relatedOrderErrors": errors,
            "demandNos": demand_nos,
            "planEtdDate": shanghai_date_from_ms(departure),
        }

    def schedules(self, params):
        pol = text(params.get("pol")).upper()
        pod = text(params.get("pod")).upper()
        if not re.fullmatch(r"[A-Z0-9]{5}", pol) or not re.fullmatch(r"[A-Z0-9]{5}", pod):
            raise WorkbenchError("起运港和目的港必须是 5 位港口代码，例如 CNSHA、USLAX。", code="INVALID_PARAM")
        args = ["search", "--pol", pol, "--pod", pod]
        etd = text(params.get("etd"))
        weeks = as_int(params.get("weeksOut"), 8)
        if etd:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", etd):
                raise WorkbenchError("开船日期格式应为 YYYY-MM-DD。", code="INVALID_PARAM")
            try:
                datetime.strptime(etd, "%Y-%m-%d")
            except ValueError:
                raise WorkbenchError("开船日期不是有效日期。", code="INVALID_PARAM")
            if weeks is None or weeks < 1 or weeks > 8:
                raise WorkbenchError("查询周数必须是 1–8 的整数。", code="INVALID_PARAM")
            args += ["--etd", etd, "--weeks-out", str(weeks)]
        transit = text(params.get("transit"))
        if transit:
            if transit not in ("direct", "transit"):
                raise WorkbenchError("直达/中转筛选只能是 direct 或 transit。", code="INVALID_PARAM")
            args += ["--transit", transit]
        carrier = text(params.get("carrier")).upper()
        if carrier:
            if not re.fullmatch(r"[A-Z0-9]{1,10}", carrier):
                raise WorkbenchError("船公司代码格式无效。", code="INVALID_PARAM")
            args += ["--carrier", carrier]
        page = as_int(params.get("page"), 0)
        size = as_int(params.get("size"), 20)
        if page is None or page < 0 or page > 999:
            raise WorkbenchError("page 必须是 0–999 的整数。", code="INVALID_PARAM")
        if size is None or size < 1 or size > 50:
            raise WorkbenchError("size 必须是 1–50 的整数。", code="INVALID_PARAM")
        args += ["--page", str(page), "--size", str(size), "--sort", "etd,asc"]
        return self.call("schedule", args)

    def schedule_detail(self, params):
        code = require_solution_code(params.get("solutionCode"))
        return self.call("schedule", ["detail", "--solution-code", code])

    def forwarders(self):
        data = self.call("booking", ["forwarder-search", "--page", "0", "--size", "100"])
        rows = data.get("content") if isinstance(data, dict) and isinstance(data.get("content"), list) else []
        result = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            if text(row.get("companyType")).upper() not in ("", "FORWARDER"):
                continue
            if not row.get("id") or not text(row.get("email")):
                continue
            result.append({
                "id": row.get("id"),
                "companyName": text(row.get("companyName")),
                "contactPerson": row.get("contactPerson"),
                "contactPhone": row.get("contactPhone"),
                "email": text(row.get("email")),
                "companyType": row.get("companyType"),
            })
        return {"rows": result, "total": len(result)}

    def booking_preview(self, params):
        plan_id = require_id(params.get("planId"), "计划 ID")
        solution_code = require_solution_code(params.get("solutionCode")) if text(params.get("solutionCode")) else ""
        template_id = require_id(params.get("templateOrderId"), "参考订舱单 ID") if text(params.get("templateOrderId")) else ""
        forwarder_id = require_id(params.get("forwarderId"), "订舱货代 ID") if text(params.get("forwarderId")) else ""
        plan = self.call("transport", ["plan-detail", plan_id])
        template = self.call("booking", ["order-detail", "--id", template_id]) if template_id else None
        prefill = self.call("booking", ["order-schedule-prefill", "--solution-code", solution_code]) if solution_code else None
        forwarder_override = None
        if forwarder_id:
            forwarder_override = self.call("booking", ["forwarder-detail", "--id", forwarder_id])
            if text((forwarder_override or {}).get("companyType")).upper() not in ("", "FORWARDER"):
                raise WorkbenchError("所选货代不是 FORWARDER 类型。", code="INVALID_FORWARDER")
        built = build_booking_payload(plan, template=template, schedule_prefill=prefill, forwarder_override=forwarder_override)
        expires_at = self._now() + self.proposals._ttl
        proposal = self.proposals.create(self, {
            "payload": built["payload"],
            "planId": plan_id,
            "planNo": text(plan.get("planNo")),
            "planName": text(plan.get("planName")),
            "solutionCode": solution_code or None,
            "templateOrderId": template_id or None,
            "templateOrderNumber": text(template.get("orderNumber")) if template else None,
            "forwarderId": forwarder_id or None,
            "ready": built["ready"],
            "checks": built["checks"],
            "warnings": built["warnings"],
            "sources": built["sources"],
            "summary": built["summary"],
        })
        return {
            "proposalId": proposal["id"],
            "expiresAt": utc_iso(proposal["expiresAt"]),
            "ready": built["ready"],
            "payload": built["payload"],
            "checks": built["checks"],
            "warnings": built["warnings"],
            "sources": built["sources"],
            "summary": built["summary"],
            "planId": plan_id,
            "planNo": text(plan.get("planNo")),
            "planName": text(plan.get("planName")),
            "solutionCode": solution_code or None,
            "templateOrderNumber": text(template.get("orderNumber")) if template else None,
        }

    def booking_commit(self, params):
        proposal_id = text(params.get("proposalId"))
        if not re.fullmatch(r"[0-9a-fA-F-]{36}", proposal_id):
            raise WorkbenchError("proposalId 格式无效。", code="INVALID_PARAM")
        if params.get("confirmed") is not True:
            raise WorkbenchError("必须经用户明确确认后才能提交订舱。", code="CONFIRM_REQUIRED", status=400)
        proposal = self.proposals.begin_attempt(proposal_id)
        if not proposal.get("ready"):
            # This branch is defensive; previews that are not ready should not be shown as confirmable.
            self.proposals.finish(proposal_id, "failed", {"reason": "NOT_READY"})
            raise WorkbenchError("该订舱预览缺少必要字段，不能提交。", code="PROPOSAL_NOT_READY", status=409)
        payload = proposal["payload"]
        temp_dir = None
        result = None
        error = None
        try:
            temp_dir = tempfile.mkdtemp(prefix="dsh-ocean-workbench-")
            draft_path = Path(temp_dir) / "booking-order.json"
            draft_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
            try:
                os.chmod(draft_path, 0o600)
            except OSError:
                pass
            result = self.call("booking", ["order-create", "--file", str(draft_path), "--confirm"], timeout=100)
        except CliError as exc:
            error = exc
        except Exception as exc:  # noqa: BLE001 - write outcome must be reported, never silently retried.
            error = CliError("订舱请求执行失败：" + str(exc), code="BRIDGE_WRITE_ERROR", exit_code=None, uncertain=True)
        finally:
            if temp_dir:
                import shutil
                shutil.rmtree(temp_dir, ignore_errors=True)
        if error is not None:
            outcome = {
                "status": "failed",
                "proposalId": proposal_id,
                "attempted": True,
                "created": False,
                "uncertain": bool(error.uncertain),
                "code": error.code,
                "message": error.message,
                "exitCode": error.exit_code,
            }
            self.proposals.finish(proposal_id, "failed", outcome)
            return outcome
        order_id = str(result if result is not None else "")
        if not re.fullmatch(r"[1-9][0-9]{0,19}", order_id):
            outcome = {
                "status": "failed",
                "proposalId": proposal_id,
                "attempted": True,
                "created": False,
                "uncertain": True,
                "code": "INVALID_ORDER_ID",
                "message": "订舱接口返回了成功响应，但未返回可核验的订舱单 ID。请先在 UAT 核对是否已生成订舱单，本页不会自动重试。",
            }
            self.proposals.finish(proposal_id, "uncertain", outcome)
            return outcome
        detail = None
        progress = None
        detail_error = None
        try:
            detail = self.call("booking", ["order-detail", "--id", order_id])
        except CliError as exc:
            detail_error = {"code": exc.code, "message": exc.message}
        try:
            progress = self.call("booking", ["progress-order", "--booking-order-id", order_id])
        except CliError as exc:
            progress = {"ok": False, "code": exc.code, "message": exc.message}
        order_number = text((detail or {}).get("orderNumber"))
        outcome = {
            "status": "created",
            "proposalId": proposal_id,
            "attempted": True,
            "created": True,
            "orderId": order_id,
            "orderNumber": order_number,
            "planId": proposal.get("planId"),
            "planNo": proposal.get("planNo"),
            "solutionCode": proposal.get("solutionCode"),
            "templateOrderNumber": proposal.get("templateOrderNumber"),
            "detail": detail,
            "detailError": detail_error,
            "progress": progress,
            "verified": bool(detail and str(detail.get("id")) == order_id),
        }
        self.proposals.finish(proposal_id, "committed", outcome)
        return outcome

    def orders(self, params):
        page = as_int(params.get("page"), 0)
        size = as_int(params.get("size"), 20)
        if page is None or page < 0 or page > 9999:
            raise WorkbenchError("page 必须是 0–9999 的整数。", code="INVALID_PARAM")
        if size is None or size < 1 or size > 100:
            raise WorkbenchError("size 必须是 1–100 的整数。", code="INVALID_PARAM")
        args = ["order-search", "--page", str(page), "--size", str(size)]
        order_number = text(params.get("orderNumber"))
        if order_number:
            if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", order_number):
                raise WorkbenchError("订舱单号格式无效。", code="INVALID_PARAM")
            args += ["--order-number", order_number]
        status = text(params.get("status"))
        if status:
            if status not in ("DRAFT", "INQUIRY", "BOOKING", "EXPORT_EXECUTION", "IN_TRANSIT",
                              "DESTINATION_EXECUTION", "TRANSPORT_COMPLETED", "FINANCIAL_RECONCILIATION",
                              "CLOSED", "EXCEPTION"):
                raise WorkbenchError("订舱单状态无效。", code="INVALID_PARAM")
            args += ["--status", status]
        return self.call("booking", args)

    def tracking(self, params):
        order_id = require_id(params.get("id"), "订舱单 ID")
        order = self.call("booking", ["order-detail", "--id", order_id])
        progress = None
        progress_error = None
        try:
            progress = self.call("booking", ["progress-order", "--booking-order-id", order_id])
        except CliError as exc:
            progress = None
            progress_error = {"code": exc.code, "message": exc.message}
        return {"orderId": order_id, "order": order, "progress": progress, "progressError": progress_error}


class BridgeHandler(BaseHTTPRequestHandler):
    server_version = "JusGoOceanWorkbench/0.1"
    protocol_version = "HTTP/1.1"

    @property
    def workbench(self):
        return self.server.workbench

    def log_message(self, fmt, *args):  # noqa: A003
        if getattr(self.server, "verbose", False):
            sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def _headers(self, status, content_type, content_length, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(content_length))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        if extra:
            for key, value in extra.items():
                self.send_header(key, value)
        self.end_headers()

    def _send_json(self, status, payload):
        body = json.dumps(to_client(payload), ensure_ascii=False).encode("utf-8")
        self._headers(status, "application/json; charset=utf-8", len(body))
        self.wfile.write(body)

    def _ok(self, data):
        self._send_json(200, {"ok": True, "data": data})

    def _error(self, error):
        if isinstance(error, WorkbenchError):
            payload = {"ok": False, "error": {"code": error.code, "message": error.message}}
            self._send_json(error.status, payload)
        else:
            self._send_json(500, {"ok": False, "error": {"code": "BRIDGE_ERROR", "message": "本地桥接服务发生错误。"}})

    def do_GET(self):  # noqa: N802
        try:
            parsed = urlparse(self.path)
            path = parsed.path
            params = {key: values[-1] for key, values in parse_qs(parsed.query, keep_blank_values=True).items()}
            if path in ("/", "/index.html"):
                if not INDEX_HTML.is_file():
                    raise WorkbenchError("前端文件 index.html 不存在。", code="UI_MISSING", status=500)
                body = INDEX_HTML.read_bytes()
                self._headers(200, "text/html; charset=utf-8", len(body), {
                    "Content-Security-Policy": "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
                })
                self.wfile.write(body)
                return
            if path == "/favicon.ico":
                self._headers(204, "image/x-icon", 0)
                return
            if path == "/api/bootstrap":
                self._ok(self.workbench.bootstrap())
                return
            if path == "/api/plans":
                self._ok({"page": as_int(params.get("page"), 1), "result": self.workbench.plans(params)})
                return
            if path == "/api/plan":
                self._ok(self.workbench.plan_context(params))
                return
            if path == "/api/schedules":
                self._ok(self.workbench.schedules(params))
                return
            if path == "/api/schedule-detail":
                self._ok(self.workbench.schedule_detail(params))
                return
            if path == "/api/forwarders":
                self._ok(self.workbench.forwarders())
                return
            if path == "/api/orders":
                self._ok(self.workbench.orders(params))
                return
            if path == "/api/tracking":
                self._ok(self.workbench.tracking(params))
                return
            raise WorkbenchError("接口不存在。", code="NOT_FOUND", status=404)
        except WorkbenchError as exc:
            self._error(exc)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:  # noqa: BLE001
            self._error(exc)

    def do_POST(self):  # noqa: N802
        try:
            parsed = urlparse(self.path)
            if parsed.path not in ("/api/booking/preview", "/api/booking/commit"):
                raise WorkbenchError("接口不存在。", code="NOT_FOUND", status=404)
            token = text(self.headers.get("X-Workbench-Token"))
            if not token or not secrets.compare_digest(token, self.workbench.csrf_token):
                raise WorkbenchError("缺少有效的本页校验令牌。请刷新页面后重试。", code="CSRF_FAILED", status=403)
            content_type = text(self.headers.get("Content-Type")).split(";")[0].strip().lower()
            if content_type != "application/json":
                raise WorkbenchError("请求必须使用 application/json。", code="INVALID_CONTENT_TYPE", status=415)
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = -1
            if length <= 0 or length > MAX_BODY_BYTES:
                raise WorkbenchError("请求体为空或过大。", code="INVALID_BODY", status=413)
            try:
                body = json.loads(self.rfile.read(length).decode("utf-8"))
            except (ValueError, UnicodeDecodeError):
                raise WorkbenchError("请求体不是有效 JSON。", code="INVALID_JSON", status=400)
            if not isinstance(body, dict):
                raise WorkbenchError("请求体必须是 JSON 对象。", code="INVALID_JSON", status=400)
            if parsed.path == "/api/booking/preview":
                data = self.workbench.booking_preview(body)
                self._ok(data)
                return
            data = self.workbench.booking_commit(body)
            self._ok(data)
        except WorkbenchError as exc:
            self._error(exc)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception:  # noqa: BLE001
            self._error(WorkbenchError("处理请求时发生错误。", code="BRIDGE_ERROR", status=500))


def main(argv=None):
    parser = argparse.ArgumentParser(description="JusGo 国际海运 TMS 本地协同台桥接服务")
    parser.add_argument("--port", type=int, default=8787, help="监听端口，默认 8787")
    parser.add_argument("--host", default="127.0.0.1", help="监听地址，默认 127.0.0.1（仅本机）")
    parser.add_argument("--verbose", action="store_true", help="输出请求日志")
    args = parser.parse_args(argv)
    if args.host not in ("127.0.0.1", "localhost", "::1"):
        raise SystemExit("为避免暴露写入接口，只允许绑定本机回环地址。")
    workbench = Workbench()
    server = ThreadingHTTPServer((args.host, args.port), BridgeHandler)
    server.workbench = workbench
    server.verbose = args.verbose
    server.daemon_threads = True
    print("JusGo 国际海运 TMS · 本地协同台")
    print("打开：http://%s:%s/" % (args.host, args.port))
    print("数据：4PL UAT / JusGo 船期 UAT / JusGo 订舱 UAT")
    print("写入：仅创建订舱单草稿，必须先生成预览并二次确认；不会自动提交或重试。")
    print("按 Ctrl+C 停止服务。")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止。")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
