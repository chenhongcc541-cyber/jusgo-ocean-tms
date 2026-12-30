import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import transport_plan as plan
import master_data
import workflow


class WorkflowTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(dir=Path.cwd())
        self.addCleanup(folder.cleanup)
        self.directory = Path(folder.name)
        self.path = self.directory / "draft.json"
        self.demand = {
            "demandNo": " offline ",
            "documentType": "OFFLINE", "deliveryDate": 1800000000000, "cargoTypeCode": "OFFLINE",
            "shipperCustomerCompanyCode": "OFFLINE_A", "shipperAddress": {"addressDetail": "离线地址甲"},
            "consigneeCustomerCompanyCode": "OFFLINE_B", "consigneeAddress": {"addressDetail": "离线地址乙"},
            "items": [{"lineNo": "1", "cargoCode": "OFFLINE", "cargoName": "离线货物",
                       "quantity": "12.125", "unitCode": "OFFLINE", "grossWeight": "0"}],
        }
        self.path.write_text(json.dumps(self.demand), encoding="utf-8")

    def test_demand_preview_then_create_scalar_response(self):
        def response(path, payload, token, **options):
            if path.startswith("/tenants/me/"):
                rows = [{"generalCode": "OFFLINE", "name": "离线主数据"}]
            elif path.startswith(master_data.COMPANIES):
                rows = [{"companyCode": payload["keyword"], "companyName": "离线公司"}]
            else:
                return "9007199254740993"
            return {"content": rows, "totalPages": 1, "totalElements": 1}

        with patch.object(plan, "send", side_effect=response) as send:
            preview = workflow.demand_save(self.path, None, None, "offline")
            self.assertTrue(all(call.kwargs.get("master_data") for call in send.call_args_list))
            result = workflow.demand_save(self.path, None, preview["approval"], "offline")
        self.assertEqual(result, {"demandId": "9007199254740993", "demandNo": "OFFLINE"})
        self.assertEqual(send.call_args.args[0], workflow.DEMANDS)
        self.assertEqual(send.call_args.args[1]["items"][0]["quantity"], "12.125")

    def test_test_demand_without_authorization_still_generates_draft(self):
        output = self.directory / "test.json"
        with patch.object(plan, "local_token", side_effect=plan.PlanError("未授权")):
            with patch.object(plan, "send") as send:
                preview = workflow.test_demand_preview("NICHOLE1229001", output_path=output)
        self.assertFalse(preview["ready"])
        self.assertNotIn("approval", preview)
        self.assertEqual(preview["pending"], ["未授权"])
        self.assertEqual(preview["payload"]["documentType"], "PO")
        self.assertEqual(preview["payload"]["items"][0]["unitCode"], "PUT_PC")
        self.assertEqual(plan.read_json(output), preview["payload"])
        send.assert_not_called()

    def test_test_demand_copies_only_matching_company_addresses_and_previews(self):
        self.path.write_text(json.dumps({
            "shipperCustomerCompanyCode": "OTHER_A",
            "shipperAddress": {"addressDetail": "指定地址"},
        }), encoding="utf-8")
        source = {
            "id": "42", "demandNo": "OFFLINE",
            "shipperCustomerCompanyCode": "SOURCE_A", "shipperAddress": {"addressDetail": "来源发货"},
            "consigneeCustomerCompanyCode": "SOURCE_B",
            "consigneeAddress": {"addressDetail": "来源收货", "contactMobile": "离线联系方式"},
        }
        output = self.directory / "test.json"

        def lookup(path, payload, token, **options):
            if path.startswith("/logistics-demands/page-search?"):
                self.assertFalse(options["master_data"])
                return {"totalPages": 1, "content": [{"id": "42", "demandNo": "OFFLINE"}]}
            if path == "/logistics-demands/42":
                self.assertEqual(options["method"], "GET")
                return source
            self.assertTrue(options["master_data"])
            if path.startswith(master_data.COMPANIES):
                rows = [{"companyCode": payload["keyword"], "companyName": "离线公司"}]
            elif "packageunit-types" in path:
                rows = [{"generalCode": "PUT_PC", "name": "个"}]
            else:
                rows = [{"generalCode": "CAT_GNC", "name": "普通货物"}]
            return {"content": rows, "totalPages": 1}

        with patch.object(plan, "local_token", return_value="offline"):
            with patch.object(plan, "send", side_effect=lookup):
                preview = workflow.test_demand_preview("offline", self.path, output)
        self.assertTrue(preview["ready"])
        self.assertEqual(preview["referenceDemandNo"], "OFFLINE")
        self.assertEqual(preview["payload"]["shipperAddress"]["addressDetail"], "指定地址")
        self.assertEqual(preview["payload"]["consigneeAddress"]["addressDetail"], "来源收货")
        self.assertNotIn("contactMobile", preview["payload"]["consigneeAddress"])

    def test_test_plan_uses_previous_demand_and_available_quantity(self):
        source = {
            "id": "42", "demandNo": "OFFLINE", "cargoTypeCode": "CAT_GNC",
            "items": [{"itemId": "6", "quantity": 100}, {"itemId": "7", "quantity": 10}],
            "shipperCustomerCompanyCode": "SOURCE_A", "shipperAddress": {"addressDetail": "来源发货"},
            "consigneeCustomerCompanyCode": "SOURCE_B", "consigneeAddress": {"addressDetail": "来源收货"},
        }
        available = {"content": [{"id": "42", "demandNo": "OFFLINE", "items": [
            {"itemId": "6", "arrangeableQty": "98", "cargoName": "离线货物"},
        ]}]}
        output = self.directory / "plan.json"
        with patch.object(plan, "local_token", return_value="offline"):
            with patch.object(plan, "send", side_effect=[
                {"content": [{"id": "42", "demandNo": "OFFLINE"}], "totalPages": 1},
                source, available, source, available,
            ]) as send:
                preview = workflow.test_plan_preview("offline", output)
        self.assertTrue(preview["ready"])
        payload = preview["payload"]
        self.assertEqual(payload["transportModeCode"], "TPM_SEA")
        self.assertEqual(payload["incotermCode"], "INT_FOB")
        self.assertEqual(payload["segments"][0]["containerModeCode"], "CTM_FCL")
        self.assertEqual(payload["segments"][0]["consigneeAddress"]["addressDetail"], "来源收货")
        self.assertEqual(payload["items"], [{"sourceDemandId": "42", "sourceDemandItemId": "6", "quantity": "98"}])
        self.assertTrue(all(call.args[0] != plan.CREATE for call in send.call_args_list))

    def test_test_plan_refuses_to_guess_when_no_available_rows(self):
        with patch.object(plan, "local_token", return_value="offline"):
            with patch.object(workflow, "demand_by_number", return_value={"id": "42", "items": [{"itemId": "6"}]}):
                with patch.object(plan, "send", return_value={"content": []}):
                    with self.assertRaisesRegex(plan.PlanError, "没有可安排余量"):
                        workflow.test_plan_preview("OFFLINE", self.directory / "plan.json")
        self.assertFalse((self.directory / "plan.json").exists())

    def test_demand_not_editable_or_now_changed(self):
        current = {"id": "24", "editable": True, "remark": "initial", "items": [{"itemId": "1"}]}
        with patch.object(plan, "send", side_effect=[current, {**current, "remark": "changed"},
                                                    {**current, "editable": False}]) as send:
            preview = workflow.demand_save(self.path, "24", None, "offline")
            with self.assertRaisesRegex(plan.PlanError, "已变化"):
                workflow.demand_save(self.path, "24", preview["approval"], "offline")
            with self.assertRaisesRegex(plan.PlanError, "不可编辑"):
                workflow.demand_save(self.path, "24", None, "offline")
        self.assertTrue(all(call.kwargs["method"] == "GET" for call in send.call_args_list))

    def test_plan_confirmation_reads_before_and_after_write(self):
        pending = {"id": "1", "planNo": "OFFLINE", "status": "PENDING_CONFIRM"}
        confirmed = {**pending, "status": "CONFIRMED"}
        with patch.object(plan, "send", side_effect=[pending, pending, None, confirmed]) as send:
            preview = workflow.action("confirm", "1", None, "offline", self.directory)
            self.assertEqual(send.call_count, 1)
            result = workflow.action("confirm", "1", preview["approval"], "offline", self.directory)
        self.assertEqual(result["status"], "CONFIRMED")
        self.assertEqual(send.call_args_list[2].args[:2], ("/logistics-plans/1/confirm", None))
        self.assertEqual(send.call_args_list[3].kwargs["method"], "GET")

    def test_cancel_detects_stale_state_before_write(self):
        pending = {"id": "1", "status": "PENDING_CONFIRM"}
        confirmed = {**pending, "status": "CONFIRMED"}
        with patch.object(plan, "send", side_effect=[pending, confirmed]) as send:
            preview = workflow.action("cancel", "1", None, "offline", self.directory)
            self.assertIn("释放", preview["effect"])
            with self.assertRaisesRegex(plan.PlanError, "已变化"):
                workflow.action("cancel", "1", preview["approval"], "offline", self.directory)
            self.assertEqual(send.call_count, 2)

    def test_withdraw_keeps_occupancy_and_allows_new_review(self):
        current = {"id": "1", "status": "CONFIRMED"}
        with patch.object(plan, "send", return_value=current):
            first = workflow.action("withdraw-confirm", "1", None, "offline", self.directory)
            second = workflow.action("withdraw-confirm", "1", None, "offline", self.directory)
        self.assertEqual(first["expectedStatus"], "PENDING_CONFIRM")
        self.assertIn("保留", first["effect"])
        self.assertNotEqual(first["approval"], second["approval"])

    def test_uat_accepts_wrapped_scalar_and_empty_action(self):
        with patch.object(plan, "build_opener") as opener:
            response = opener.return_value.open.return_value.__enter__.return_value
            response.read.side_effect = [b'{"success":true,"data":"123"}', b'',
                                         b'{"success":true,"data":null}']
            self.assertEqual(plan.send(workflow.DEMANDS, {}, "offline", writing=True, result_type=str), "123")
            for _ in range(2):
                self.assertIsNone(plan.send("/logistics-plans/1/cancel", None, "offline",
                                            writing=True, result_type=type(None)))

    def test_quote_uses_estimate_source_id_and_real_fee(self):
        self.path.write_text(json.dumps({
            "transportModeCode": "OFFLINE", "serviceModeCode": "OFFLINE", "cargoTypeCode": "OFFLINE",
            "origin": {"cityCode": "A"}, "destination": {"cityCode": "B"}, "etd": 1800000000000,
        }), encoding="utf-8")
        rows = [{"estimateSourceId": "42", "estimateNo": "OFFLINE", "estimateGroup": [
            {"estimateGroup": "GROUP", "estimateItemList": [
                {"chargeItemCode": "FEE", "totalAmountIncludeTax": "100.25", "currencyCode": "CNY"},
            ]},
        ]}]
        with patch.object(plan, "send", return_value=rows):
            result = workflow.quote(self.path, "offline")
        snapshot = result[0]["selectedEstimate"]
        self.assertEqual(snapshot["estimateSourceId"], "42")
        self.assertEqual(snapshot["estimateGroups"][0]["chargeItems"][0]["totalAmountIncludeTax"], "100.25")

    def test_edit_rechecks_availability_with_plan_id(self):
        draft = {"items": [{"itemId": "2", "sourceDemandId": "4", "sourceDemandItemId": "5", "quantity": "2"}],
                 "segments": [{"segmentId": "3"}]}
        current = {"id": "1", "status": "PENDING_CONFIRM",
                   "items": [{"itemId": "2"}], "segments": [{"segmentId": "3"}]}
        available = {"content": [{"id": "4", "items": [{"itemId": "5", "arrangeableQty": 2, "remainingQty": 0}]}]}
        saved = {"planId": "1", "planNo": "OFFLINE", "status": "PENDING_CONFIRM"}
        with patch.object(plan, "read_draft", return_value=draft):
            with patch.object(plan, "send", side_effect=[current, available, current, available, saved]) as send:
                preview = workflow.plan_edit(self.path, "1", None, "offline")
                self.assertEqual(send.call_args.args[1]["planId"], "1")
                result = workflow.plan_edit(self.path, "1", preview["approval"], "offline")
        self.assertEqual(result, saved)
        self.assertEqual(send.call_args.kwargs["method"], "PUT")

    def test_resolves_names_and_defaults_into_demand_preview(self):
        self.demand.update(cargoTypeCode="普货", shipperCustomerCompanyCode="离线发货公司",
                           consigneeCustomerCompanyCode="离线收货公司")
        self.demand["items"][0]["unitCode"] = "个"
        self.demand.pop("shipperAddress")
        self.demand.pop("consigneeAddress")
        self.path.write_text(json.dumps(self.demand), encoding="utf-8")

        def lookup(path, payload, token, **options):
            self.assertTrue(options["master_data"])
            if path.startswith(master_data.COMPANIES):
                role = payload["businessRelationIn"][0]
                row = {"companyCode": role + "-OFFLINE", "companyName": payload["keyword"]}
            elif path.startswith(master_data.ADDRESSES):
                self.assertEqual(payload["addressTagIn"], ["INCOMMON"])
                row = {"id": 15, "detailedAddress": "离线地址", "city": {"code": "OFFLINE"}}
            elif "cargo-types" in path:
                row = {"generalCode": "CAT_GNC", "name": "普通货物"}
            else:
                row = {"generalCode": "OFFLINE_PIECE", "name": "个"}
            return {"content": [row], "totalPages": 1, "totalElements": 1}

        with patch.object(plan, "send", side_effect=lookup) as send:
            preview = workflow.demand_save(self.path, None, None, "offline")
        payload = preview["payload"]
        self.assertEqual(payload["shipperCustomerCompanyCode"], "CONSIGNOR-OFFLINE")
        self.assertEqual(payload["consigneeCustomerCompanyCode"], "CONSIGNEE-OFFLINE")
        self.assertEqual(payload["shipperAddress"]["addressId"], "15")
        self.assertEqual(payload["cargoTypeCode"], "CAT_GNC")
        self.assertEqual(payload["items"][0]["unitCode"], "OFFLINE_PIECE")
        self.assertEqual(send.call_count, 6)

    def test_does_not_pick_between_multiple_companies_or_addresses(self):
        rows = [{"code": "A", "name": "同名公司"}, {"code": "B", "name": "同名公司"}]
        with self.assertRaisesRegex(plan.PlanError, "多个同名"):
            master_data.exact_choice(rows, "同名公司", "发货方")
        with patch.object(master_data, "address_page", return_value={"rows": [{}, {}], "totalElements": 2}):
            with self.assertRaisesRegex(plan.PlanError, "无法.*唯一选定地址"):
                master_data.default_address("A", "offline", "发货方")

    def test_master_data_routes_to_separate_fixed_uat_prefix(self):
        with patch.object(plan, "build_opener") as opener:
            response = opener.return_value.open.return_value.__enter__.return_value
            response.read.return_value = b'{"content":[],"totalPages":0}'
            master_data.company_page("shipper", "测试", "uat-offline")
        request = opener.return_value.open.call_args.args[0]
        self.assertEqual(request.full_url, "https://mpuat.jus-link.com/api/master-data-management"
                         "/open/tenants/me/customer-companies/page?page=0&size=20")
        self.assertEqual(json.loads(request.data), {"keyword": "测试", "businessRelationIn": ["CONSIGNOR"]})
