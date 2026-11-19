"""生成桌面版图标：深色底 + 从左向右展开的三级支线，对应「一条支线长成大纲」。

用法：python3 scripts/make-icon.py
输出：assets/icon.png（1024×1024，electron-builder 会据此生成 .icns / .ico）
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

S = 2048  # 先画 2 倍再缩小，边缘更干净
OUT = 1024

BG_TOP = (38, 29, 66)
BG_BOTTOM = (10, 8, 26)
LINE = (104, 87, 160)
ROOT = (255, 255, 255)
NODES = [
    (1250, 590, (196, 181, 253)),
    (1250, 1024, (167, 139, 250)),
    (1250, 1458, (129, 140, 248)),
]

ROOT_XY = (560, 1024)
ROOT_R = 150
ELBOW_X = 880
NODE_R = 118
LINE_W = 32


def rounded_mask(size: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return mask


def main() -> None:
    canvas = Image.new("RGB", (S, S), BG_BOTTOM)
    draw = ImageDraw.Draw(canvas)

    for y in range(S):
        t = y / (S - 1)
        draw.line(
            [(0, y), (S, y)],
            fill=tuple(round(a + (b - a) * t) for a, b in zip(BG_TOP, BG_BOTTOM)),
        )

    # 连线先画，圆点盖住端点
    for x, y, _ in NODES:
        draw.line([ROOT_XY, (ELBOW_X, y)], fill=LINE, width=LINE_W)
        draw.line([(ELBOW_X, y), (x, y)], fill=LINE, width=LINE_W)
        draw.ellipse(
            [ELBOW_X - LINE_W // 2, y - LINE_W // 2, ELBOW_X + LINE_W // 2, y + LINE_W // 2],
            fill=LINE,
        )

    for x, y, color in NODES:
        draw.ellipse([x - NODE_R, y - NODE_R, x + NODE_R, y + NODE_R], fill=color)

    # 根节点：白色实心 + 内部深色圆，做出「起点」的嵌套感
    rx, ry = ROOT_XY
    draw.ellipse([rx - ROOT_R, ry - ROOT_R, rx + ROOT_R, ry + ROOT_R], fill=ROOT)
    inner = 72
    draw.ellipse([rx - inner, ry - inner, rx + inner, ry + inner], fill=BG_BOTTOM)

    icon = canvas.resize((OUT, OUT), Image.LANCZOS)
    icon.putalpha(rounded_mask(OUT, 230))

    out = Path(__file__).resolve().parent.parent / "assets" / "icon.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    icon.save(out)
    print("icon ->", out, f"{OUT}x{OUT}")

    # Windows 只认 .ico，一并生成多尺寸，免得打包时又退回 Electron 默认图标
    ico = out.with_suffix(".ico")
    icon.save(ico, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print("icon ->", ico)


if __name__ == "__main__":
    main()
