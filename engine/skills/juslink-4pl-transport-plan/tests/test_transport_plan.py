import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import transport_plan as plan


class TransportPlanTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(dir=Path.cwd())
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name) / "draft.json"
        self.draft = {
            "transportModeCode": "TPM_ROAD",
            "incotermCode": "OFFLINE",
            "serviceModeCode": "OFFLINE",
            "cargoTypeCode": "OFFLINE",
            "plannedDepartureTime": 1800000000000,
            "plannedArrivalTime": 1800000010000,
            "items": [{"sourceDemandId": 9007199254740993, "sourceDemandItemId": "25", "quantity": "1.125"}],
            "segments": [{
                "segmentSeq": 1, "lspCode": "OFFLINE",
                "shipperCustomerCompanyCode": "OFFLINE_A", "shipperAddress": {"addressDetail": "离线地址甲"},
                "consigneeCustomerCompanyCode": "OFFLINE_B", "consigneeAddress": {"addressDetail": "离线地址乙"},
            }],
        }
        self.availability = {"content": [{"id": "9007199254740993", "demandNo": "OFFLINE", "items": [
            {"itemId": 25, "arrangeableQty": "1.125", "remainingQty": 100, "unitCode": "OFFLINE"},
        ]}]}

    def load(self):
        self.path.write_text(json.dumps(self.draft, ensure_ascii=False), encoding="utf-8")
        return plan.read_draft(self.path)

    def test_full_chain_normalization(self):
        result = self.load()
        self.assertIs(result["confirmAfterSave"], False)
        self.assertEqual(result["carrierMode"], "FULL_CHAIN")
        self.assertEqual(result["items"][0]["sourceDemandId"], "9007199254740993")
        self.assertEqual(result["items"][0]["quantity"], "1.125")

    def test_defaults_company_and_address_from_selected_uat_demand(self):
        segment = self.draft["segments"][0]
        for role in ("shipper", "consignee"):
            segment.pop(role + "CustomerCompanyCode")
            segment.pop(role + "Address")
        self.path.write_text(json.dumps(self.draft), encoding="utf-8")
        source = {"id": "9007199254740993",
                  "shipperCustomerCompanyCode": "SOURCE_A",
                  "shipperAddress": {"addressDetail": "来源发货地址", "addressId": 42, "portName": "只读项"},
                  "consigneeCustomerCompanyCode": "SOURCE_B",
                  "consigneeAddress": {"addressDetail": "来源收货地址"}}
        with patch.object(plan, "send", return_value=source) as send:
            result = plan.read_draft(self.path, token="offline")
        send.assert_called_once_with("/logistics-demands/9007199254740993", None, "offline", method="GET")
        resolved = result["segments"][0]
        self.assertEqual(resolved["shipperCustomerCompanyCode"], "SOURCE_A")
        self.assertEqual(resolved["consigneeCustomerCompanyCode"], "SOURCE_B")
        self.assertEqual(resolved["shipperAddress"],
                         {"addressDetail": "来源发货地址", "addressId": "42", "companyCode": "SOURCE_A"})
        self.assertEqual(resolved["consigneeAddress"]["addressDetail"], "来源收货地址")

    def test_does_not_guess_between_different_source_addresses(self):
        items = [{"sourceDemandId": "1"}, {"sourceDemandId": "2"}]
        segment = {"consigneeCustomerCompanyCode": "MANUAL", "consigneeAddress": {"addressDetail": "手工地址"}}
        with patch.object(plan, "send", side_effect=[
            {"id": "1", "shipperCustomerCompanyCode": "A", "shipperAddress": {"addressDetail": "地址甲"}},
            {"id": "2", "shipperCustomerCompanyCode": "A", "shipperAddress": {"addressDetail": "地址乙"}},
        ]):
            with self.assertRaisesRegex(plan.PlanError, "发货方地址不一致"):
                plan.fill_demand_parties(segment, items, "offline")
        self.assertEqual(segment["consigneeAddress"]["addressDetail"], "手工地址")

    def test_does_not_reuse_demand_address_for_different_company(self):
        segment = {"shipperCustomerCompanyCode": "MANUAL"}
        with patch.object(plan, "send", return_value={"id": "1", "shipperCustomerCompanyCode": "SOURCE"}):
            with self.assertRaisesRegex(plan.PlanError, "公司与来源需求不同"):
                plan.fill_demand_parties(segment, [{"sourceDemandId": "1"}], "offline")

    def test_reads_uat_token_only(self):
        with patch.object(plan.sys, "platform", "linux"):
            with patch.dict(os.environ, {"JUSLINK_4PL_SIT_TOKEN": "sit-offline"}, clear=True):
                with self.assertRaisesRegex(plan.PlanError, "未授权.*UAT"):
                    plan.local_token()
            with patch.dict(os.environ, {"JUSLINK_4PL_UAT_TOKEN": "uat-offline"}, clear=True):
                self.assertEqual(plan.local_token(), "uat-offline")

    def test_without_terminal_does_not_prompt_for_token(self):
        with patch.object(plan.sys.stdin, "isatty", return_value=False):
            with patch.object(plan.getpass, "getpass") as prompt:
                with self.assertRaisesRegex(plan.PlanError, "交互式 PowerShell"):
                    plan.terminal_token()
        prompt.assert_not_called()

    def test_terminal_authorize_saves_to_existing_windows_store(self):
        with patch.object(plan.sys, "platform", "win32"), patch("windows_auth.save") as save:
            with patch.object(plan.sys.stdin, "isatty", return_value=True):
                with patch.object(plan.getpass, "getpass", return_value="offline-token"):
                    result = plan.authorize(terminal=True)
        save.assert_called_once_with("offline-token")
        self.assertIn("已保存", result)
        self.assertNotIn("offline-token", result)

    def test_terminal_cancellation_keeps_existing_token(self):
        with patch.object(plan.sys, "platform", "win32"), patch("windows_auth.save") as save:
            with patch.object(plan.sys.stdin, "isatty", return_value=True):
                with patch.object(plan.getpass, "getpass", side_effect=KeyboardInterrupt):
                    self.assertIn("已取消", plan.authorize(terminal=True))
        save.assert_not_called()

    def test_routes_to_uat_gateway(self):
        with patch.object(plan, "build_opener") as build:
            build.return_value.open.return_value.__enter__.return_value.read.return_value = b'{"content":[]}'
            plan.send(plan.ARRANGEABLE + "?page=0&size=20", {}, "uat-offline")
        request = build.return_value.open.call_args.args[0]
        self.assertEqual(request.full_url, "https://mpuat.jus-link.com/api/juslink-4pl-spm-app"
                         "/logistics-demands/arrangeable/page-search?page=0&size=20")
        self.assertEqual(request.get_header("Authorization"), "Bearer uat-offline")

    def test_confirm_after_save_rejected(self):
        self.draft["confirmAfterSave"] = True
        with self.assertRaisesRegex(plan.PlanError, "待确认"):
            self.load()

    def test_duplicate_items_rejected(self):
        self.draft["items"] *= 2
        with self.assertRaisesRegex(plan.PlanError, "重复"):
            self.load()

    def test_segment_sea_ports_required(self):
        self.draft["carrierMode"] = "SEGMENT"
        self.draft["segments"][0].update(
            transportModeCode="TPM_SEA",
            plannedDepartureTime=self.draft.pop("plannedDepartureTime"),
            plannedArrivalTime=self.draft.pop("plannedArrivalTime"),
        )
        with self.assertRaisesRegex(plan.PlanError, "polCode"):
            self.load()
        self.draft["segments"][0].update(polCode="OFFLINE_A", podCode="OFFLINE_B")
        self.assertEqual(self.load()["carrierMode"], "SEGMENT")

    def test_arrangeable_quantity_takes_precedence(self):
        self.draft["items"][0]["quantity"] = "1.126"
        with patch.object(plan, "send", return_value=self.availability) as send:
            with self.assertRaisesRegex(plan.PlanError, "1.125"):
                plan.check_availability(self.load(), "offline")
        self.assertEqual(send.call_args.args[1], {"demandCargoItemIdIn": ["25"]})

    def test_requires_matching_source_demand(self):
        self.draft["items"][0]["sourceDemandId"] = 42
        with patch.object(plan, "send", return_value=self.availability):
            with self.assertRaisesRegex(plan.PlanError, "找不到需求行"):
                plan.check_availability(self.load(), "offline")

    def test_draft_or_identity_change_never_submits(self):
        original = self.load()
        approval = plan.digest(original, "offline-a")
        self.draft["planName"] = "changed"
        with patch.object(plan, "send") as send:
            for draft, token in ((self.load(), "offline-a"), (original, "offline-b")):
                with self.assertRaisesRegex(plan.PlanError, "确认码不匹配"):
                    plan.create(draft, token, approval, self.path)
        send.assert_not_called()

    def test_saves_only_once_and_checks_availability_first(self):
        draft = self.load()
        approval = plan.digest(draft, "offline")
        saved = {"planId": "1", "planNo": "OFFLINE", "status": "PENDING_CONFIRM"}
        with patch.object(plan, "send", side_effect=[self.availability, saved]) as send:
            self.assertEqual(plan.create(draft, "offline", approval, self.path), saved)
            with self.assertRaisesRegex(plan.PlanError, "已有提交记录"):
                plan.create(draft, "offline", approval, self.path)
        self.assertEqual(send.call_count, 2)
        self.assertTrue(send.call_args_list[0].args[0].startswith(plan.ARRANGEABLE))
        self.assertEqual(send.call_args_list[1].args[:2], (plan.CREATE, draft))

    def test_ambiguous_save_is_not_retried(self):
        draft = self.load()
        approval = plan.digest(draft, "offline")
        with patch.object(plan, "send", side_effect=[self.availability, {}]) as send:
            with self.assertRaisesRegex(plan.PlanError, "勿重复提交"):
                plan.create(draft, "offline", approval, self.path)
            with self.assertRaisesRegex(plan.PlanError, "已有提交记录"):
                plan.create(draft, "offline", approval, self.path)
        self.assertEqual(send.call_count, 2)

    def test_failed_second_check_does_not_save_or_mark(self):
        draft = self.load()
        approval = plan.digest(draft, "offline")
        with patch.object(plan, "send", return_value={"content": []}) as send:
            with self.assertRaisesRegex(plan.PlanError, "找不到需求行"):
                plan.create(draft, "offline", approval, self.path)
        self.assertEqual(send.call_count, 1)
        self.assertFalse(list(self.path.parent.glob("*.attempt")))


if __name__ == "__main__":
    unittest.main()
