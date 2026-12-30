#!/usr/bin/env python3
"""物流追踪 CLI（示例）：演示 scripts/ 中应放置的可执行文件。"""

import argparse
import json
import sys


def main():
    parser = argparse.ArgumentParser(description="物流追踪 CLI（示例）")
    parser.add_argument("--bl", required=True, help="提单号")
    parser.add_argument("--demo", action="store_true", help="运行内置示例数据")
    args = parser.parse_args()

    if not args.demo:
        print(json.dumps({
            "success": False,
            "error": "EXAMPLE_ONLY",
            "message": "这是 CLI 格式示例，尚未连接业务接口。"
        }, ensure_ascii=False, indent=2))
        return 1

    print(json.dumps({
        "success": True,
        "example": True,
        "data": {
            "bl": args.bl,
            "status": "IN_TRANSIT",
            "latest_event": "Vessel departed",
            "event_time": "2026-11-15T10:00:00Z"
        }
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
