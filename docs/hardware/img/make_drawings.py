#!/usr/bin/env python3
"""產生頭帶硬體文件用的兩張圖（只用標準函式庫）。

    python3 make_drawings.py                                # 產生 layout-top.svg、wearing-side.svg
    uv run --with cairosvg python3 make_drawings.py --png   # 另外輸出 PNG（需要系統有中文字型）

layout-top.svg   感測板俯視圖，等比例（1 mm = 8 px），尺寸單位 mm
wearing-side.svg 配戴側視圖，示意（約 1 cm = 20 px），頭長依頭圍約 55 cm 估計

零件尺寸與來源見 docs/hardware/03-assembly.md 的「尺寸」表。
改尺寸只要改下面的常數，再重新執行。
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent

FONT = "'Noto Sans TC','Microsoft JhengHei','PingFang TC','WenQuanYi Micro Hei',sans-serif"
INK = "#1f2933"  # 主要文字與線條
MUTED = "#52606d"  # 次要文字
DIM = "#2457a6"  # 尺寸線

# ---- 感測板（mm）----
PLATE_W, PLATE_H = 50.0, 30.0  # 洞洞板裁成的大小
XIAO_W, XIAO_H = 21.0, 17.8  # Seeed wiki
GY_W, GY_H = 21.0, 16.0  # GY-521
XIAO_X = 2.0  # XIAO 左緣（USB-C 那端）離板邊
GAP = 4.0  # 兩塊模組之間
PITCH = 2.54
USB_CLEAR_W, USB_CLEAR_L = 12.5, 30.0  # USB-C 插頭外殼＋線的留空（估計，依你的線為準）
VELCRO_W, VELCRO_H = 40.0, 25.0  # iCShop 背膠魔鬼氈 25 × 40 mm

# ---- 配戴（cm）----
HEAD_LEN = 19.5  # 頭圍約 55 cm 的成人，眉間到後腦最突點
BAND_W = 5.0

# 接線：同色的圈要連在一起
RED, BLACK, BLUE, AMBER = "#d62828", "#111111", "#1d4ed8", "#c98a00"


def esc(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


class Svg:
    def __init__(self, w: int, h: int, title: str, desc: str):
        self.parts: list[str] = [
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
            f'viewBox="0 0 {w} {h}" font-family="{FONT}">',
            f"<title>{esc(title)}</title><desc>{esc(desc)}</desc>",
            "<defs>"
            '<marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" '
            f'markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{DIM}"/></marker>'
            '<marker id="arrInk" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" '
            f'markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{INK}"/></marker>'
            "</defs>",
            f'<rect width="{w}" height="{h}" fill="#ffffff"/>',
        ]

    def add(self, s: str) -> None:
        self.parts.append(s)

    def text(self, x, y, s, size=14, fill=INK, anchor="start", weight="normal", extra=""):
        self.add(
            f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" fill="{fill}" '
            f'text-anchor="{anchor}" font-weight="{weight}" {extra}>{esc(s)}</text>'
        )

    def line(self, x1, y1, x2, y2, stroke=INK, width=1.2, extra=""):
        self.add(
            f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
            f'stroke="{stroke}" stroke-width="{width}" {extra}/>'
        )

    def rect(self, x, y, w, h, fill="none", stroke=INK, width=1.2, rx=0.0, extra=""):
        self.add(
            f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" rx="{rx:.1f}" '
            f'fill="{fill}" stroke="{stroke}" stroke-width="{width}" {extra}/>'
        )

    def circle(self, x, y, r, fill, stroke, width=1.0):
        self.add(
            f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{fill}" stroke="{stroke}" stroke-width="{width}"/>'
        )

    def save(self, name: str) -> Path:
        path = HERE / name
        path.write_text("\n".join(self.parts + ["</svg>"]) + "\n", encoding="utf-8")
        return path


def dim_h(svg: Svg, x1, x2, y, label, ext_from=None, size=13):
    """水平尺寸線：x1–x2 畫在高度 y；ext_from 是延伸線起點的 y。"""
    if ext_from is not None:
        for x in (x1, x2):
            svg.line(x, ext_from, x, y + (4 if y > ext_from else -4), DIM, 0.8)
    svg.line(x1, y, x2, y, DIM, 1.1, 'marker-start="url(#arr)" marker-end="url(#arr)"')
    svg.text((x1 + x2) / 2, y - 6, label, size, DIM, "middle")


def dim_v(svg: Svg, y1, y2, x, label, ext_from=None, size=13):
    """垂直尺寸線：y1–y2 畫在 x；ext_from 是延伸線起點的 x。"""
    if ext_from is not None:
        for y in (y1, y2):
            svg.line(ext_from, y, x + (4 if x > ext_from else -4), y, DIM, 0.8)
    svg.line(x, y1, x, y2, DIM, 1.1, 'marker-start="url(#arr)" marker-end="url(#arr)"')
    svg.text(x + 8, (y1 + y2) / 2 + 5, label, size, DIM, "start")


# --------------------------------------------------------------------------- 俯視圖


def layout_top() -> Path:
    S = 8.0  # px / mm
    OX, OY = 330.0, 160.0  # 板子左上角
    W, H = 1000, 720

    def X(mm):
        return OX + mm * S

    def Y(mm):
        return OY + mm * S

    svg = Svg(
        W,
        H,
        "感測板俯視圖",
        "洞洞板 50 × 30 mm，XIAO ESP32-C3 與 GY-521 焊在同一片板上；1 mm = 8 px，尺寸單位 mm。",
    )
    svg.text(30, 42, "感測板俯視圖（等比例：1 mm = 8 px，尺寸單位 mm）", 22, INK, weight="bold")
    svg.text(30, 70, "XIAO ESP32-C3 與 GY-521（MPU6050）焊在同一片洞洞板上，兩者不能相對移動；USB-C 朝板子外側。", 15, MUTED)

    # 板子與洞洞
    svg.rect(X(0), Y(0), PLATE_W * S, PLATE_H * S, "#e7f0e3", "#4a7a3a", 1.6, 1.5 * S)
    n_x, n_y = int(PLATE_W // PITCH), int(PLATE_H // PITCH)
    off_x = (PLATE_W - (n_x - 1) * PITCH) / 2
    off_y = (PLATE_H - (n_y - 1) * PITCH) / 2
    svg.add(
        "".join(
            f'<circle cx="{X(off_x + i * PITCH):.1f}" cy="{Y(off_y + j * PITCH):.1f}" r="{0.45 * S:.1f}" fill="#c3d6bb"/>'
            for i in range(n_x)
            for j in range(n_y)
        )
    )

    # USB-C 插頭留空
    cy = PLATE_H / 2
    svg.rect(X(-USB_CLEAR_L), Y(cy - USB_CLEAR_W / 2), USB_CLEAR_L * S, USB_CLEAR_W * S,
             "#fff4e5", "#c26a00", 1.3, 3, 'stroke-dasharray="6 4"')
    svg.text(X(-USB_CLEAR_L / 2), Y(cy) - 8, "USB-C 插頭＋線", 15, "#8a4b00", "middle", "bold")
    svg.text(X(-USB_CLEAR_L / 2), Y(cy) + 12, "留空約 12 × 30 mm", 13, "#8a4b00", "middle")
    svg.text(X(-USB_CLEAR_L / 2), Y(cy) + 30, "不能被盒子或頭帶擋住", 12, "#8a4b00", "middle")

    # XIAO（USB-C 在左）
    xy0 = (PLATE_H - XIAO_H) / 2
    svg.rect(X(XIAO_X), Y(xy0), XIAO_W * S, XIAO_H * S, "#2f3e4e", "#1b2530", 1.2, 0.8 * S)
    svg.rect(X(XIAO_X - 1.3), Y(cy - 4.47), 7.3 * S, 8.94 * S, "#a9b4bf", "#5b6670", 1.0, 1.2 * S)
    svg.text(X(XIAO_X + 2.35), Y(cy) + 4, "USB-C", 11, INK, "middle", "bold")
    svg.rect(X(XIAO_X + 8.0), Y(xy0 + 3.2), 11.5 * S, 11.4 * S, "#8e9aa6", "#5b6670", 0.8, 2)
    svg.text(X(XIAO_X + 13.75), Y(cy) - 10, "XIAO", 15, "#ffffff", "middle", "bold")
    svg.text(X(XIAO_X + 13.75), Y(cy) + 6, "ESP32-C3", 12, "#ffffff", "middle")
    svg.text(X(XIAO_X + 13.75), Y(cy) + 24, "21 × 17.8", 12, "#ffffff", "middle")

    # 腳位：USB 朝左時，上排（左→右）5V GND 3V3 D10 D9 D8 D7，下排 D0…D6
    top_labels = ["5V", "GND", "3V3", "D10", "D9", "D8", "D7"]
    bot_labels = ["D0", "D1", "D2", "D3", "D4", "D5", "D6"]
    ring = {"GND": BLACK, "3V3": RED, "D4": BLUE, "D5": AMBER}
    px0 = XIAO_X + (XIAO_W - 6 * PITCH) / 2
    for k in range(7):
        x = px0 + k * PITCH
        for row_y, labels, up in ((xy0 + 1.2, top_labels, True), (xy0 + XIAO_H - 1.2, bot_labels, False)):
            name = labels[k]
            if name in ring:
                svg.circle(X(x), Y(row_y), 1.25 * S, "none", ring[name], 2.6)
            svg.circle(X(x), Y(row_y), 0.75 * S, "#d4a843", "#7a5c12", 0.8)
            if name in ring:
                # 標籤寫在板子外側，直排避免重疊
                if up:
                    svg.text(X(x) + 4, Y(row_y) - 14, name, 11, INK, "start", "bold",
                             f'transform="rotate(-90 {X(x) + 4:.1f} {Y(row_y) - 14:.1f})"')
                else:
                    svg.text(X(x) - 4, Y(row_y) + 14, name, 11, INK, "start", "bold",
                             f'transform="rotate(90 {X(x) - 4:.1f} {Y(row_y) + 14:.1f})"')

    # GY-521
    gx0 = XIAO_X + XIAO_W + GAP
    gy0 = (PLATE_H - GY_H) / 2
    svg.rect(X(gx0), Y(gy0), GY_W * S, GY_H * S, "#2b62b0", "#173d73", 1.2, 0.6 * S)
    svg.rect(X(gx0 + GY_W / 2 - 2), Y(gy0 + 3.6), 4 * S, 4 * S, "#111827", "#000", 0.8)
    svg.text(X(gx0 + GY_W / 2), Y(gy0 + 3.6) - 6, "MPU6050", 11, "#ffffff", "middle", "bold")
    svg.text(X(gx0 + GY_W / 2), Y(gy0 + 10.6), "GY-521", 14, "#ffffff", "middle", "bold")
    svg.text(X(gx0 + GY_W / 2), Y(gy0 + 12.6), "21 × 16", 12, "#ffffff", "middle")
    gy_labels = ["VCC", "GND", "SCL", "SDA", "XDA", "XCL", "AD0", "INT"]
    gy_ring = {"VCC": RED, "GND": BLACK, "SCL": AMBER, "SDA": BLUE, "AD0": BLACK}
    gpx0 = gx0 + (GY_W - 7 * PITCH) / 2
    for k, name in enumerate(gy_labels):
        x, y = gpx0 + k * PITCH, gy0 + GY_H - 1.3
        if name in gy_ring:
            svg.circle(X(x), Y(y), 1.25 * S, "none", gy_ring[name], 2.6)
        svg.circle(X(x), Y(y), 0.75 * S, "#d4a843", "#7a5c12", 0.8)
        color = INK if name in gy_ring else MUTED
        svg.text(X(x) - 4, Y(y) + 14, name, 11, color, "start", "bold",
                 f'transform="rotate(90 {X(x) - 4:.1f} {Y(y) + 14:.1f})"')

    # 背面魔鬼氈
    vx0, vy0 = (PLATE_W - VELCRO_W) / 2, (PLATE_H - VELCRO_H) / 2
    svg.rect(X(vx0), Y(vy0), VELCRO_W * S, VELCRO_H * S, "none", "#9a3412", 1.4, 4, 'stroke-dasharray="3 3"')

    # 四角縫線孔
    for hx, hy in ((1.6, 1.6), (PLATE_W - 1.6, 1.6), (1.6, PLATE_H - 1.6), (PLATE_W - 1.6, PLATE_H - 1.6)):
        svg.circle(X(hx), Y(hy), 0.9 * S, "#ffffff", "#4a7a3a", 1.6)

    # 尺寸線
    dim_h(svg, X(0), X(PLATE_W), Y(-6), "50", ext_from=Y(0), size=15)
    dim_v(svg, Y(0), Y(PLATE_H), X(PLATE_W + 6), "30", ext_from=X(PLATE_W), size=15)
    dim_h(svg, X(-USB_CLEAR_L), X(0), Y(-6), "約 30", ext_from=Y(cy - USB_CLEAR_W / 2))
    yb = Y(PLATE_H + 7)
    dim_h(svg, X(0), X(XIAO_X), yb, "2", ext_from=Y(PLATE_H))
    dim_h(svg, X(XIAO_X), X(XIAO_X + XIAO_W), yb, "21（XIAO）", ext_from=Y(PLATE_H))
    dim_h(svg, X(XIAO_X + XIAO_W), X(gx0), yb, "4", ext_from=Y(PLATE_H))
    dim_h(svg, X(gx0), X(gx0 + GY_W), yb, "21（GY-521）", ext_from=Y(PLATE_H))
    dim_v(svg, Y(xy0), Y(xy0 + XIAO_H), X(-USB_CLEAR_L - 5), "17.8", ext_from=X(-USB_CLEAR_L))
    dim_v(svg, Y(gy0), Y(gy0 + GY_H), X(PLATE_W + 16), "16", ext_from=X(gx0 + GY_W))

    # 圖例
    lx, ly = 40, Y(PLATE_H + 15)
    svg.text(lx, ly, "接線：同顏色的圈用有外皮的細線連起來（走板子背面，交叉沒關係）", 15, INK, weight="bold")
    items = [
        (RED, "XIAO 3V3 → GY-521 VCC"),
        (BLACK, "XIAO GND → GY-521 GND 和 AD0（位址 0x68）"),
        (BLUE, "XIAO D4（GPIO6）→ SDA"),
        (AMBER, "XIAO D5（GPIO7）→ SCL"),
    ]
    for i, (color, label) in enumerate(items):
        cx_ = lx + 12 + (i % 2) * 460
        cy_ = ly + 30 + (i // 2) * 26
        svg.circle(cx_, cy_ - 5, 8, "none", color, 2.6)
        svg.text(cx_ + 18, cy_, label, 13, INK)
    notes = [
        "灰字腳位（XDA、XCL、INT）不接。棕色虛線框＝板子背面貼魔鬼氈刺面 25 × 40 mm；四角白圈＝可穿線縫在頭帶上。",
        "盒子方案：洞洞板裁到放得進盒子（例如 49 × 27 × 14 mm 盒，兩塊模組間距縮到 1–2 mm），USB-C 對準盒子開孔。",
    ]
    for i, t in enumerate(notes):
        svg.text(lx, ly + 96 + i * 22, t, 13, MUTED)

    # 比例尺 10 mm
    sx, sy = W - 140, 36
    svg.rect(sx, sy, 5 * S, 8, INK, INK, 1)
    svg.rect(sx + 5 * S, sy, 5 * S, 8, "#ffffff", INK, 1)
    svg.text(sx, sy + 24, "0", 12, INK, "middle")
    svg.text(sx + 10 * S, sy + 24, "10 mm", 12, INK, "middle")
    return svg.save("layout-top.svg")


# --------------------------------------------------------------------------- 側視圖


def wearing_side() -> Path:
    S = 20.0  # px / cm
    X0, Y0 = 330.0, 430.0  # (0, 0)：x = 後腦最突點，y = 耳道高度
    W, H = 1000, 980

    def P(x, y):
        return f"{X0 + x * S:.1f},{Y0 - y * S:.1f}"

    def px(x):
        return X0 + x * S

    def py(y):
        return Y0 - y * S

    svg = Svg(
        W,
        H,
        "配戴側視圖",
        "從受試者右側看。頭帶繞過前額與後腦枕外隆凸，感測板在後腦，USB 線綁在頭帶上、留鬆弛環、夾在衣領。示意，尺寸依實際。",
    )
    svg.text(30, 40, "配戴側視圖（示意、尺寸依實際；約 1 cm = 20 px）", 22, INK, weight="bold")
    svg.text(30, 66, "從受試者右側看。頭圍約 55 cm 的成人，頭長（眉間到後腦）約 19–20 cm。", 15, MUTED)

    # 肩膀與衣領
    svg.add(
        f'<path d="M{P(-6.5, -22)} C{P(-5.5, -18.5)} {P(-1, -17)} {P(3.3, -16.4)} L{P(14.2, -16.6)} '
        f'C{P(18.5, -17.2)} {P(22, -19)} {P(23.5, -22)} Z" fill="#dbe7f3" stroke="{INK}" stroke-width="1.6"/>'
    )
    svg.add(
        f'<path d="M{P(2.6, -16.0)} C{P(6, -17.4)} {P(11, -17.5)} {P(14.8, -16.3)}" fill="none" stroke="#5b7da8" stroke-width="5"/>'
    )

    # 頭＋頸輪廓（面向右）
    head = (
        f"M{P(3.4, -16.2)} C{P(3.0, -12)} {P(2.6, -8)} {P(2.2, -5.2)} "
        f"C{P(1.4, -3.4)} {P(0.6, -1.8)} {P(0.4, 0.3)} "
        f"C{P(-0.1, 2.0)} {P(-0.1, 3.4)} {P(0.2, 4.6)} "
        f"C{P(1.4, 10.5)} {P(5.5, 13.6)} {P(9.6, 13.7)} "
        f"C{P(14.2, 13.6)} {P(18.2, 10.4)} {P(19.1, 6.6)} "
        f"C{P(19.5, 5.0)} {P(19.6, 3.8)} {P(19.4, 2.6)} "
        f"C{P(19.3, 2.2)} {P(19.2, 2.0)} {P(19.3, 1.6)} "
        f"L{P(21.0, -1.6)} C{P(21.1, -1.9)} {P(20.6, -2.3)} {P(19.9, -2.3)} "
        f"C{P(20.2, -3.0)} {P(20.3, -3.8)} {P(20.0, -4.3)} "
        f"C{P(19.8, -4.8)} {P(19.9, -5.3)} {P(20.0, -5.7)} "
        f"C{P(20.1, -6.6)} {P(19.9, -8.4)} {P(18.8, -9.4)} "
        f"C{P(17.6, -10.4)} {P(16.0, -10.4)} {P(14.8, -10.2)} "
        f"C{P(14.2, -12.4)} {P(14.3, -14.6)} {P(14.6, -16.4)} Z"
    )
    svg.add(f'<clipPath id="headClip"><path d="{head}"/></clipPath>')
    svg.add(f'<path d="{head}" fill="#f6e3d3" stroke="{INK}" stroke-width="2"/>')
    svg.add(f'<path d="M{P(16.9, 1.4)} q{0.6 * S:.1f},{-0.5 * S:.1f} {1.4 * S:.1f},0" fill="none" stroke="{INK}" stroke-width="1.6"/>')
    svg.add(
        f'<ellipse cx="{px(9.2):.1f}" cy="{py(-0.6):.1f}" rx="{1.5 * S:.1f}" ry="{2.9 * S:.1f}" '
        f'transform="rotate(12 {px(9.2):.1f} {py(-0.6):.1f})" fill="#efcdb4" stroke="{INK}" stroke-width="1.4"/>'
    )

    # 頭帶：前高後低；前緣在眉毛上方，後方壓在枕外隆凸
    f_lo, f_hi = 3.1, 3.1 + BAND_W
    b_lo, b_hi = -2.2, -2.2 + BAND_W
    band = f"M{P(-1, b_hi)} L{P(21, f_hi)} L{P(21, f_lo)} L{P(-1, b_lo)} Z"
    svg.add(f'<path d="{band}" fill="#3a7d44" opacity="0.88" clip-path="url(#headClip)"/>')
    tilt = -13.3  # 頭帶在圖上的傾角（度）
    svg.text(px(12.8), py(4.85) + 5, "彈性運動頭帶（寬 4–6 cm）", 14, "#ffffff", "middle", "bold",
             f'transform="rotate({tilt} {px(12.8):.1f} {py(4.85):.1f})"')

    # 枕外隆凸
    eop = (0.42, 0.3)
    svg.circle(px(eop[0]), py(eop[1]), 4.5, "#b91c1c", "#ffffff", 1.2)

    # 感測板：側面看到的是厚約 8 mm、高 30 mm
    svg.rect(px(-0.75), py(1.8), 0.9 * S, 3.0 * S, "#2f3e4e", "#111", 1.4, 3)
    svg.rect(px(-0.75) - 7, py(0.75), 9, 0.9 * S, "#a9b4bf", "#444", 1, 2)  # USB-C 插頭（朝右耳）

    # USB 線：沿頭帶往前 → 耳後往下 → 鬆弛環 → 衣領夾 → 電腦
    cable = (
        f"M{P(-0.95, 0.3)} C{P(-0.6, -1.1)} {P(1.4, -1.5)} {P(3.6, -1.2)} "
        f"C{P(5.6, -1.6)} {P(6.6, -3.2)} {P(6.4, -5.2)} "
        f"C{P(6.2, -7.4)} {P(5.6, -9.0)} {P(5.4, -10.6)} "
        f"C{P(5.2, -12.6)} {P(3.2, -13.4)} {P(3.4, -11.9)} "
        f"C{P(3.6, -10.6)} {P(6.6, -11.2)} {P(5.6, -13.4)} "
        f"C{P(5.0, -14.6)} {P(4.7, -15.6)} {P(4.9, -16.6)} "
        f"C{P(5.4, -18.6)} {P(8.6, -20.4)} {P(12.5, -22.0)}"
    )
    svg.add(f'<path d="{cable}" fill="none" stroke="#111827" stroke-width="3.2" stroke-linecap="round"/>')
    svg.add(f'<path d="M{P(12.5, -22.0)} L{P(15.2, -23.0)}" stroke="#111827" stroke-width="3.2" marker-end="url(#arrInk)"/>')
    svg.text(px(15.8), py(-23.0) + 5, "接電腦 USB（線長 1 m 以上）", 14, INK, "start", "bold")
    svg.rect(px(3.2), py(-0.6), 0.9 * S, 1.5 * S, "#f59e0b", "#7c4a03", 1.2, 3)  # 束線魔鬼氈
    svg.rect(px(4.2), py(-16.0), 1.5 * S, 1.1 * S, "#9ca3af", "#374151", 1.4, 3)  # 衣領夾

    # 左側標註欄：文字靠右對齊在 x = LX，引線從文字右邊連到目標
    LX = 262.0

    def callout(target, ty, lines, color=INK):
        tx_, ty_ = px(target[0]), py(target[1])
        svg.line(LX + 6, ty - 5, tx_, ty_, MUTED, 1, 'stroke-dasharray="2 3"')
        svg.circle(tx_, ty_, 2.5, MUTED, MUTED, 0.5)
        for i, s in enumerate(lines):
            svg.text(LX, ty + i * 19, s, 14 if i == 0 else 13, color if i == 0 else MUTED, "end",
                     "bold" if i == 0 else "normal")

    callout((-0.75, 1.6), py(7.0), ["感測板 50 × 30 mm", "XIAO＋GY-521，約 12 g", "USB-C 朝右耳"])
    callout(eop, py(2.6), ["枕外隆凸", "後腦中間最突出的骨頭", "頭帶後方壓在這裡、繫緊"], "#b91c1c")
    callout((3.6, -0.6), py(-2.4), ["束線魔鬼氈", "把線綁在頭帶上：線被拉到", "時受力的是頭帶，不是感測板"])
    callout((4.2, -12.0), py(-10.6), ["鬆弛環（約 10 cm）", "轉頭、低頭、抬頭時", "線不會被拉直"])
    callout((4.2, -15.5), py(-16.2), ["衣領夾", "長尾夾或曬衣夾，", "把線夾在衣領後方"])

    # 尺寸：頭長、頭帶寬
    dim_h(svg, px(0), px(HEAD_LEN), py(15.4), "頭長約 19–20 cm（頭圍約 55 cm）", ext_from=py(13.0), size=14)
    dim_v(svg, py(f_hi), py(f_lo), px(22.4), "4–6 cm", ext_from=px(19.6), size=14)

    # 比例尺 5 cm
    sx, sy = W - 170, H - 50
    for i in range(5):
        svg.rect(sx + i * S, sy, S, 8, INK if i % 2 == 0 else "#ffffff", INK, 1)
    svg.text(sx, sy + 24, "0", 12, INK, "middle")
    svg.text(sx + 5 * S, sy + 24, "5 cm", 12, INK, "middle")
    svg.text(30, H - 34, "示意圖：只有頭長、頭帶寬、感測板大小照比例畫；頭形、線的走法依實際調整。", 13, MUTED)
    return svg.save("wearing-side.svg")


# --------------------------------------------------------------------------- PNG


def cjk_family() -> str | None:
    """找一個系統裡的中文字型（cairosvg 只用 font-family 的第一個名稱，不會自己找替代字型）。"""
    try:
        out = subprocess.run(["fc-list", ":lang=zh", "family"], capture_output=True, text=True, check=False).stdout
    except OSError:
        return None
    for line in out.splitlines():
        name = line.split(",")[0].strip()
        if name and "Mono" not in name:
            return name
    return None


def export_png(paths: list[Path]) -> None:
    try:
        import cairosvg  # type: ignore
    except ImportError:
        print("沒有 cairosvg，略過 PNG（改用：uv run --with cairosvg python3 make_drawings.py --png）")
        return
    family = cjk_family()
    if family is None:
        print("找不到中文字型（fc-list :lang=zh 是空的），略過 PNG；SVG 用瀏覽器看即可")
        return
    for p in paths:
        svg_text = p.read_text(encoding="utf-8").replace(FONT, f"'{family}'")
        out = p.with_suffix(".png")
        cairosvg.svg2png(bytestring=svg_text.encode("utf-8"), write_to=str(out), scale=1.5)
        print(f"PNG: {out.name}（字型 {family}）")


def main() -> None:
    paths = [layout_top(), wearing_side()]
    for p in paths:
        print("SVG:", p.name)
    if "--png" in sys.argv:
        export_png(paths)


if __name__ == "__main__":
    main()
