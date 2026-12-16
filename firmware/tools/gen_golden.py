# /// script
# requires-python = ">=3.9"
# dependencies = []
# ///
"""從 shared/golden-packets.json 產生 firmware/test/test_packet/golden.h。

用法（在 repo 根目錄或任何地方都可以）：
    python firmware/tools/gen_golden.py           # 重新產生
    python firmware/tools/gen_golden.py --check   # 只檢查 golden.h 是否和 JSON 一致（不一致結束碼 1）

數字與 hex 字串照 JSON 原文逐字輸出（不經過浮點轉換），網頁端測試可以直接比對。
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

FIRMWARE_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = FIRMWARE_DIR.parent
JSON_PATH = REPO_DIR / "shared" / "golden-packets.json"
HEADER_PATH = FIRMWARE_DIR / "test" / "test_packet" / "golden.h"

HEADER_TOP = """\
// 自動產生，請勿手改。來源：shared/golden-packets.json
// 重新產生：python firmware/tools/gen_golden.py（檢查：加 --check）
// 每筆一行；q、qInt、hex 與 JSON 原文逐字相同，網頁端測試可以拿來比對。
#pragma once

#include <stdint.h>

struct GoldenPacket {
  const char* name;
  uint8_t version;
  uint8_t flags;
  uint16_t seq;
  uint32_t tMs;
  double q[4];      // w, x, y, z（浮點輸入）
  int16_t qInt[4];  // Q14 編碼結果
  const char* hex;  // 16 bytes 封包
};

static const GoldenPacket kGoldenPackets[] = {
"""

HEADER_BOTTOM = """\
};

static const int kGoldenPacketCount = sizeof(kGoldenPackets) / sizeof(kGoldenPackets[0]);
"""


def load_verbatim(path: Path) -> dict:
    # parse_float / parse_int 保留原始文字，避免 0.7071067811865476 之類的數字被改寫
    with path.open(encoding="utf-8") as f:
        return json.load(f, parse_float=str, parse_int=str)


def render(data: dict) -> str:
    lines = [HEADER_TOP]
    for p in data["packets"]:
        q = ", ".join(p["q"])
        q_int = ", ".join(p["qInt"])
        if len(p["q"]) != 4 or len(p["qInt"]) != 4:
            raise ValueError(f"{p['name']}: q / qInt 必須是 4 個數")
        if len(p["hex"]) != 32:
            raise ValueError(f"{p['name']}: hex 必須是 32 個字元（16 bytes）")
        lines.append(
            f'    {{{json.dumps(p["name"])}, {p["version"]}, {p["flags"]}, {p["seq"]}, '
            f'{p["tMs"]}, {{{q}}}, {{{q_int}}}, "{p["hex"]}"}},\n'
        )
    lines.append(HEADER_BOTTOM)
    return "".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="只檢查，不寫檔")
    args = parser.parse_args()

    text = render(load_verbatim(JSON_PATH))
    if args.check:
        current = HEADER_PATH.read_text(encoding="utf-8") if HEADER_PATH.exists() else ""
        if current != text:
            print(f"{HEADER_PATH} 和 {JSON_PATH} 不一致，請執行 gen_golden.py", file=sys.stderr)
            return 1
        print("golden.h 與 JSON 一致")
        return 0

    HEADER_PATH.parent.mkdir(parents=True, exist_ok=True)
    with HEADER_PATH.open("w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    print(f"已寫入 {HEADER_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
