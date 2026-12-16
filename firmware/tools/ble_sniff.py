# /// script
# requires-python = ">=3.10"
# dependencies = ["bleak>=1.1,<4"]
# ///
"""頭帶 BLE 測試工具：掃描 NeckBand-*，連線、訂閱姿態封包，顯示實測頻率、掉包率、四元數、電量。

要在 Windows（或 macOS / 有藍牙的 Linux）上跑；WSL 沒有藍牙，跑不起來。
在 repo 根目錄執行：

    uv run firmware/tools/ble_sniff.py                         # 一直跑到按 Ctrl+C
    uv run firmware/tools/ble_sniff.py --rate 100 --seconds 600 --csv out.csv
    uv run firmware/tools/ble_sniff.py --selftest              # 不需要硬體：用黃金測試資料檢查解碼

封包格式見 docs/ble-protocol.md。
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import json
import math
import struct
import sys
import time
from dataclasses import dataclass
from pathlib import Path

SERVICE_UUID = "3480a55b-0001-4073-b4b4-4cfdc7e48fa0"
POSE_UUID = "3480a55b-0002-4073-b4b4-4cfdc7e48fa0"
CONTROL_UUID = "3480a55b-0003-4073-b4b4-4cfdc7e48fa0"
INFO_UUID = "3480a55b-0004-4073-b4b4-4cfdc7e48fa0"
BATTERY_LEVEL_UUID = "00002a19-0000-1000-8000-00805f9b34fb"
NAME_PREFIX = "NeckBand-"

OP_SET_RATE = 0x01
OP_STREAM = 0x03

POSE_STRUCT = struct.Struct("<BBHIhhhh")  # version, flags, seq, tMs, qw, qx, qy, qz
Q14 = 16384.0


@dataclass
class Pose:
    version: int
    flags: int
    seq: int
    t_ms: int
    q: tuple[float, float, float, float]  # w, x, y, z

    @property
    def accuracy(self) -> int:
        return self.flags & 0x03

    @property
    def low_battery(self) -> bool:
        return bool(self.flags & 0x04)

    @property
    def imu_error(self) -> bool:
        return bool(self.flags & 0x08)


def decode_pose(data: bytes | bytearray) -> Pose:
    if len(data) != POSE_STRUCT.size:
        raise ValueError(f"封包長度 {len(data)}，應該是 16")
    version, flags, seq, t_ms, qw, qx, qy, qz = POSE_STRUCT.unpack(bytes(data))
    if version != 1:
        raise ValueError(f"協定版本 {version}，應該是 1")
    return Pose(version, flags, seq, t_ms, (qw / Q14, qx / Q14, qy / Q14, qz / Q14))


def euler_deg(q: tuple[float, float, float, float]) -> tuple[float, float, float]:
    """yaw, pitch, roll（ZYX，度），只給人眼看。"""
    w, x, y, z = q
    roll = math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y))
    pitch = math.asin(max(-1.0, min(1.0, 2 * (w * y - z * x))))
    yaw = math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))
    return math.degrees(yaw), math.degrees(pitch), math.degrees(roll)


class Stats:
    """依 seq 計算掉包；依裝置時間 tMs 與電腦時間計算頻率。"""

    RESET_GAP = 1000  # seq 一次跳超過這麼多，視為裝置重開機，不算掉包

    def __init__(self) -> None:
        self.received = 0
        self.lost = 0
        self.duplicates = 0
        self.resets = 0
        self.imu_error_packets = 0
        self.max_gap_ms = 0.0
        self.prev_seq: int | None = None
        self.prev_host: float | None = None
        self.first_host: float | None = None
        self.first_dev_ms: int | None = None
        self.last_dev_ms: int | None = None
        self.window: list[float] = []  # 最近 1 秒的到達時間
        self.last: Pose | None = None

    def add(self, pose: Pose, host_t: float) -> None:
        self.received += 1
        if pose.imu_error:
            self.imu_error_packets += 1
        if self.prev_seq is not None:
            delta = (pose.seq - self.prev_seq) & 0xFFFF
            if delta == 0:
                self.duplicates += 1
            elif delta > self.RESET_GAP:
                self.resets += 1
            else:
                self.lost += delta - 1
        if self.prev_host is not None:
            self.max_gap_ms = max(self.max_gap_ms, (host_t - self.prev_host) * 1000)
        if self.first_host is None:
            self.first_host = host_t
            self.first_dev_ms = pose.t_ms
        self.prev_seq = pose.seq
        self.prev_host = host_t
        self.last_dev_ms = pose.t_ms
        self.last = pose
        self.window.append(host_t)
        while self.window and host_t - self.window[0] > 1.0:
            self.window.pop(0)

    @property
    def expected(self) -> int:
        return self.received + self.lost

    @property
    def loss_percent(self) -> float:
        return 100.0 * self.lost / self.expected if self.expected else 0.0

    @property
    def window_hz(self) -> float:
        return float(len(self.window))

    @property
    def device_hz(self) -> float:
        if self.first_dev_ms is None or self.last_dev_ms is None or self.received < 2:
            return 0.0
        span = (self.last_dev_ms - self.first_dev_ms) & 0xFFFFFFFF
        return 1000.0 * (self.expected - 1) / span if span else 0.0


async def find_device(name: str | None, timeout: float):
    from bleak import BleakScanner

    print(f"掃描中（{timeout:.0f} 秒）…")
    found = await BleakScanner.discover(timeout=timeout, return_adv=True)
    candidates = []
    for device, adv in found.values():
        dev_name = adv.local_name or device.name or ""
        has_service = SERVICE_UUID in [u.lower() for u in adv.service_uuids]
        if dev_name.startswith(NAME_PREFIX) or has_service:
            candidates.append((device, dev_name, adv.rssi))
    if name:
        candidates = [c for c in candidates if c[1] == name]
    if not candidates:
        return None
    candidates.sort(key=lambda c: c[2], reverse=True)  # 訊號最強的排前面
    for device, dev_name, rssi in candidates:
        print(f"  找到 {dev_name or '(沒有名稱)'}  {device.address}  RSSI {rssi} dBm")
    return candidates[0][0]


async def run(args: argparse.Namespace) -> int:
    from bleak import BleakClient

    device = await find_device(args.name, args.scan)
    if device is None:
        print("找不到頭帶。檢查：頭帶有開機、天線有接、Windows 藍牙有開、沒有被網頁連著。")
        return 2

    stats = Stats()
    battery: dict[str, int | None] = {"level": None}
    csv_file = None
    writer = None
    if args.csv:
        csv_file = open(args.csv, "w", newline="", encoding="utf-8")
        writer = csv.writer(csv_file)
        writer.writerow(["host_time_s", "seq", "t_ms", "flags", "qw", "qx", "qy", "qz"])

    def on_pose(_char, data: bytearray) -> None:
        host_t = time.perf_counter()
        try:
            pose = decode_pose(data)  # 立刻解析，不保留 data
        except ValueError as e:
            print(f"壞封包：{e}  {bytes(data).hex()}")
            return
        stats.add(pose, host_t)
        if writer:
            writer.writerow([f"{host_t:.6f}", pose.seq, pose.t_ms, pose.flags,
                             *(f"{v:.5f}" for v in pose.q)])

    def on_battery(_char, data: bytearray) -> None:
        if data:
            battery["level"] = data[0]

    disconnected = asyncio.Event()

    print(f"連線到 {device.address} …")
    async with BleakClient(device, disconnected_callback=lambda _c: disconnected.set(),
                           winrt={"use_cached_services": False}) as client:
        info = (await client.read_gatt_char(INFO_UUID)).decode("utf-8", "replace")
        print(f"Info：{info}")
        try:
            drops_before = json.loads(info).get("drops", 0)
        except json.JSONDecodeError:
            drops_before = None

        try:
            battery["level"] = (await client.read_gatt_char(BATTERY_LEVEL_UUID))[0]
            await client.start_notify(BATTERY_LEVEL_UUID, on_battery)
        except Exception as e:  # noqa: BLE001 — 電池服務讀不到不影響主要測試
            print(f"讀不到電池服務：{e}")

        if args.rate:
            await client.write_gatt_char(CONTROL_UUID, bytes([OP_SET_RATE, args.rate]), response=True)
            print(f"已設定 {args.rate} Hz")
        await client.start_notify(POSE_UUID, on_pose)
        await client.write_gatt_char(CONTROL_UUID, bytes([OP_STREAM, 1]), response=True)

        start = time.perf_counter()
        print("開始接收（Ctrl+C 停止）")
        try:
            while not disconnected.is_set():
                await asyncio.sleep(1.0)
                elapsed = time.perf_counter() - start
                last = stats.last
                if last is None:
                    print(f"[{elapsed:6.0f}s] 還沒收到資料…")
                else:
                    yaw, pitch, roll = euler_deg(last.q)
                    flags = []
                    if last.low_battery:
                        flags.append("低電量")
                    if last.imu_error:
                        flags.append("IMU錯誤")
                    w, x, y, z = last.q
                    print(f"[{elapsed:6.0f}s] {stats.window_hz:5.1f} Hz  掉包 {stats.loss_percent:5.2f}%  "
                          f"q=({w:+.3f},{x:+.3f},{y:+.3f},{z:+.3f})  "
                          f"ypr=({yaw:+6.1f},{pitch:+6.1f},{roll:+6.1f})  精度 {last.accuracy}  "
                          f"電量 {battery['level'] if battery['level'] is not None else '?'}%  "
                          f"{' '.join(flags)}")
                if args.seconds and elapsed >= args.seconds:
                    break
        except (KeyboardInterrupt, asyncio.CancelledError):
            pass

        drops_after = None
        if client.is_connected:
            try:
                await client.stop_notify(POSE_UUID)
                info_after = (await client.read_gatt_char(INFO_UUID)).decode("utf-8", "replace")
                drops_after = json.loads(info_after).get("drops", 0)
            except Exception:  # noqa: BLE001
                pass

    if csv_file:
        csv_file.close()

    duration = (stats.prev_host - stats.first_host) if stats.first_host and stats.prev_host else 0.0
    print("\n===== 結果 =====")
    print(f"收到 {stats.received} 筆，依 seq 應有 {stats.expected} 筆，掉 {stats.lost} 筆 "
          f"→ 掉包率 {stats.loss_percent:.3f}%")
    print(f"實測頻率（裝置時間）{stats.device_hz:.2f} Hz；接收時間 {duration:.1f} 秒；"
          f"最長間隔 {stats.max_gap_ms:.0f} ms")
    if stats.duplicates or stats.resets:
        print(f"重複 {stats.duplicates} 筆、裝置疑似重開 {stats.resets} 次")
    if stats.imu_error_packets:
        print(f"其中 {stats.imu_error_packets} 筆帶「IMU 錯誤」旗標")
    if drops_before is not None and drops_after is not None:
        print(f"韌體端 notify 失敗（drops）增加 {drops_after - drops_before}")
    if args.csv:
        print(f"CSV 已存到 {args.csv}")
    verdict = "通過" if stats.expected and stats.loss_percent < 1.0 else "未通過"
    print(f"判定（掉包 < 1%）：{verdict}")
    return 0 if verdict == "通過" else 1


def selftest() -> int:
    path = Path(__file__).resolve().parents[2] / "shared" / "golden-packets.json"
    packets = json.loads(path.read_text(encoding="utf-8"))["packets"]
    for p in packets:
        pose = decode_pose(bytes.fromhex(p["hex"]))
        assert pose.flags == p["flags"] and pose.seq == p["seq"] and pose.t_ms == p["tMs"], p["name"]
        for got, want in zip(pose.q, p["qInt"], strict=True):
            assert round(got * Q14) == want, p["name"]
        print(f"  {p['name']}: OK")
    s = Stats()
    for seq in (65534, 65535, 1, 2):  # 65535 → 1 跨過溢位，掉了 seq 0
        s.add(Pose(1, 0, seq, 0, (1, 0, 0, 0)), 0.0)
    assert s.lost == 1 and s.received == 4, (s.lost, s.received)
    print("selftest 全部通過")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="頭帶 BLE 頻率／掉包測試")
    parser.add_argument("--rate", type=int, choices=(25, 50, 100), help="先設定 IMU 頻率")
    parser.add_argument("--seconds", type=float, default=0, help="測多久（秒）；0 = 一直跑到 Ctrl+C")
    parser.add_argument("--csv", help="把每一筆封包存成 CSV")
    parser.add_argument("--name", help="只連這個名稱，例如 NeckBand-1A2B")
    parser.add_argument("--scan", type=float, default=6.0, help="掃描秒數")
    parser.add_argument("--selftest", action="store_true", help="只用黃金測試資料檢查解碼，不連線")
    args = parser.parse_args()
    if args.selftest:
        return selftest()
    try:
        return asyncio.run(run(args))
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())
