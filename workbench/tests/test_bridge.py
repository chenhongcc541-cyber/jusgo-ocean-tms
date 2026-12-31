#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Offline tests for the local ocean TMS workbench bridge.

These tests use a fake Skill CLI so they never call UAT writes. The real
read-only UAT smoke checks are run separately from the command line.
"""
import copy
import json
import re
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import bridge  # noqa: E402


PLAN_ID = 6226717897869578240
PLAN_NO = "TEN_6059629823076446208202612300002"
TEMPLATE_ID = 6226766791777001472
NEW_ORDER_ID = 6226769999999999999
FORWARDER_ID = 6064662597034631168


PLAN = {
    "id": PLAN_ID,
    "planNo": PLAN_NO,
    "planName": "BK202604010001-ADALV-CNNDS海运测试",
    "status": "PENDING_CONFIRM",
    "transportModeCode": "TPM_SEA",
    "incotermCode": "INT_DAF",
    "serviceModeCode": "SEL_P2P",
    "carrierMode": "FULL_CHAIN",
    "plannedDepartureTime": 1774886400000,
    "plannedArrivalTime": 1798732800000,
    "cargoTypeCode": "CAT_GNC",
    "items": [{
        "itemId": 1,
        "sourceDemandNo": "BK202604010001",
        "sourceLineNo": "1",
        "cargoCode": "11",
        "cargoName": "11",
        "quantity": 11,
        "unitCode": "PUT_PIECEJIAN",
        "grossWeight": 11,
        "volume": 11,
        "shipperAddress": {
            "companyCode": "HG344434", "companyName": "华工科技有限公司",
            "contactName": "张三", "contactPhone": "+86 13800138000",
            "addressDetail": "广东省深圳市南山区科技园8栋",
        },
        "consigneeAddress": {
            "companyCode": "HND233434", "companyName": "海能达科技有限公司",
            "contactName": None, "contactPhone": "+86 13800138000",
            "addressDetail": "广东省深圳市福田区Room 2001",
        },
    }],
    "segments": [{
        "segmentId": 2, "segmentSeq": 1, "segmentNo": "A", "transportModeCode": "TPM_SEA",
        "plannedDepartureTime": 1774886400000, "plannedArrivalTime": 1798732800000,
        "polCode": "ADALV", "podCode": "CNNDS", "lspCode": "lsp_email_test",
        "containerModeCode": "CTM_FCL",
        "shipperAddress": {"companyName": "华工科技有限公司"},
        "consigneeAddress": {"companyName": "海能达科技有限公司"},
        "containers": [{
            "containerCategoryCode": "ICT_FR", "containerSizeCode": "CTT_20FR",
            "containerQty": 4, "needShipperOwnContainer": True,
        }],
    }],
}

TEMPLATE = {
    "id": TEMPLATE_ID,
    "orderNumber": "BK202612300006",
    "status": "DRAFT",
    "portOfLoading": "ADALV",
    "polName": "ADALV",
    "portOfDischarge": "CNNDS",
    "podName": "Shacheng",
    "forwarderId": FORWARDER_ID,
    "forwarderName": "测试货代02wch",
    "emailToForwarder": "c1348308325@163.com",
    "forwarders": [{
        "forwarderId": FORWARDER_ID, "forwarderName": "测试货代02wch",
        "email": "c1348308325@163.com", "contactPerson": "王晨红", "contactPhone": "075528192810",
    }],
    "notifyPartyName": "广州物流有限公司",
    "notifyPartyInfo": "广州物流有限公司 广州市黄埔区科学城9号 +86 13066667777",
    "notifyPartyAddress": {
        "companyName": "广州物流有限公司", "phone": "+86 13066667777",
        "addressDetail": "广州市黄埔区科学城9号",
    },
    "polServiceType": "CY",
    "podServiceType": "CY",
    "isGuaranteed": True,
    "isDirect": True,
    "isSplitBill": False,
    "isInlandShipping": False,
    "isCustomsDeclaration": False,
    "proxyInsurance": False,
    "tradeTerms": "DAF",
    "serviceMode": "PORT_TO_PORT",
    "loadingType": "FCL",
    "cargoType": "CAT_GNC",
    "remarks": "BEIZHU1 | 来源运输计划 " + PLAN_NO,
    "cargoItems": [{
        "poNumber": "BK202604010001", "itemName": "11", "quantity": 11, "unit": "件",
        "grossWeight": 11, "cbm": 11, "hsCode": "11",
    }],
}

FORWARDER = {
    "id": FORWARDER_ID, "companyName": "测试货代02wch", "contactPerson": "王晨红",
    "contactPhone": "075528192810", "email": "c1348308325@163.com", "companyType": "FORWARDER",
}

SCHEDULE_PREFILL = {
    "portOfLoading": "THBKK", "polName": "BANGKOK", "etd": "2026-12-31T05:00:00",
    "portOfDischarge": "CNSHA", "podName": "SHANGHAI", "eta": "2027-02-01T10:00:00",
    "polTimezone": "7", "podTimezone": "8", "scheduleCode": "ygvrbdxrah5q-VF-qOP21w",
    "designatedCarrier": "SITC", "isDirect": False,
    "transits": [
        {"portCode": "THLCH", "portName": "LAEM CHABANG", "vessel": "SITC ZHI", "voyage": "2701N"},
        {"portCode": "VNSGN", "portName": "HO CHI MINH", "vessel": "HONG AN", "voyage": "2702N"},
    ],
}


def process(payload, exit_code=0):
    return SimpleNamespace(
        returncode=exit_code,
        stdout=json.dumps({"success": True, "data": payload}, ensure_ascii=False) if exit_code == 0 else "",
        stderr="" if exit_code == 0 else json.dumps(payload, ensure_ascii=False),
    )


class FakeCli:
    def __init__(self, fail_create=False, fail_create_code=4):
        self.calls = []
        self.fail_create = fail_create
        self.fail_create_code = fail_create_code
        self.written_payloads = []

    def __call__(self, kind, args, timeout):
        self.calls.append({"kind": kind, "args": list(args), "timeout": timeout})
        if kind == "transport" and args[0] == "plan-detail":
            return process(PLAN)
        if kind == "booking":
            command = args[0]
            if command == "order-detail":
                order_id = args[2]
                if str(order_id) == str(TEMPLATE_ID):
                    return process(TEMPLATE)
                if str(order_id) == str(NEW_ORDER_ID):
                    return process({
                        "id": NEW_ORDER_ID, "orderNumber": "BKTEST000001", "status": "DRAFT",
                        "portOfLoading": "ADALV", "portOfDischarge": "CNNDS",
                    })
            if command == "order-schedule-prefill":
                return process(SCHEDULE_PREFILL)
            if command == "forwarder-detail":
                return process(FORWARDER)
            if command == "order-create":
                self.written_payloads.append(Path(args[args.index("--file") + 1]).read_text(encoding="utf-8"))
                if self.fail_create:
                    return process({"success": False, "error": "BUSINESS_FAILURE", "message": "OTHER: 未知异常；不视为空结果"}, exit_code=self.fail_create_code)
                return process(NEW_ORDER_ID)
            if command == "progress-order":
                return process({"status": "NO_SHIPMENTS", "overallProgress": 0, "shipmentOverviews": []})
        return process({"success": False, "error": "UNEXPECTED", "message": "unexpected " + kind + " " + json.dumps(args)}, exit_code=2)


def command_names(cli):
    names = []
    for call in cli.calls:
        args = call["args"]
        names.append(args[0] if call["kind"] != "transport" else "workflow:" + args[0])
    return names


class PayloadMappingTests(unittest.TestCase):
    def test_plan_and_template_produce_expected_draft(self):
        built = bridge.build_booking_payload(PLAN, template=TEMPLATE)
        payload = built["payload"]
        self.assertTrue(built["ready"])
        self.assertEqual(payload["portOfLoading"], "ADALV")
        self.assertEqual(payload["portOfDischarge"], "CNNDS")
        self.assertEqual(payload["polName"], "ADALV")
        self.assertEqual(payload["podName"], "Shacheng")
        self.assertEqual(payload["etd"], "2026-03-31T00:00:00")
        self.assertEqual(payload["eta"], "2027-01-01T00:00:00")
        self.assertEqual(payload["shipperName"], "华工科技有限公司")
        self.assertEqual(payload["consigneeName"], "海能达科技有限公司")
        self.assertEqual(payload["notifyPartyName"], "广州物流有限公司")
        self.assertEqual(payload["forwarderId"], FORWARDER_ID)
        self.assertEqual(payload["forwarders"][0]["forwarderId"], FORWARDER_ID)
        self.assertEqual(payload["containers"], [{"containerType": "20FR", "containerTypeCode": "20FR", "quantity": 4, "containerCategory": "SOC"}])
        self.assertEqual(payload["cargoItems"][0]["unit"], "件")
        self.assertEqual(payload["cargoItems"][0]["hsCode"], "11")
        self.assertEqual(payload["totalPackages"], 11)
        self.assertEqual(payload["isGuaranteed"], True)
        self.assertNotIn("scheduleCode", payload)
        self.assertEqual(payload["submit"], False)

    def test_selected_schedule_is_merged_and_plan_fields_stay_authoritative(self):
        plan_th = copy.deepcopy(PLAN)
        plan_th["segments"][0]["polCode"] = "THBKK"
        plan_th["segments"][0]["podCode"] = "CNSHA"
        built = bridge.build_booking_payload(plan_th, template=None, schedule_prefill=SCHEDULE_PREFILL, forwarder_override=FORWARDER)
        payload = built["payload"]
        self.assertEqual(payload["scheduleCode"], "ygvrbdxrah5q-VF-qOP21w")
        self.assertEqual(payload["polName"], "BANGKOK")
        self.assertEqual(payload["podName"], "SHANGHAI")
        self.assertEqual(payload["etd"], "2026-12-31T05:00:00")
        self.assertEqual(payload["eta"], "2027-02-01T10:00:00")
        self.assertFalse(payload["isDirect"])
        self.assertEqual(len(payload["transits"]), 2)
        self.assertEqual(payload["cargoType"], "CAT_GNC")
        self.assertEqual(payload["shipperName"], "华工科技有限公司")
        self.assertEqual(payload["totalPackages"], 11)
        self.assertIn("船期方案 ygvrbdxrah5q-VF-qOP21w", payload["remarks"])
        self.assertTrue(built["ready"])
        schedule_check = next(item for item in built["checks"] if item["key"] == "schedule")
        self.assertEqual(schedule_check["status"], "ok")

    def test_route_mismatch_is_rejected(self):
        with self.assertRaises(bridge.WorkbenchError) as ctx:
            bridge.build_booking_payload(PLAN, template=None, schedule_prefill=SCHEDULE_PREFILL, forwarder_override=FORWARDER)
        self.assertEqual(ctx.exception.code, "ROUTE_MISMATCH")

    def test_missing_forwarder_blocks_readiness(self):
        built = bridge.build_booking_payload(PLAN, template=None)
        self.assertFalse(built["ready"])
        ops = next(item for item in built["checks"] if item["key"] == "operations")
        self.assertEqual(ops["status"], "missing")

    def test_large_integer_ids_are_safe_for_browser(self):
        value = bridge.to_client({"id": FORWARDER_ID, "small": 42, "nested": [NEW_ORDER_ID]})
        self.assertEqual(value["id"], str(FORWARDER_ID))
        self.assertEqual(value["small"], 42)
        self.assertEqual(value["nested"][0], str(NEW_ORDER_ID))

    def test_large_forwarder_id_is_written_as_json_number_not_string(self):
        text = json.dumps(bridge.build_booking_payload(PLAN, template=TEMPLATE)["payload"], ensure_ascii=False)
        self.assertRegex(text, r'"forwarderId": 6064662597034631168')
        self.assertIn(str(FORWARDER_ID), text)
        parsed = json.loads(text)
        self.assertEqual(parsed["submit"], False)


class PreviewAndCommitTests(unittest.TestCase):
    def test_preview_is_read_only_and_commit_is_one_shot(self):
        cli = FakeCli()
        wb = bridge.Workbench(plugin_dir=ROOT, cli=cli)
        preview = wb.booking_preview({"planId": str(PLAN_ID), "templateOrderId": str(TEMPLATE_ID)})
        self.assertTrue(preview["ready"])
        self.assertFalse(any("order-create" in call["args"] for call in cli.calls))
        self.assertEqual(wb.proposals.get_public(preview["proposalId"])["status"], "preview")
        # Missing confirmation is rejected before the proposal is marked as attempted.
        with self.assertRaises(bridge.WorkbenchError) as ctx:
            wb.booking_commit({"proposalId": preview["proposalId"], "confirmed": False})
        self.assertEqual(ctx.exception.code, "CONFIRM_REQUIRED")
        self.assertEqual(wb.proposals.get_public(preview["proposalId"])["status"], "preview")
        # Exactly one write call, one-shot confirmation, then verification reads.
        outcome = wb.booking_commit({"proposalId": preview["proposalId"], "confirmed": True})
        self.assertEqual(outcome["status"], "created")
        self.assertTrue(outcome["verified"])
        self.assertEqual(str(outcome["orderId"]), str(NEW_ORDER_ID))
        self.assertEqual(outcome["orderNumber"], "BKTEST000001")
        create_calls = [call for call in cli.calls if call["args"] and call["args"][0] == "order-create"]
        self.assertEqual(len(create_calls), 1)
        self.assertIn("--confirm", create_calls[0]["args"])
        self.assertNotIn("--submit", create_calls[0]["args"])
        # The CLI file contained the exact JSON integer for the forwarder ID.
        self.assertEqual(len(cli.written_payloads), 1)
        self.assertRegex(cli.written_payloads[0], r'"forwarderId": 6064662597034631168')
        self.assertIn('"submit": false', cli.written_payloads[0])
        # Second confirmation of the same proposal is rejected without another CLI call.
        with self.assertRaises(bridge.WorkbenchError) as ctx:
            wb.booking_commit({"proposalId": preview["proposalId"], "confirmed": True})
        self.assertEqual(ctx.exception.code, "ALREADY_ATTEMPTED")
        self.assertEqual(len([call for call in cli.calls if call["args"] and call["args"][0] == "order-create"]), 1)
        self.assertEqual(wb.proposals.get_public(preview["proposalId"])["status"], "committed")

    def test_failed_write_is_not_retried(self):
        cli = FakeCli(fail_create=True)
        wb = bridge.Workbench(plugin_dir=ROOT, cli=cli)
        preview = wb.booking_preview({"planId": str(PLAN_ID), "templateOrderId": str(TEMPLATE_ID)})
        outcome = wb.booking_commit({"proposalId": preview["proposalId"], "confirmed": True})
        self.assertEqual(outcome["status"], "failed")
        self.assertTrue(outcome["attempted"])
        self.assertFalse(outcome["created"])
        self.assertFalse(outcome["uncertain"])
        self.assertIn("未知异常", outcome["message"])
        self.assertEqual(wb.proposals.get_public(preview["proposalId"])["status"], "failed")
        with self.assertRaises(bridge.WorkbenchError) as ctx:
            wb.booking_commit({"proposalId": preview["proposalId"], "confirmed": True})
        self.assertEqual(ctx.exception.code, "ALREADY_ATTEMPTED")
        self.assertEqual(len([call for call in cli.calls if call["args"] and call["args"][0] == "order-create"]), 1)

    def test_preview_stores_forwarder_id_as_integer_server_side(self):
        wb = bridge.Workbench(plugin_dir=ROOT, cli=FakeCli())
        preview = wb.booking_preview({"planId": str(PLAN_ID), "templateOrderId": str(TEMPLATE_ID)})
        # Workbench payload is Python-native exact integers; only HTTP serialization converts them for the browser.
        self.assertEqual(wb.proposals._items[preview["proposalId"]]["payload"]["forwarderId"], FORWARDER_ID)
        self.assertEqual(preview["payload"]["forwarderId"], FORWARDER_ID)

    def test_manual_forwarder_without_template_can_be_previewed(self):
        wb = bridge.Workbench(plugin_dir=ROOT, cli=FakeCli())
        preview = wb.booking_preview({"planId": str(PLAN_ID), "forwarderId": str(FORWARDER_ID)})
        self.assertTrue(preview["ready"])
        self.assertEqual(preview["payload"]["forwarderId"], FORWARDER_ID)
        self.assertFalse(preview["templateOrderNumber"])
        self.assertIn("通知人", " ".join(preview["warnings"]))


class FrontendContractTests(unittest.TestCase):
    def test_frontend_is_self_contained_and_keeps_safety_copy(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn("<!doctype html>", html.lower())
        self.assertNotIn("/*__APP_JS__*/", html)
        self.assertNotIn("__RENDER_FUNCTIONS__", html)
        self.assertNotIn("__EVENTS__", html)
        self.assertNotRegex(html, r'(?:src|href)="https?://')
        for phrase in (
            "在同一页接起来",
            "当前查询返回 0 条船期",
            "仅创建草稿 · 不自动提交",
            "不会写入 UAT",
            "尚未关联运单",
            "确认在 UAT 创建订舱单草稿",
            "同一条预览不会再次提交",
        ):
            self.assertIn(phrase, html)


if __name__ == "__main__":
    unittest.main(verbosity=2)
