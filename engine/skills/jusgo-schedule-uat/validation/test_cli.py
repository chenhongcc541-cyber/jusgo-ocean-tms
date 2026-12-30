import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError


ENTRY = Path(__file__).resolve().parents[1] / "scripts" / "jusgo-schedule"
CLI = runpy.run_path(str(ENTRY))["main"]
NS = CLI.__globals__
BASE = "https://uat.jusda.cloud/api/schedule-dynamic-management"
TOKEN = "fixture-token-not-real"
LONG = 9223372036854775806


class Response(io.BytesIO):
    status = 200

    def __init__(self, payload):
        super().__init__(json.dumps(payload).encode())


class CLIContract(unittest.TestCase):
    def invoke(self, args, payload=None, token=TOKEN, error=None):
        out, err = io.StringIO(), io.StringIO()
        with patch.dict(os.environ, {"JUSGO_SCHEDULE_UAT_TOKEN": token}), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err), \
                patch("urllib.request.OpenerDirector.open") as http:
            if error is None:
                http.return_value = Response(payload)
            else:
                http.side_effect = error
            try:
                status = CLI(args)
            except SystemExit as exc:
                status = exc.code
        self.assertNotIn(TOKEN, out.getvalue() + err.getvalue())
        return status, out.getvalue(), err.getvalue(), http

    def test_search_and_next_page_preserve_filters(self):
        base_args = ["search", "--pol", "cnsha", "--pod", "USLAX", "--etd", "2027-01-05",
                     "--weeks-out", "2", "--transit", "direct", "--carrier", "MSK",
                     "--size", "10", "--sort", "etd,desc"]
        expected_body = {"polCode": "CNSHA", "podCode": "USLAX", "etd": "2027-01-05",
                         "weeksOut": "2", "isTransit": "0", "carrierCode": "MSK"}
        data = {"content": [{"solutionCode": "EXAMPLE"}], "totalElements": 11, "totalPages": 2}
        for page in (0, 1):
            status, out, _, http = self.invoke(base_args + ["--page", str(page)], {"success": True, "data": data})
            self.assertEqual((status, json.loads(out)["data"]), (0, data))
            req = http.call_args.args[0]
            self.assertEqual(req.full_url, BASE + f"/schedule/search?page={page}&size=10&sort=etd%2Cdesc")
            self.assertEqual(req.get_method(), "POST")
            self.assertEqual(json.loads(req.data), expected_body)
            self.assertEqual(req.get_header("Authorization"), "Bearer " + TOKEN)
            self.assertEqual(req.get_header("Clientid"), "jus_go")

    def test_details_both_identifiers_and_long_preserved(self):
        for flag, value, expected_path in (
            ("--id", str(LONG), "/schedule/" + str(LONG)),
            ("--solution-code", "S+甲", "/schedule/solution/S%2B%E7%94%B2"),
        ):
            status, out, _, http = self.invoke(["detail", flag, value], {"id": LONG, "vessel": TOKEN})
            self.assertEqual(status, 0)
            self.assertEqual(json.loads(out)["data"], {"id": LONG, "vessel": "[REDACTED]"})
            self.assertEqual(http.call_args.args[0].full_url, BASE + expected_path)
            self.assertIsNone(http.call_args.args[0].data)

    def test_port_call_results(self):
        args = ["port-call", "--mmsi", "012345678"]
        for code, content, expected in ((20000, [{"arrivalPortCode": "USLAX"}], 0),
                                        (20000, None, 0), (20001, None, 0), (50001, None, 4)):
            status, out, _, http = self.invoke(args, {"success": True, "data": {"statusCode": code, "content": content}})
            self.assertEqual(status, expected)
            self.assertEqual(http.call_args.args[0].full_url, BASE + "/schedule/port-call/012345678")
            if expected == 0 and content is None:
                self.assertEqual(json.loads(out)["data"]["content"], [])

    def test_http_failures_and_no_retry(self):
        args = ["detail", "--id", "10"]
        for code, expected in ((302, 5), (401, 3), (403, 3), (404, 4), (503, 4)):
            error = HTTPError(BASE, code, TOKEN, {}, io.BytesIO())
            status, out, err, http = self.invoke(args, error=error)
            self.assertEqual(status, expected)
            self.assertFalse(out)
            self.assertFalse(json.loads(err)["success"])
            http.assert_called_once()
        status, _, _, http = self.invoke(args, error=URLError("offline fixture"))
        self.assertEqual(status, 5)
        http.assert_called_once()
        self.assertIsNone(NS["NoRedirect"]().redirect_request(None, None, 302, "", {}, "https://example.invalid"))

    def test_business_failure_and_missing_detail(self):
        args = ["detail", "--id", "10"]
        for body, code in (({"success": False, "errorCode": "403"}, 3),
                           ({"success": False, "errorCode": "API_KEY_INVALID", "code": "API_KEY_INVALID"}, 3),
                           ({"success": False, "code": "500003"}, 4),
                           ({"success": True, "data": None}, 5)):
            status, out, _, _ = self.invoke(args, body)
            self.assertEqual(status, code)
            self.assertFalse(out)

    def test_empty_page_is_success(self):
        data = {"content": [], "totalElements": 0, "totalPages": 0}
        status, out, _, _ = self.invoke(["search", "--pol", "CNSHA", "--pod", "USLAX"], data)
        self.assertEqual(status, 0)
        self.assertEqual(json.loads(out)["data"], data)

    def test_preflight_does_not_call_http(self):
        for args, token in ((["detail", "--id", "10"], ""), (["detail", "--id", "10"], "Bearer dummy"),
                            (["detail", "--solution-code", ".."], TOKEN),
                            (["detail", "--id", "9223372036854775808"], TOKEN),
                            (["search", "--pol", "CNSHA", "--pod", "USLAX", "--weeks-out", "9"], TOKEN)):
            status, _, _, http = self.invoke(args, token=token)
            self.assertEqual(status, 2)
            http.assert_not_called()
        status, _, _, http = self.invoke(["--help"], token="")
        self.assertEqual(status, 0)
        http.assert_not_called()

    def test_uat_does_not_reuse_prod_token_or_gateway(self):
        args = ["detail", "--id", "10"]
        with patch.dict(os.environ, {"JUSGO_SCHEDULE_PROD_TOKEN": TOKEN}):
            status, _, err, http = self.invoke(args, token="")
        self.assertEqual(status, 2)
        self.assertEqual(json.loads(err)["error"], "TOKEN_REQUIRED")
        http.assert_not_called()
        cfg = json.loads(NS["CONFIG"].read_text(encoding="utf-8"))
        cfg["environments"]["uat"]["gateway_base"] = "https://www.jusda.cloud/api/"
        with patch.object(Path, "read_text", return_value=json.dumps(cfg)):
            status, _, err, http = self.invoke(args)
        self.assertEqual(status, 2)
        self.assertEqual(json.loads(err)["error"], "INVALID_CONFIG")
        http.assert_not_called()


if __name__ == "__main__":
    unittest.main()
