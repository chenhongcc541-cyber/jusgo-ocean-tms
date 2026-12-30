import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlparse


ENTRY = Path(__file__).resolve().parents[1] / "scripts" / "jusgo-booking-uat"
CLI = runpy.run_path(str(ENTRY))["main"]
NS = CLI.__globals__
GATE = "https://uat.jusda.cloud/api"
AGENT = GATE + "/booking-digital-agent-service"
COLLAB = GATE + "/ai-booking-collaboration"
TOKEN = "fixture-token-not-real"
COMMANDS = (
    "entity-search", "entity-dropdown", "entity-match", "result-search",
    "supplier-search", "task-statistics", "task-monitor-search",
    "email-config-search", "order-search", "order-create",
    "order-detail", "order-status-count", "order-statistics", "order-recent-updated",
    "order-schedule-prefill", "receipt-list", "receipt-count", "receipt-detail",
    "progress-statistics", "progress-batch", "progress-order", "progress-overview",
    "booking-result",
    "shipment-detail", "shipment-full-detail", "shipment-list", "shipment-routes",
    "shipment-container-info", "shipment-packing-details", "shipment-si-vgm-search",
    "shipment-document-search", "shipment-node-search",
    "open-order-review", "node-search", "node-alerts", "node-operation-logs",
    "exception-nodes", "exception-suggestions", "node-definition-search",
    "node-definition-statistics", "node-definition-detail", "forwarder-search",
    "forwarder-detail", "forwarder-detail-by-email", "forwarder-common-emails",
    "mail-record-search", "mail-record-status-count", "mail-record-detail",
    "mail-record-booking-order", "trucking-order-list",
    "import-task-detail",
)
REGISTRY = json.loads(
    (Path(__file__).resolve().parents[1] / "scripts" / "write-registry.json").read_text(encoding="utf-8"))
WRITE_COMMANDS = tuple(item["command"] for item in REGISTRY["commands"])
COMMANDS = COMMANDS + WRITE_COMMANDS


def page(*items, total=None):
    return {"content": list(items), "totalElements": len(items) if total is None else total,
            "totalPages": 1, "size": 20, "number": 0, "last": True, "first": True, "empty": not items}


class Response(io.BytesIO):
    status = 200

    def __init__(self, payload):
        super().__init__(json.dumps(payload).encode())


class RawResponse(io.BytesIO):
    status = 200

    def __init__(self, raw):
        super().__init__(raw)


class CLIContract(unittest.TestCase):
    def invoke(self, args, payload=None, token=TOKEN, error=None, raw=None):
        out, err = io.StringIO(), io.StringIO()
        with patch.dict(os.environ, {"JUSGO_BOOKING_UAT_TOKEN": token}), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err), \
                patch("urllib.request.OpenerDirector.open") as http:
            if error is not None:
                http.side_effect = error
            elif raw is not None:
                http.return_value = RawResponse(raw)
            else:
                http.return_value = Response(payload)
            try:
                status = CLI(args)
            except SystemExit as exc:
                status = exc.code
        self.assertNotIn(TOKEN, out.getvalue() + err.getvalue())
        return status, out.getvalue(), err.getvalue(), http

    def assert_request(self, args, data, base, path, method, query=None, body=None):
        status, out, err, http = self.invoke(args, {"success": True, "data": data})
        self.assertEqual(status, 0, err)
        self.assertEqual(json.loads(out)["data"], data)
        req = http.call_args.args[0]
        self.assertEqual(req.full_url.split("?")[0], base + path)
        self.assertEqual(parse_qs(urlparse(req.full_url).query), query or {})
        self.assertEqual(req.get_method(), method)
        if body is None:
            self.assertIsNone(req.data)
            self.assertNotIn("Content-type", {k.title(): v for k, v in req.header_items()})
        else:
            self.assertEqual(json.loads(req.data), body)
            self.assertEqual(req.get_header("Content-type"), "application/json")
        self.assertEqual(req.get_header("Authorization"), "Bearer " + TOKEN)
        self.assertEqual(req.get_header("Clientid"), "jus_go")
        self.assertEqual(req.get_header("Accept"), "application/json")
        return req

    def test_entity_search_request_headers_and_body(self):
        data = page({"id": 1, "name": "船东A"}, total=1)
        args = ["entity-search", "--keyword", "船东A", "--status", "ENABLED",
                "--booking-method", "EDI", "--page", "0", "--size", "5",
                "--sort", "audit.createdTime,desc", "--sort", "id,asc"]
        status, out, _, http = self.invoke(args, {"success": True, "data": data})
        self.assertEqual((status, json.loads(out)["data"]), (0, data))
        req = http.call_args.args[0]
        self.assertEqual(req.full_url.startswith(AGENT + "/api/v1/booking-entities/search?"), True)
        self.assertEqual(parse_qs(urlparse(req.full_url).query),
                         {"page": ["0"], "size": ["5"],
                          "sort": ["audit.createdTime,desc", "id,asc"]})
        self.assertEqual(req.get_method(), "POST")
        self.assertEqual(json.loads(req.data),
                         {"keyword": "船东A", "status": "ENABLED", "bookingMethod": "EDI"})
        self.assertEqual(req.get_header("Authorization"), "Bearer " + TOKEN)
        self.assertEqual(req.get_header("Clientid"), "jus_go")
        self.assertEqual(req.get_header("Content-type"), "application/json")
        self.assertEqual(req.get_header("Accept"), "application/json")

        status, _, _, http = self.invoke(["entity-search"], {"success": True, "data": page()})
        self.assertEqual(status, 0)
        req = http.call_args.args[0]
        self.assertEqual(req.full_url, AGENT + "/api/v1/booking-entities/search")
        self.assertEqual(json.loads(req.data), {})

    def test_dropdown_and_match_requests(self):
        items = [{"code": "C1", "name": "主体A"}]
        status, out, _, http = self.invoke(
            ["entity-dropdown", "--keyword", "主体", "--status", "DISABLED", "--booking-method", "EMAIL"],
            {"success": True, "data": items})
        self.assertEqual((status, json.loads(out)["data"]), (0, items))
        req = http.call_args.args[0]
        self.assertEqual(req.full_url, AGENT + "/api/v1/booking-entities/dropdown")
        self.assertEqual(json.loads(req.data),
                         {"keyword": "主体", "status": "DISABLED", "bookingMethod": "EMAIL"})

        status, out, _, http = self.invoke(
            ["entity-match", "--code", "E1", "--carrier-code", "MSK", "--booking-method", "EDI"],
            {"success": True, "data": {"id": 9, "code": "E1", "portalPassword": "p@ss-1"}})
        self.assertEqual(status, 0)
        self.assertEqual(json.loads(out)["data"]["portalPassword"], "******")
        req = http.call_args.args[0]
        self.assertEqual(req.get_method(), "GET")
        self.assertIsNone(req.data)
        self.assertEqual(req.full_url.split("?")[0], AGENT + "/api/v1/booking-entities/match")
        self.assertEqual(parse_qs(urlparse(req.full_url).query),
                         {"code": ["E1"], "carrierCode": ["MSK"], "bookingMethod": ["EDI"]})

    def test_token_redaction_and_password_masking(self):
        data = page({"id": 1, "name": TOKEN, "portalPassword": TOKEN})
        status, out, _, _ = self.invoke(["entity-search"], {"success": True, "data": data})
        self.assertEqual(status, 0)
        item = json.loads(out)["data"]["content"][0]
        self.assertEqual(item["name"], "[REDACTED]")
        self.assertEqual(item["portalPassword"], "******")
        self.assertNotIn("p@ss-1", self.invoke(
            ["entity-match", "--code", "E1", "--carrier-code", "MSK", "--booking-method", "EDI"],
            {"success": True, "data": {"portalPassword": "p@ss-1"}})[1])

    def test_other_commands_route_and_payload(self):
        cases = (
            (["result-search", "--keyword", "BL1", "--type", "BL_NO", "--booking-method", "RPA",
              "--internal-status", "BOOKING_SUCCESS",
              "--created-time-from", "2026-01-01T00:00:00",
              "--created-time-to", "2026-02-01T00:00:00", "--page", "1", "--size", "20"],
             AGENT, "/api/v1/booking-results/search", {"page": ["1"], "size": ["20"]},
             {"keyword": "BL1", "type": "BL_NO", "bookingMethod": "RPA",
              "internalStatus": "BOOKING_SUCCESS", "createdTimeFrom": "2026-01-01T00:00:00",
              "createdTimeTo": "2026-02-01T00:00:00"}, page()),
            (["supplier-search", "--entity-type", "CARRIER", "--name", "马士基", "--code", "MSK",
              "--country", "CN", "--state", "GD", "--city", "深圳", "--contact", "张三",
              "--email", "a@b.c"],
             AGENT, "/api/v1/booking-suppliers/search", {},
             {"entityType": "CARRIER", "name": "马士基", "code": "MSK", "country": "CN",
              "state": "GD", "city": "深圳", "contact": "张三", "email": "a@b.c"}, page()),
            (["task-statistics", "--keyword", "ONE", "--type", "TASK_STATUS",
              "--task-status", "BOOKING_FAILED",
              "--created-time-from", "2026-01-01T00:00:00",
              "--created-time-to", "2026-02-01T00:00:00"],
             AGENT, "/api/v1/booking-tasks/statistics", {},
             {"keyword": "ONE", "type": "TASK_STATUS", "taskStatus": "BOOKING_FAILED",
              "createdTimeFrom": "2026-01-01T00:00:00", "createdTimeTo": "2026-02-01T00:00:00"}, {}),
            (["task-monitor-search", "--keyword", "ONE", "--type", "CARRIER_NAME",
              "--task-status", "PENDING", "--page", "0", "--size", "10"],
             AGENT, "/api/v1/booking-tasks/monitor/search", {"page": ["0"], "size": ["10"]},
             {"keyword": "ONE", "type": "CARRIER_NAME", "taskStatus": "PENDING"}, page()),
            (["email-config-search", "--supplier-type", "CARRIER", "--supplier-keyword", "MSK",
              "--site", "SH", "--enabled", "false", "--page", "0", "--size", "10"],
             AGENT, "/api/v1/booking-email-configs/search", {"page": ["0"], "size": ["10"]},
             {"supplierType": "CARRIER", "supplierKeyword": "MSK", "site": "SH", "enabled": False}, page()),
            (["order-search", "--status", "BOOKING", "--statuses", "DRAFT", "--statuses", "INQUIRY",
              "--port-of-loading", "蛇口", "--port-of-discharge", "USLAX",
              "--etd-start", "2026-01-01T00:00:00", "--etd-end", "2026-02-01T00:00:00",
              "--created-time-start", "1700000000000", "--created-time-end", "1700086400000",
              "--order-number", "BK2026", "--po-number", "PO1", "--so-number", "SO1",
              "--forwarder-id", "123", "--forwarder-email", "f@b.c", "--carrier-name", "MSK",
              "--cy-cutoff-start", "2026-01-01T00:00:00", "--cy-cutoff-end", "2026-01-02T00:00:00",
              "--responsible-person", "张三", "--requirement-no", "REQ1",
              "--shipper-country-code", "CN", "--shipper-continent-name", "亚洲",
              "--consignee-country-code", "US", "--consignee-continent-name", "北美洲",
              "--branch", "深圳分公司",
              "--page", "0", "--size", "1", "--sort", "createdTime,desc"],
             COLLAB, "/booking-orders/search", {"page": ["0"], "size": ["1"], "sort": ["createdTime,desc"]},
             {"status": "BOOKING", "statuses": ["DRAFT", "INQUIRY"], "portOfLoading": "蛇口",
              "portOfDischarge": "USLAX", "etdStart": "2026-01-01T00:00:00",
              "etdEnd": "2026-02-01T00:00:00", "createdTimeStart": "1700000000000",
              "createdTimeEnd": "1700086400000", "orderNumber": "BK2026", "poNumber": "PO1",
              "soNumber": "SO1", "forwarderId": 123, "forwarderEmail": "f@b.c",
              "requirementNo": "REQ1", "carrierName": "MSK",
              "cyCutoffStart": "2026-01-01T00:00:00", "cyCutoffEnd": "2026-01-02T00:00:00",
              "responsiblePerson": "张三", "shipperCountryCode": "CN",
              "shipperContinentName": "亚洲", "consigneeCountryCode": "US",
              "consigneeContinentName": "北美洲", "branch": "深圳分公司"},
             page({"id": 1, "orderNumber": "BK2026"})),
        )
        for args, base, path, query, body, data in cases:
            with self.subTest(command=args[0]):
                status, out, err, http = self.invoke(args, {"success": True, "data": data})
                self.assertEqual(status, 0, err)
                self.assertEqual(json.loads(out)["data"], data)
                req = http.call_args.args[0]
                self.assertEqual(req.full_url.split("?")[0], base + path)
                self.assertEqual(parse_qs(urlparse(req.full_url).query), query)
                self.assertEqual(req.get_method(), "POST")
                if args[0] == "email-config-search":
                    self.assertIs(json.loads(req.data)["enabled"], False)
                else:
                    self.assertEqual(json.loads(req.data), body)

    def test_order_create_write_command(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "order.json"
            payload = {
                "shipperName": "测试货主", "portOfLoading": "CNSHK",
                "portOfDischarge": "USLAX", "forwarderId": 6190205942799024128,
                "containers": [{"containerNo": "TEST123"}], "isDirect": True,
                "totalGrossWeight": 12.5, "etd": "2026-12-31T00:00:00",
            }
            path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
            self.assert_request(["order-create", "--file", str(path), "--confirm"],
                                123456789, COLLAB, "/booking-orders/create", "POST",
                                None, dict(payload, submit=False))
            self.assert_request(
                ["order-create", "--json", json.dumps({"remarks": "测试建单"}), "--submit", "--confirm"],
                987654321, COLLAB, "/booking-orders/create", "POST", None,
                {"remarks": "测试建单", "submit": True})
            self.assert_request(
                ["order-create", "--json",
                 json.dumps({"marks": "M", "submit": True, "receipt": {"code": "CY"}}),
                 "--submit", "--confirm"],
                5, COLLAB, "/booking-orders/create", "POST", None,
                {"marks": "M", "submit": True, "receipt": {"code": "CY"}})
        for args, error in (
            (["order-create", "--json", '{"marks":"M"}'], "CONFIRM_REQUIRED"),
            (["order-create", "--confirm"], "MISSING_PAYLOAD"),
            (["order-create", "--file", "/tmp/a.json", "--json", "{}", "--confirm"], "MISSING_PAYLOAD"),
            (["order-create", "--json", "{}", "--confirm"], "EMPTY_PAYLOAD"),
            (["order-create", "--json", "{not json", "--confirm"], "INVALID_PAYLOAD"),
            (["order-create", "--json", "[]", "--confirm"], "INVALID_PAYLOAD"),
            (["order-create", "--json", '{"bogus":1}', "--confirm"], "UNKNOWN_FIELD"),
            (["order-create", "--json", '{"shipperId":"x"}', "--confirm"], "INVALID_FIELD_TYPE"),
            (["order-create", "--json", '{"shipperId":true}', "--confirm"], "INVALID_FIELD_TYPE"),
            (["order-create", "--json", '{"containers":{}}', "--confirm"], "INVALID_FIELD_TYPE"),
            (["order-create", "--json", '{"submit":true}', "--confirm"], "SUBMIT_FLAG_REQUIRED"),
            (["order-create", "--json", '{"totalVolume":"3.6"}', "--confirm"], "INVALID_FIELD_TYPE"),
        ):
            status, out, err, http = self.invoke(args)
            self.assertEqual(status, 2, args)
            self.assertFalse(out)
            self.assertEqual(json.loads(err)["error"], error, args)
            http.assert_not_called()

    def test_write_registry_inventory(self):
        self.assertEqual(len(COMMANDS), 208)
        self.assertEqual(len(set(COMMANDS)), 208)
        self.assertEqual(len(WRITE_COMMANDS), 157)
        self.assertEqual(len(REGISTRY["schemas"]), 75)
        self.assertEqual(sum(1 for c in REGISTRY["commands"] if c.get("force")), 41)
        self.assertEqual(sum(1 for c in REGISTRY["commands"] if c.get("integration")), 38)

    def test_write_command_requests(self):
        self.assert_request(["order-submit", "--id", "6191764002315190272", "--confirm"],
                            None, COLLAB, "/booking-orders/6191764002315190272/submit", "POST")
        self.assert_request(["order-delete", "--id", "5", "--confirm", "--force"],
                            None, COLLAB, "/booking-orders/5", "DELETE")
        self.assert_request(
            ["document-config-active", "--id", "5", "--is-active", "false", "--confirm"],
            None, COLLAB, "/document-config/5/active", "PUT", {"isActive": ["false"]})
        receipt = {"receiptType": "ACCEPT", "forwarderName": "货代A", "portOfLoading": "CNSHK",
                   "polServiceType": "CY", "portOfDischarge": "USLAX", "podServiceType": "CY",
                   "etd": "2026-12-31", "isDirect": True, "transitDays": 12}
        self.assert_request(
            ["receipt-create", "--booking-order-id", "10", "--json", json.dumps(receipt, ensure_ascii=False),
             "--confirm"],
            {"id": 100}, COLLAB, "/booking-orders-receipt/10/create", "POST", None, receipt)
        self.assert_request(
            ["mail-record-update-by-mail", "--mail-id", "<abc@def>", "--confirm",
             "--json", '{"mailSubject":"订舱委托"}'],
            None, COLLAB, "/mail-analysis-records/mail/%3Cabc%40def%3E", "PUT", None,
            {"mailSubject": "订舱委托"})
        self.assert_request(
            ["person-cash-work", "--id", "1", "--cash", "12.5", "--confirm"],
            None, COLLAB, "/person/1/cash/12.5/do-work", "PUT")
        self.assert_request(
            ["warning-rule-item-import", "--confirm", "--json", '{"file":"UEsDB"}'],
            None, COLLAB, "/warning-rules/import-warning-rule-item", "POST", None,
            {"file": "UEsDB"})
        self.assert_request(
            ["order-prompt", "--id", "5", "--confirm", "--json", "[1, 2]"],
            None, COLLAB, "/booking-orders/5/prompt", "POST", None, [1, 2])
        cost = [{"feeItemCode": "THC", "billingQuantity": 2.5, "confirm": True}]
        self.assert_request(
            ["order-confirm", "--id", "5", "--receipt-id", "9", "--confirm", "--json",
             json.dumps(cost)],
            None, COLLAB, "/booking-orders/5/confirm/9", "POST", None, cost)
        node_times = [{"nodeCode": "ATD", "actualTime": "2026-01-01T00:00:00"}]
        self.assert_request(
            ["external-data-node-times-update", "--biz-type", "SHIPMENT", "--biz-id", "9",
             "--confirm", "--json", json.dumps(node_times)],
            None, COLLAB, "/external-data/SHIPMENT/9/nodes/batch-update", "POST", None, node_times)
        self.assert_request(
            ["external-data-ata", "--biz-type", "SHIPMENT", "--biz-id", "9",
             "--ata", "2026-01-02T03:04:05", "--source", "UAT", "--confirm"],
            None, COLLAB, "/external-data/SHIPMENT/9/ata", "POST",
            {"ata": ["2026-01-02T03:04:05"], "source": ["UAT"]})
        self.assert_request(
            ["order-forwarder-status-update", "--booking-order-id", "10", "--forwarder-id", "20",
             "--status", "ACCEPTED", "--confirm"],
            None, COLLAB, "/booking-orders/10/forwarders/20/status/ACCEPTED", "PUT")
        self.assert_request(
            ["document-checklist-notify-forwarder", "--checklist-item-id", "7", "--shipment-id", "9",
             "--confirm", "--force", "--json", '{"forwarderEmail":"f@b.c"}'],
            None, COLLAB, "/documents/checklist/7/notify-forwarder", "POST",
            {"shipmentId": ["9"]}, {"forwarderEmail": "f@b.c"})

        status, out, err, http = self.invoke(
            ["si-vgm-action", "--id", "7", "--idempotency-key", "key-123", "--confirm",
             "--json", '{"decision":"ACCEPT","documentType":"SI","version":"1"}'],
            {"success": True, "data": {"actionId": 1}})
        self.assertEqual(status, 0, err)
        self.assertEqual(json.loads(out)["data"], {"actionId": 1})
        req = http.call_args.args[0]
        self.assertEqual(req.get_method(), "POST")
        self.assertEqual(req.full_url.split("?")[0],
                         COLLAB + "/shipments/7/si-vgm/confirmations/actions")
        self.assertEqual(req.get_header("Idempotency-key"), "key-123")
        self.assertEqual(json.loads(req.data),
                         {"decision": "ACCEPT", "documentType": "SI", "version": "1"})
        self.assertEqual(req.get_header("Content-type"), "application/json")

        xml = "<Manifest><Header id=\"1\"/></Manifest>"
        status, out, err, http = self.invoke(
            ["shipment-sea-waybill-create", "--confirm", "--json", xml],
            {"success": True, "data": {"taskId": 3}})
        self.assertEqual(status, 0, err)
        self.assertEqual(json.loads(out)["data"], {"taskId": 3})
        req = http.call_args.args[0]
        self.assertEqual(req.get_method(), "POST")
        self.assertEqual(req.full_url, COLLAB + "/shipments/sea-waybill/create")
        self.assertEqual(req.data, xml.encode("utf-8"))
        self.assertEqual(req.get_header("Content-type"), "application/xml")

    def test_write_command_response_handling(self):
        status, out, err, _ = self.invoke(["order-submit", "--id", "1", "--confirm"],
                                          {"success": True})
        self.assertEqual(status, 0, err)
        self.assertEqual(json.loads(out), {"success": True, "data": None})
        status, out, _, _ = self.invoke(["order-submit", "--id", "1", "--confirm"],
                                        {"success": True, "data": {"portalPassword": "p@ss-1"}})
        self.assertEqual(status, 0)
        self.assertEqual(json.loads(out)["data"], {"portalPassword": "******"})
        status, out, _, _ = self.invoke(["order-submit", "--id", "1", "--confirm"],
                                        {"success": True, "data": "DONE"})
        self.assertEqual((status, json.loads(out)["data"]), (0, "DONE"))
        status, out, err, http = self.invoke(
            ["order-submit", "--id", "1", "--confirm"],
            {"success": False, "errorCode": "ORDER_STATUS_INVALID", "message": "状态不允许", "errorType": "BIZ"})
        self.assertEqual(status, 4)
        self.assertFalse(out)
        self.assertIn("ORDER_STATUS_INVALID", json.loads(err)["message"])
        http.assert_called_once()
        status, _, _, http = self.invoke(
            ["order-submit", "--id", "1", "--confirm"],
            error=HTTPError(COLLAB, 404, TOKEN, {}, io.BytesIO()))
        self.assertEqual(status, 4)
        http.assert_called_once()
        status, _, _, _ = self.invoke(["order-submit", "--id", "1", "--confirm"], raw=b"{not json")
        self.assertEqual(status, 5)

    def test_write_command_body_and_gate_validation(self):
        with tempfile.TemporaryDirectory() as tmp:
            big = Path(tmp) / "big.json"
            big.write_text('{"remarks":"' + "x" * (1024 * 1024) + '"}', encoding="utf-8")
            status, out, err, http = self.invoke(
                ["receipt-create", "--booking-order-id", "1", "--file", str(big), "--confirm"])
            self.assertEqual(status, 2)
            self.assertFalse(out)
            self.assertEqual(json.loads(err)["error"], "PAYLOAD_TOO_LARGE")
            http.assert_not_called()
        valid_receipt = {"receiptType": "ACCEPT", "etd": "2026-12-31", "forwarderName": "F",
                         "podServiceType": "CY", "polServiceType": "CY",
                         "portOfDischarge": "USLAX", "portOfLoading": "CNSHK"}
        for args, error in (
            (["order-submit", "--id", "1"], "CONFIRM_REQUIRED"),
            (["order-delete", "--id", "1", "--confirm"], "FORCE_REQUIRED"),
            (["order-delete", "--id", "1", "--force"], "CONFIRM_REQUIRED"),
            (["order-cancel", "--id", "1", "--confirm"], "FORCE_REQUIRED"),
            (["document-batch-seal", "--confirm"], "FORCE_REQUIRED"),
            (["document-batch-seal", "--confirm", "--force"], "MISSING_PAYLOAD"),
            (["receipt-create", "--booking-order-id", "1", "--confirm"], "MISSING_PAYLOAD"),
            (["receipt-create", "--booking-order-id", "1", "--confirm", "--json", "{}", "--file", "a.json"],
             "MISSING_PAYLOAD"),
            (["receipt-create", "--booking-order-id", "1", "--confirm", "--json", "{}"], "EMPTY_PAYLOAD"),
            (["receipt-create", "--booking-order-id", "1", "--confirm", "--json", "[]"], "INVALID_PAYLOAD"),
            (["receipt-create", "--booking-order-id", "1", "--confirm", "--json", "{bad"], "INVALID_PAYLOAD"),
            (["receipt-create", "--booking-order-id", "1", "--confirm", "--json", '{"isDirect":NaN}'],
             "INVALID_PAYLOAD"),
            (["receipt-create", "--booking-order-id", "1", "--confirm", "--json",
              '{"receiptType":"ACCEPT","bogus":1}'], "UNKNOWN_FIELD"),
            (["receipt-create", "--booking-order-id", "1", "--confirm", "--json",
              '{"receiptType":"ACCEPT"}'], "MISSING_FIELD"),
            (["receipt-create", "--booking-order-id", "1", "--confirm", "--json",
              json.dumps(dict(valid_receipt, isDirect="yes"))], "INVALID_FIELD_TYPE"),
            (["receipt-create", "--booking-order-id", "1", "--confirm", "--json",
              json.dumps(dict(valid_receipt, transitDays=True))], "INVALID_FIELD_TYPE"),
            (["receipt-create", "--booking-order-id", "1", "--confirm", "--json",
              '{"receiptType":null}'], "MISSING_FIELD"),
            (["receipt-create", "--booking-order-id", "1", "--confirm",
              "--file", "/nonexistent-folder/receipt.json"], "PAYLOAD_READ_FAILED"),
            (["order-confirm", "--id", "1", "--receipt-id", "2", "--confirm", "--json", "{}"],
             "INVALID_PAYLOAD"),
            (["order-confirm", "--id", "1", "--receipt-id", "2", "--confirm", "--json", "[]"],
             "EMPTY_PAYLOAD"),
            (["order-confirm", "--id", "1", "--receipt-id", "2", "--confirm", "--json", '["x"]'],
             "INVALID_PAYLOAD"),
            (["order-confirm", "--id", "1", "--receipt-id", "2", "--confirm", "--json", '[{"bogus":1}]'],
             "UNKNOWN_FIELD"),
            (["order-confirm", "--id", "1", "--receipt-id", "2", "--confirm", "--json",
              '[{"feeItemCode":1}]'], "INVALID_FIELD_TYPE"),
            (["order-prompt", "--id", "1", "--confirm", "--json", '["1"]'], "INVALID_FIELD_TYPE"),
            (["order-prompt", "--id", "1", "--confirm", "--json", "[-1]"], "INVALID_FIELD_TYPE"),
            (["order-prompt", "--id", "1", "--confirm", "--json", "[true]"], "INVALID_FIELD_TYPE"),
            (["external-data-node-times-update", "--biz-type", "SHIPMENT", "--biz-id", "1",
              "--confirm", "--json", '[{"plannedTime":"2026-01-01T00:00:00"}]'], "MISSING_FIELD"),
            (["shipment-container-update", "--shipment-id", "1", "--confirm", "--json", '["x"]'],
             "INVALID_PAYLOAD"),
            (["shipment-sea-waybill-create", "--confirm", "--json", "   "], "EMPTY_PAYLOAD"),
            (["warning-rule-item-import", "--confirm", "--json", "{}"], "EMPTY_PAYLOAD"),
            (["warning-rule-item-import", "--confirm", "--json", '{"file":null}'], "MISSING_FIELD"),
            (["warning-rule-item-import", "--confirm", "--json", '{"file":1}'], "INVALID_FIELD_TYPE"),
            (["warning-rule-item-import", "--confirm", "--json", '{"file":"x","extra":1}'], "UNKNOWN_FIELD"),
            (["si-vgm-action", "--id", "1", "--idempotency-key", "k", "--confirm", "--json",
              '{"decision":"ACCEPT"}'], "MISSING_FIELD"),
        ):
            status, out, err, http = self.invoke(args)
            self.assertEqual(status, 2, args)
            self.assertFalse(out, args)
            self.assertEqual(json.loads(err)["error"], error, args)
            http.assert_not_called()

    def test_collab_order_queries(self):
        self.assert_request(["order-detail", "--id", "6191764002315190272"],
                            {"id": 6191764002315190272}, COLLAB,
                            "/booking-orders/6191764002315190272", "GET")
        status, out, _, _ = self.invoke(["order-detail", "--id", "6191764002315190272"],
                                        {"success": True, "data": {"id": 1}})
        self.assertEqual(status, 0)
        self.assert_request(["order-status-count", "--status", "DRAFT", "--statuses", "CLOSED",
                             "--port-of-loading", "蛇口", "--requirement-no", "REQ1",
                             "--branch", "深圳分公司", "--forwarder-id", "123"],
                            {"draftCount": 55, "totalCount": 179}, COLLAB,
                            "/booking-orders/status-count", "POST", {},
                            {"status": "DRAFT", "statuses": ["CLOSED"], "portOfLoading": "蛇口",
                             "forwarderId": 123, "requirementNo": "REQ1", "branch": "深圳分公司"})
        self.assert_request(["order-statistics"], {"currentMonthOrderCount": 10}, COLLAB,
                            "/booking-orders/statistics", "GET")
        self.assert_request(["order-recent-updated", "--date", "2026-12-28", "--limit", "3"],
                            page({"id": 1}, total=91), COLLAB, "/booking-orders/recent-updated",
                            "GET", {"date": ["2026-12-28"], "limit": ["3"]})
        self.assert_request(["order-schedule-prefill", "--solution-code", "SOL-01"],
                            {"orderNumber": "BK1"}, COLLAB, "/booking-orders/schedule-prefill",
                            "GET", {"solutionCode": ["SOL-01"]})

    def test_collab_receipts(self):
        groups = [{"forwarderId": 1, "forwarderName": "货代A", "receipts": []}]
        self.assert_request(["receipt-list", "--booking-order-id", "10", "--receipt-type", "ACCEPT"],
                            groups, COLLAB, "/booking-orders-receipt/10/list", "GET",
                            {"receiptType": ["ACCEPT"]})
        status, out, _, _ = self.invoke(["receipt-count", "--booking-order-id", "10"],
                                        {"success": True, "data": 3})
        self.assertEqual((status, json.loads(out)["data"]), (0, 3))
        self.assert_request(["receipt-detail", "--booking-order-id", "10", "--receipt-id", "20"],
                            {"id": 20, "receiptType": "ACCEPT"}, COLLAB,
                            "/booking-orders-receipt/10/20", "GET")

    def test_collab_progress_queries(self):
        summary = {"totalBookings": 2, "completedBookings": 1}
        req = self.assert_request(
            ["progress-statistics", "--booking-order-ids", "1,2", "--booking-order-ids", "3"],
            summary, COLLAB, "/tracking-progress/booking-orders/transport-progress/statistics",
            "POST", {}, {"bookingOrderIds": [1, 2, 3]})
        self.assertEqual(req.get_header("Content-type"), "application/json")
        items = [{"bookingOrderId": 1, "status": "NO_SHIPMENTS"}]
        self.assert_request(["progress-batch", "--booking-order-ids", "1"], items, COLLAB,
                            "/tracking-progress/booking-orders/transport-progress/batch", "POST",
                            {}, {"bookingOrderIds": [1]})
        self.assert_request(["progress-order", "--booking-order-id", "1"], items[0], COLLAB,
                            "/tracking-progress/booking-order/1/transport-progress", "GET")
        self.assert_request(["progress-overview", "--biz-type", "SHIPMENT", "--biz-id", "9"],
                            {"shipmentId": 9, "progress": 7.14}, COLLAB,
                            "/tracking-progress/business-nodes/SHIPMENT/9/progress-overview", "GET")

    def test_collab_booking_result(self):
        result = {"shipmentId": 6191800561076813824, "soNumber": "OOLU2168202550",
                  "containerCostGroups": None, "mailRecord": {"mailId": 1, "subject": "Re: 船期"}}
        self.assert_request(["booking-result", "--shipment-id", "6191800561076813824"],
                            result, COLLAB, "/shipments/booking-result", "GET",
                            {"shipmentId": ["6191800561076813824"]})
        self.assert_request(["booking-result", "--booking-order-id", "6191764002315190272"],
                            result, COLLAB, "/shipments/booking-result", "GET",
                            {"bookingOrderId": ["6191764002315190272"]})
        self.assert_request(["booking-result", "--shipment-id", "6191800561076813824",
                             "--booking-order-id", "6191764002315190272"],
                            result, COLLAB, "/shipments/booking-result", "GET",
                            {"shipmentId": ["6191800561076813824"],
                             "bookingOrderId": ["6191764002315190272"]})

    def test_collab_shipment_queries(self):
        self.assert_request(["shipment-detail", "--shipment-id", "9"],
                            {"id": 9, "status": "BOOKED"}, COLLAB, "/shipments/detail", "GET",
                            {"shipmentId": ["9"]})
        self.assert_request(["shipment-detail", "--booking-order-id", "10"],
                            {"id": 9}, COLLAB, "/shipments/detail", "GET",
                            {"bookingOrderId": ["10"]})
        self.assert_request(["shipment-full-detail", "--shipment-id", "9",
                             "--booking-order-id", "10"],
                            {"id": 9, "containers": []}, COLLAB, "/shipments/full-detail", "GET",
                            {"shipmentId": ["9"], "bookingOrderId": ["10"]})
        self.assert_request(["shipment-list", "--status", "BOOKED", "--forwarder-id", "12",
                             "--page", "0", "--size", "3", "--sort", "etd,desc"],
                            page({"id": 9}), COLLAB, "/shipments/list", "GET",
                            {"status": ["BOOKED"], "forwarderId": ["12"], "page": ["0"],
                             "size": ["3"], "sort": ["etd,desc"]})
        self.assert_request(["shipment-routes"],
                            [{"portOfLoading": "CNYTN", "portOfDischarge": "USLGB"}],
                            COLLAB, "/shipments/routes", "GET")
        self.assert_request(["shipment-container-info", "--shipment-id", "9", "--page", "0",
                             "--size", "2"],
                            {"shipmentId": 9, "containers": []}, COLLAB,
                            "/shipments/container-info", "GET",
                            {"shipmentId": ["9"], "page": ["0"], "size": ["2"]})
        self.assert_request(["shipment-packing-details", "--shipment-id", "9",
                             "--container-id", "77", "--page", "0", "--size", "2"],
                            {"shipmentId": 9, "items": {}}, COLLAB,
                            "/shipments/packing-details", "GET",
                            {"shipmentId": ["9"], "containerId": ["77"], "page": ["0"],
                             "size": ["2"]})
        si_body = {"shipperCountryCode": "CN", "shipperContinentName": "亚洲",
                   "consigneeCountryCode": "US", "consigneeContinentName": "北美洲",
                   "branch": "深圳分公司", "keyword": "BK", "consigneeName": "ACME",
                   "pol": "YTN", "pod": "LGB", "vesselVoyage": "CARNATION",
                   "soNumber": "SO1", "mblNumber": "MBL1", "bookingNumber": "BK1",
                   "siCutOffStart": "2026-01-01T00:00:00", "siCutOffEnd": "2026-01-02T00:00:00",
                   "vgmCutOffStart": "2026-01-03T00:00:00", "vgmCutOffEnd": "2026-01-04T00:00:00",
                   "checkedShipmentNumbers": ["BK1-01", "BK2-01"]}
        self.assert_request(
            ["shipment-si-vgm-search", "--shipper-country-code", "CN",
             "--shipper-continent-name", "亚洲", "--consignee-country-code", "US",
             "--consignee-continent-name", "北美洲", "--branch", "深圳分公司", "--keyword", "BK",
             "--consignee-name", "ACME", "--pol", "YTN", "--pod", "LGB",
             "--vessel-voyage", "CARNATION", "--so-number", "SO1", "--mbl-number", "MBL1",
             "--booking-number", "BK1", "--si-cutoff-start", "2026-01-01T00:00:00",
             "--si-cutoff-end", "2026-01-02T00:00:00", "--vgm-cutoff-start", "2026-01-03T00:00:00",
             "--vgm-cutoff-end", "2026-01-04T00:00:00", "--checked-shipment-numbers", "BK1-01",
             "--checked-shipment-numbers", "BK2-01", "--page", "0", "--size", "5"],
            page({"id": 9}), COLLAB, "/shipments/si-vgm/search", "POST",
            {"page": ["0"], "size": ["5"]}, si_body)
        self.assert_request(
            ["shipment-document-search", "--shipment-number", "BK1-01", "--booking-number", "BK1",
             "--pol", "YTN", "--pod", "LGB", "--update-time-start", "2026-01-01T00:00:00",
             "--update-time-end", "2026-01-02T00:00:00", "--stage", "SI", "--alert-level", "HIGH",
             "--page", "1", "--size", "4"],
            page({"id": 9}), COLLAB, "/shipments/documents/search", "POST",
            {"page": ["1"], "size": ["4"]},
            {"shipmentNumber": "BK1-01", "bookingNumber": "BK1", "pol": "YTN", "pod": "LGB",
             "updateTimeStart": "2026-01-01T00:00:00", "updateTimeEnd": "2026-01-02T00:00:00",
             "stage": "SI", "alertLevel": "HIGH"})
        self.assert_request(
            ["shipment-node-search", "--booking-number", "BK1", "--port-of-loading", "YTN",
             "--port-of-discharge", "LGB", "--etd-start", "2026-01-01T00:00:00",
             "--etd-end", "2026-01-02T00:00:00", "--eta-start", "2026-02-01T00:00:00",
             "--eta-end", "2026-02-02T00:00:00", "--atd-start", "2026-01-03T00:00:00",
             "--atd-end", "2026-01-04T00:00:00", "--ata-start", "2026-02-03T00:00:00",
             "--ata-end", "2026-02-04T00:00:00", "--update-time-start", "2026-01-05T00:00:00",
             "--update-time-end", "2026-01-06T00:00:00", "--page", "0", "--size", "5"],
            page({"shipmentId": 9, "nodeInstances": []}), COLLAB,
            "/shipments/booking-nodes/search", "POST", {"page": ["0"], "size": ["5"]},
            {"bookingNumber": "BK1", "portOfLoading": "YTN", "portOfDischarge": "LGB",
             "etdStart": "2026-01-01T00:00:00", "etdEnd": "2026-01-02T00:00:00",
             "etaStart": "2026-02-01T00:00:00", "etaEnd": "2026-02-02T00:00:00",
             "atdStart": "2026-01-03T00:00:00", "atdEnd": "2026-01-04T00:00:00",
             "ataStart": "2026-02-03T00:00:00", "ataEnd": "2026-02-04T00:00:00",
             "updateTimeStart": "2026-01-05T00:00:00", "updateTimeEnd": "2026-01-06T00:00:00"})
        status, _, err, http = self.invoke(["shipment-detail"])
        self.assertEqual(status, 2)
        self.assertEqual(json.loads(err)["error"], "MISSING_PARAM")
        http.assert_not_called()

    def test_collab_mail_records_and_trucking(self):
        mail_body = {"keyword": "BK", "receiveTimeStart": "2026-01-01T00:00:00",
                     "receiveTimeEnd": "2026-01-02T00:00:00", "aiConfidenceLevel": "HIGH",
                     "processingStatus": "PENDING", "senderEmail": "a@b.c"}
        self.assert_request(
            ["mail-record-search", "--keyword", "BK", "--receive-time-start", "2026-01-01T00:00:00",
             "--receive-time-end", "2026-01-02T00:00:00", "--ai-confidence-level", "HIGH",
             "--processing-status", "PENDING", "--sender-email", "a@b.c",
             "--page", "0", "--size", "2"],
            page({"id": 1, "mailSubject": "订舱委托"}), COLLAB,
            "/mail-analysis-records/page-search", "POST", {"page": ["0"], "size": ["2"]}, mail_body)
        self.assert_request(
            ["mail-record-status-count", "--processing-status", "PENDING"],
            {"pendingCount": 16, "createdCount": 1, "ignoredCount": 1, "totalCount": 18},
            COLLAB, "/mail-analysis-records/status-count", "POST", {},
            {"processingStatus": "PENDING"})
        self.assert_request(["mail-record-detail", "--id", "6196910412517998593"],
                            {"id": 6196910412517998593, "processingStatus": "PENDING"}, COLLAB,
                            "/mail-analysis-records/6196910412517998593", "GET")
        self.assert_request(["mail-record-booking-order", "--id", "6196910412517998593"],
                            {"orderNumber": None, "mailAnalysisRecordId": 6196910412517998593},
                            COLLAB, "/mail-analysis-records/6196910412517998593/booking-order", "GET")
        self.assert_request(["trucking-order-list", "--booking-order-id", "10"],
                            [{"id": 1, "truckingOrderNo": "PX-20261116-0002"}], COLLAB,
                            "/trucking-orders/list", "GET", {"bookingOrderId": ["10"]})
        self.assert_request(["trucking-order-list", "--shipment-id", "9", "--booking-order-id", "10"],
                            [], COLLAB, "/trucking-orders/list", "GET",
                            {"shipmentId": ["9"], "bookingOrderId": ["10"]})

    def test_collab_business_nodes(self):
        self.assert_request(["open-order-review", "--id", "5"], {"orderNumber": "BK1"}, COLLAB,
                            "/open/booking-order/review", "POST", {}, {"id": 5})
        node_body = {"bizType": "BOOKING", "bizId": 7, "nodeCode": "DRAFT", "nodeName": "草稿",
                     "nodeCategory": "BOOKING", "nodeStatus": "IN_PROGRESS",
                     "nodeStatuses": ["IN_PROGRESS", "COMPLETED"], "isMandatory": True,
                     "plannedTimeStart": "2026-01-01T00:00:00", "plannedTimeEnd": "2026-01-02T00:00:00",
                     "actualTimeStart": "2026-01-03T00:00:00", "actualTimeEnd": "2026-01-04T00:00:00",
                     "operatorUserName": "张三", "createdTimeStart": "2026-01-05T00:00:00",
                     "createdTimeEnd": "2026-01-06T00:00:00"}
        req = self.assert_request(
            ["node-search", "--biz-type", "BOOKING", "--biz-id", "7", "--node-code", "DRAFT",
             "--node-name", "草稿", "--node-category", "BOOKING", "--node-status", "IN_PROGRESS",
             "--node-statuses", "IN_PROGRESS", "--node-statuses", "COMPLETED",
             "--is-mandatory", "true", "--planned-time-start", "2026-01-01T00:00:00",
             "--planned-time-end", "2026-01-02T00:00:00", "--actual-time-start", "2026-01-03T00:00:00",
             "--actual-time-end", "2026-01-04T00:00:00", "--operator-user-name", "张三",
             "--created-time-start", "2026-01-05T00:00:00", "--created-time-end", "2026-01-06T00:00:00",
             "--page", "0", "--size", "3", "--sort", "nodeSequence,ASC"],
            page({"nodeCode": "DRAFT"}, total=9848), COLLAB, "/business-nodes/search", "POST",
            {"page": ["0"], "size": ["3"], "sort": ["nodeSequence,ASC"]}, node_body)
        self.assertIs(json.loads(req.data)["isMandatory"], True)
        self.assert_request(["node-alerts", "--shipment-id", "9", "--booking-order-id", "10",
                             "--biz-type", "SHIPMENT"],
                            {"bookingOrderId": 10, "businessNodes": []}, COLLAB,
                            "/business-nodes/nodes-with-alerts", "GET",
                            {"shipmentId": ["9"], "bookingOrderId": ["10"], "bizType": ["SHIPMENT"]})
        self.assert_request(["node-alerts"], {}, COLLAB, "/business-nodes/nodes-with-alerts", "GET")
        self.assert_request(["node-operation-logs", "--biz-type", "BOOKING", "--biz-id", "7",
                             "--node-code", "DRAFT"], [], COLLAB,
                            "/business-nodes/BOOKING/7/nodes/DRAFT/operation-logs", "GET")
        self.assert_request(["exception-nodes", "--biz-type", "SHIPMENT", "--biz-id", "9"], [],
                            COLLAB, "/business-nodes/SHIPMENT/9/exception-nodes", "GET")
        self.assert_request(["exception-suggestions", "--biz-type", "SHIPMENT", "--biz-id", "9",
                             "--node-code", "BOOKING_CONFIRM"], {"suggestions": []}, COLLAB,
                            "/business-nodes/SHIPMENT/9/nodes/BOOKING_CONFIRM/exception-suggestions",
                            "GET")
        req = self.assert_request(
            ["node-definition-search", "--cargo-type", "FCL", "--is-active", "false",
             "--node-code", "DRAFT", "--node-name", "草稿", "--node-name-en", "Draft",
             "--node-category", "BOOKING", "--applicable-stage", "PRE_SHIPMENT",
             "--is-mandatory", "true", "--page", "0", "--size", "5", "--sort", "nodeSequence,ASC"],
            page({"nodeCode": "DRAFT"}, total=158), COLLAB, "/business-node-definitions/search",
            "POST", {"page": ["0"], "size": ["5"], "sort": ["nodeSequence,ASC"]},
            {"cargoType": "FCL", "isActive": False, "nodeCode": "DRAFT", "nodeName": "草稿",
             "nodeNameEn": "Draft", "nodeCategory": "BOOKING", "applicableStage": "PRE_SHIPMENT",
             "isMandatory": True})
        self.assertIs(json.loads(req.data)["isActive"], False)
        self.assert_request(["node-definition-statistics"], {"totalDefinitions": 158}, COLLAB,
                            "/business-node-definitions/statistics", "GET")
        self.assert_request(["node-definition-detail", "--node-def-id", "6014157363681530020"],
                            {"nodeCode": "BOOKING_CONFIRM"}, COLLAB,
                            "/business-node-definitions/6014157363681530020", "GET")

    def test_collab_forwarders_and_import_task(self):
        self.assert_request(
            ["forwarder-search", "--company-name", "富泰通", "--contact-person", "张",
             "--contact-phone", "138", "--email", "a@b.c", "--keyword", "富泰",
             "--company-type", "FORWARDER", "--collaboration-mode", "EMAIL_COLLABORATION",
             "--page", "0", "--size", "2"],
            page({"id": 1, "companyName": "富泰通"}, total=22), COLLAB,
            "/forwarder-companies/page-search", "POST", {"page": ["0"], "size": ["2"]},
            {"companyName": "富泰通", "contactPerson": "张", "contactPhone": "138",
             "email": "a@b.c", "keyword": "富泰", "companyType": "FORWARDER",
             "collaborationMode": "EMAIL_COLLABORATION"})
        self.assert_request(["forwarder-detail", "--id", "6090611286199595008"],
                            {"id": 6090611286199595008}, COLLAB,
                            "/forwarder-companies/detail/6090611286199595008", "GET")
        self.assert_request(["forwarder-detail-by-email", "--email", "tang_c_c@163.com"],
                            {"id": 1}, COLLAB, "/forwarder-companies/detail/by-email", "GET",
                            {"email": ["tang_c_c@163.com"]})
        self.assert_request(["forwarder-common-emails", "--company-type", "FORWARDER", "--limit", "3"],
                            ["a@b.c", "d@e.f"], COLLAB,
                            "/forwarder-companies/common-emails/FORWARDER", "GET", {"limit": ["3"]})
        self.assert_request(["import-task-detail", "--id", "1"],
                            {"status": "CREATED", "data": "1", "progress": None}, COLLAB,
                            "/import-tasks/1", "GET")

    def test_response_shape_validation(self):
        for payload in (
            {"success": True, "data": {"content": [], "totalElements": 0}},
        ):
            status, _, _, _ = self.invoke(["entity-search"], payload)
            self.assertEqual(status, 0)
        for payload in (
            {"success": True, "data": {"content": "x", "totalElements": 0}},
            {"success": True, "data": {"content": ["x"], "totalElements": 1}},
            {"success": True, "data": {"content": []}},
            {"success": True, "data": {"content": [], "totalElements": -1}},
            {"success": True, "data": {"content": [], "totalElements": True}},
            {"success": True, "data": {"content": [], "totalElements": "1"}},
            {"success": True, "data": []},
            {"success": True, "data": None},
            {"success": True},
            {"not_success": True},
        ):
            status, out, _, _ = self.invoke(["entity-search"], payload)
            self.assertEqual(status, 5)
            self.assertFalse(out)
        for command, payload in (
            ("entity-dropdown", {"success": True, "data": {}}),
            ("entity-dropdown", {"success": True, "data": ["x"]}),
            ("entity-match", {"success": True, "data": []}),
            ("task-statistics", {"success": True, "data": []}),
            ("supplier-search", {"success": True, "data": {"content": ["x"], "totalElements": 1}}),
            ("receipt-count", {"success": True, "data": True}),
            ("receipt-count", {"success": True, "data": "3"}),
            ("receipt-count", {"success": True, "data": -1}),
            ("receipt-count", {"success": True, "data": {"count": 3}}),
            ("receipt-list", {"success": True, "data": {}}),
            ("receipt-list", {"success": True, "data": ["x"]}),
            ("progress-batch", {"success": True, "data": {}}),
            ("order-recent-updated", {"success": True, "data": {}}),
            ("forwarder-common-emails", {"success": True, "data": [{"x": 1}]}),
            ("forwarder-common-emails", {"success": True, "data": "a@b.c"}),
            ("node-operation-logs", {"success": True, "data": ["x"]}),
            ("booking-result", {"success": True, "data": []}),
            ("booking-result", {"success": True, "data": None}),
            ("shipment-detail", {"success": True, "data": []}),
            ("shipment-routes", {"success": True, "data": {}}),
            ("shipment-routes", {"success": True, "data": ["x"]}),
            ("shipment-container-info", {"success": True, "data": []}),
            ("shipment-packing-details", {"success": True, "data": []}),
            ("trucking-order-list", {"success": True, "data": {}}),
            ("trucking-order-list", {"success": True, "data": ["x"]}),
            ("mail-record-search", {"success": True, "data": []}),
            ("mail-record-status-count", {"success": True, "data": []}),
            ("mail-record-detail", {"success": True, "data": []}),
            ("mail-record-booking-order", {"success": True, "data": []}),
            ("order-create", {"success": True, "data": {}}),
            ("order-create", {"success": True, "data": "123"}),
            ("order-create", {"success": True, "data": -1}),
            ("order-create", {"success": True, "data": True}),
        ):
            args = {"entity-dropdown": ["entity-dropdown"],
                    "entity-match": ["entity-match", "--code", "E1", "--carrier-code", "MSK",
                                     "--booking-method", "EDI"],
                    "task-statistics": ["task-statistics"],
                    "supplier-search": ["supplier-search"],
                    "receipt-count": ["receipt-count", "--booking-order-id", "1"],
                    "receipt-list": ["receipt-list", "--booking-order-id", "1"],
                    "progress-batch": ["progress-batch", "--booking-order-ids", "1"],
                    "order-recent-updated": ["order-recent-updated"],
                    "forwarder-common-emails": ["forwarder-common-emails", "--company-type", "FORWARDER"],
                    "node-operation-logs": ["node-operation-logs", "--biz-type", "BOOKING",
                                            "--biz-id", "1", "--node-code", "DRAFT"],
                    "booking-result": ["booking-result", "--shipment-id", "1"],
                    "shipment-detail": ["shipment-detail", "--shipment-id", "1"],
                    "shipment-routes": ["shipment-routes"],
                    "shipment-list": ["shipment-list"],
                    "shipment-container-info": ["shipment-container-info", "--shipment-id", "1"],
                    "shipment-packing-details": ["shipment-packing-details", "--shipment-id", "1"],
                    "trucking-order-list": ["trucking-order-list", "--shipment-id", "1"],
                    "mail-record-search": ["mail-record-search"],
                    "mail-record-status-count": ["mail-record-status-count"],
                    "mail-record-detail": ["mail-record-detail", "--id", "1"],
                    "mail-record-booking-order": ["mail-record-booking-order", "--id", "1"],
                    "order-create": ["order-create", "--json", '{"marks":"M"}', "--confirm"],
                    }[command]
            status, out, _, _ = self.invoke(args, payload)
            self.assertEqual(status, 5, command)
            self.assertFalse(out)
        for payload in ({"success": True, "data": 0}, {"success": True, "data": 3}):
            status, _, _, _ = self.invoke(["receipt-count", "--booking-order-id", "1"], payload)
            self.assertEqual(status, 0)
        status, _, _, _ = self.invoke(["entity-search"], raw=b"{not json")
        self.assertEqual(status, 5)
        status, _, _, _ = self.invoke(["entity-search"], raw=b'{"content": NaN, "totalElements": 0}')
        self.assertEqual(status, 5)

    def test_http_failures_and_no_retry(self):
        args = ["entity-search"]
        for code, expected in ((302, 5), (401, 3), (403, 3), (404, 4), (503, 4)):
            error = HTTPError(AGENT, code, TOKEN, {}, io.BytesIO())
            status, out, err, http = self.invoke(args, error=error)
            self.assertEqual(status, expected)
            self.assertFalse(out)
            self.assertFalse(json.loads(err)["success"])
            http.assert_called_once()
        status, _, _, http = self.invoke(args, error=URLError("offline fixture"))
        self.assertEqual(status, 5)
        http.assert_called_once()
        self.assertIsNone(NS["NoRedirect"]().redirect_request(None, None, 302, "", {}, "https://example.invalid"))

    def test_business_failures_map_to_exit_codes(self):
        args = ["entity-search"]
        for body, code in (({"success": False, "errorCode": "403"}, 3),
                           ({"success": False, "code": "401"}, 3),
                           ({"success": False, "errorCode": "API_KEY_INVALID"}, 3),
                           ({"success": False, "code": "500"}, 4),
                           ({"success": False, "message": "业务异常"}, 4),
                           ({"success": False, "errorCode": "ENTITY_NOT_FOUND",
                             "message": "订舱主体不存在", "errorType": "BIZ"}, 4)):
            status, out, err, _ = self.invoke(args, body)
            self.assertEqual(status, code)
            self.assertFalse(out)
            error = json.loads(err)
            self.assertFalse(error["success"])
        status, _, err, _ = self.invoke(
            ["entity-match", "--code", "E1", "--carrier-code", "MSK", "--booking-method", "EDI"],
            {"success": False, "errorCode": "ENTITY_NOT_FOUND", "message": "订舱主体不存在"})
        self.assertEqual(status, 4)
        self.assertIn("ENTITY_NOT_FOUND", json.loads(err)["message"])
        status, _, err, _ = self.invoke(
            ["open-order-review", "--id", "6223613985134026752"],
            {"success": False, "errorCode": "FORWARDER_NOT_SPECIFIED",
             "message": "当前未指定货代", "errorType": "BIZ"})
        self.assertEqual(status, 4)
        self.assertIn("FORWARDER_NOT_SPECIFIED", json.loads(err)["message"])
        status, _, err, _ = self.invoke(
            ["exception-suggestions", "--biz-type", "SHIPMENT", "--biz-id", "9",
             "--node-code", "BOOKING_CONFIRM"],
            {"success": False, "errorCode": "INVALID_NODE_STATUS", "message": "不是异常状态"})
        self.assertEqual(status, 4)
        self.assertIn("INVALID_NODE_STATUS", json.loads(err)["message"])
        status, _, err, _ = self.invoke(
            ["booking-result", "--shipment-id", "1"],
            {"success": False, "errorCode": "SHIPMENT_NOT_FOUND", "message": "运单不存在，ID: 1",
             "errorType": "BIZ"})
        self.assertEqual(status, 4)
        self.assertIn("SHIPMENT_NOT_FOUND", json.loads(err)["message"])
        status, _, err, _ = self.invoke(
            ["mail-record-detail", "--id", "1"],
            {"success": False, "errorCode": "MAIL_ANALYSIS_RECORD_NOT_FOUND",
             "message": "邮件解析记录不存在，ID: 1", "errorType": "BIZ"})
        self.assertEqual(status, 4)
        self.assertIn("MAIL_ANALYSIS_RECORD_NOT_FOUND", json.loads(err)["message"])

    def test_preflight_does_not_call_http(self):
        for args, token in (
            (["entity-search"], ""),
            (["entity-search"], "Bearer dummy"),
            (["entity-search", "--keyword", "line\nbreak"], TOKEN),
            (["entity-search", "--keyword", "   "], TOKEN),
            (["entity-search", "--keyword", "x" * 129], TOKEN),
            (["entity-search", "--status", "OPEN"], TOKEN),
            (["entity-search", "--booking-method", "AIR"], TOKEN),
            (["entity-search", "--page", "-1"], TOKEN),
            (["entity-search", "--page", "1.5"], TOKEN),
            (["entity-search", "--size", "0"], TOKEN),
            (["entity-search", "--size", "201"], TOKEN),
            (["entity-search", "--unknown"], TOKEN),
            (["entity-match"], TOKEN),
            (["entity-match", "--code", "E1", "--carrier-code", "MSK"], TOKEN),
            (["order-search", "--status", "UNKNOWN"], TOKEN),
            (["order-search", "--forwarder-id", "-1"], TOKEN),
            (["order-search", "--forwarder-id", "abc"], TOKEN),
            (["order-detail"], TOKEN),
            (["order-detail", "--id", "-1"], TOKEN),
            (["order-detail", "--id", "abc"], TOKEN),
            (["order-status-count", "--status", "UNKNOWN"], TOKEN),
            (["order-recent-updated", "--date", "20261228"], TOKEN),
            (["order-recent-updated", "--date", "2026-02-30"], TOKEN),
            (["order-recent-updated", "--limit", "0"], TOKEN),
            (["order-schedule-prefill"], TOKEN),
            (["receipt-list"], TOKEN),
            (["receipt-list", "--booking-order-id", "1", "--receipt-type", "OTHER"], TOKEN),
            (["receipt-detail", "--booking-order-id", "1"], TOKEN),
            (["progress-statistics"], TOKEN),
            (["progress-batch", "--booking-order-ids", ""], TOKEN),
            (["progress-batch", "--booking-order-ids", "1,,2"], TOKEN),
            (["progress-batch", "--booking-order-ids", "abc"], TOKEN),
            (["progress-order"], TOKEN),
            (["booking-result"], TOKEN),
            (["booking-result", "--shipment-id", "-1"], TOKEN),
            (["booking-result", "--shipment-id", "abc"], TOKEN),
            (["booking-result", "--booking-order-id", "1.5"], TOKEN),
            (["shipment-detail"], TOKEN),
            (["shipment-detail", "--shipment-id", "abc"], TOKEN),
            (["shipment-full-detail"], TOKEN),
            (["shipment-full-detail", "--booking-order-id", "-1"], TOKEN),
            (["shipment-list", "--status", "BOGUS"], TOKEN),
            (["shipment-container-info"], TOKEN),
            (["shipment-container-info", "--page", "-1"], TOKEN),
            (["shipment-packing-details"], TOKEN),
            (["shipment-packing-details", "--shipment-id", "1", "--container-id", "-1"], TOKEN),
            (["shipment-si-vgm-search", "--checked-shipment-numbers", ""], TOKEN),
            (["shipment-si-vgm-search", "--pol", "x" * 129], TOKEN),
            (["shipment-document-search", "--stage", "line\nbreak"], TOKEN),
            (["shipment-node-search", "--page", "-1"], TOKEN),
            (["shipment-node-search", "--sort", "etd,desc", "--size", "201"], TOKEN),
            (["mail-record-search", "--keyword", "x" * 129], TOKEN),
            (["mail-record-status-count", "--page", "1"], TOKEN),
            (["mail-record-detail"], TOKEN),
            (["mail-record-detail", "--id", "abc"], TOKEN),
            (["mail-record-booking-order"], TOKEN),
            (["trucking-order-list"], TOKEN),
            (["trucking-order-list", "--booking-order-id", "abc"], TOKEN),
            (["progress-overview", "--biz-type", "SHIP/../x", "--biz-id", "1"], TOKEN),
            (["open-order-review"], TOKEN),
            (["node-search", "--is-mandatory", "maybe"], TOKEN),
            (["node-operation-logs", "--biz-type", "BOOKING", "--biz-id", "1",
              "--node-code", "A/B"], TOKEN),
            (["exception-nodes", "--biz-type", "", "--biz-id", "1"], TOKEN),
            (["exception-suggestions", "--biz-type", "SHIPMENT", "--biz-id", "1"], TOKEN),
            (["node-definition-search", "--is-active", "yes"], TOKEN),
            (["node-definition-detail"], TOKEN),
            (["forwarder-search", "--company-type", "CARRIER"], TOKEN),
            (["forwarder-search", "--collaboration-mode", "OTHER"], TOKEN),
            (["forwarder-detail"], TOKEN),
            (["forwarder-detail-by-email"], TOKEN),
            (["forwarder-common-emails"], TOKEN),
            (["forwarder-common-emails", "--company-type", "CARRIER"], TOKEN),
            (["forwarder-common-emails", "--company-type", "FORWARDER", "--limit", "201"], TOKEN),
            (["import-task-detail"], TOKEN),
            (["order-create"], TOKEN),
            (["order-create", "--json", '{"marks":"M"}'], TOKEN),
            (["order-create", "--confirm"], TOKEN),
            (["order-create", "--json", '{"marks":"M"}', "--confirm", "--page", "1"], TOKEN),
            (["order-create", "--file", "/nonexistent-folder/order.json", "--confirm"], TOKEN),
            (["result-search", "--type", "NOPE"], TOKEN),
            (["supplier-search", "--entity-type", "OTHER"], TOKEN),
            (["task-monitor-search", "--task-status", "DONE"], TOKEN),
            (["email-config-search", "--enabled", "maybe"], TOKEN),
            (["order-submit"], TOKEN),
            (["order-submit", "--id", "-1", "--confirm"], TOKEN),
            (["order-submit", "--id", "abc", "--confirm"], TOKEN),
            (["order-submit", "--id", "1", "--json", "{}", "--confirm"], TOKEN),
            (["order-delete", "--id", "1", "--force"], TOKEN),
            (["order-delete", "--id", "1", "--confirm", "--page", "1"], TOKEN),
            (["node-status-update", "--biz-type", "SHIPMENT", "--biz-id", "1",
              "--node-code", "A/B", "--confirm", "--json", '{"status":"DONE"}'], TOKEN),
            (["mail-record-update-by-mail", "--mail-id", "a b", "--confirm", "--json", "{}"], TOKEN),
            (["person-cash-work", "--id", "1", "--cash", "-1", "--confirm"], TOKEN),
            (["person-cash-work", "--id", "1", "--cash", "abc", "--confirm"], TOKEN),
            (["document-config-active", "--id", "1", "--confirm"], TOKEN),
            (["document-config-active", "--id", "1", "--is-active", "maybe", "--confirm"], TOKEN),
            (["document-config-active", "--id", "1", "--is-active", "false", "--confirm", "--force"], TOKEN),
            (["external-data-ata", "--biz-type", "SHIPMENT", "--biz-id", "1", "--confirm"], TOKEN),
            (["external-data-ata", "--biz-type", "SHIPMENT", "--biz-id", "1",
              "--ata", "2026-01-01T00:00:00", "--source", "line\nbreak", "--confirm"], TOKEN),
            (["shipment-bind-bill", "--id", "1", "--confirm"], TOKEN),
            (["shipment-bind-bill", "--id", "1", "--bill-id", "-1", "--confirm"], TOKEN),
            (["si-vgm-action", "--id", "1", "--confirm", "--json", "{}"], TOKEN),
            (["document-batch-seal", "--confirm", "--force", "--file", "/nonexistent-folder/seal.json"], TOKEN),
            (["bill-search"], TOKEN),
            (["bill-detail", "--id", "1"], TOKEN),
            (["house-bills", "--id", "1"], TOKEN),
            (["event-records", "--id", "1", "--bill-type", "MBL"], TOKEN),
            (["bill-status-count"], TOKEN),
            (["entity-config-search"], TOKEN),
            (["booking-entity-search"], TOKEN),
        ):
            status, _, _, http = self.invoke(args, token=token)
            self.assertEqual(status, 2, args)
            http.assert_not_called()
        status, out, _, http = self.invoke(["--help"], token="")
        self.assertEqual(status, 0)
        for command in COMMANDS:
            self.assertIn(command, out)
        http.assert_not_called()

    def test_config_rejects_other_gateway_service_or_token(self):
        args = ["entity-search"]
        with patch.dict(os.environ, {"JUSGO_SCHEDULE_UAT_TOKEN": TOKEN}):
            status, _, err, http = self.invoke(args, token="")
        self.assertEqual(status, 2)
        self.assertEqual(json.loads(err)["error"], "TOKEN_REQUIRED")
        http.assert_not_called()
        original = json.loads(NS["CONFIG"].read_text(encoding="utf-8"))
        for mutate in (
            lambda cfg: cfg["environments"]["uat"].__setitem__("gateway_base", "https://www.jusda.cloud/api/"),
            lambda cfg: cfg["services"].__setitem__("BOOKING_AGENT", "sharp-tdoc"),
            lambda cfg: cfg["services"].__setitem__("BOOKING_COLLAB", "booking-digital-agent-service"),
            lambda cfg: cfg["services"].__setitem__("EXTRA", "other-service"),
            lambda cfg: cfg["services"].pop("BOOKING_COLLAB"),
            lambda cfg: cfg.__setitem__("environment", "prod"),
            lambda cfg: cfg.__setitem__("token_environment_variable", "JUSGO_SCHEDULE_UAT_TOKEN"),
        ):
            cfg = json.loads(json.dumps(original))
            mutate(cfg)
            with patch.object(Path, "read_text", return_value=json.dumps(cfg)):
                status, _, err, http = self.invoke(args)
            self.assertEqual(status, 2)
            self.assertEqual(json.loads(err)["error"], "INVALID_CONFIG")
            http.assert_not_called()


if __name__ == "__main__":
    unittest.main()
