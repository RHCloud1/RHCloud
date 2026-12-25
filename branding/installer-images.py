"""Draws the two pictures of the Windows installer from the logo. Needs nothing but Python.

Usage: python3 branding/installer-images.py   (from the repository root)

Both are twice the size NSIS asks for (164x314 and 150x57), so that they stay sharp on scaled screens.
"""

import struct
import zlib

LOGO = 'branding/logo-rounded-transparent.png'
OUT = 'src-tauri/packages/windows/'


def read_png(path):
    data = open(path, 'rb').read()
    pos, packed = 8, b''
    while pos < len(data):
        size, kind = struct.unpack('>I4s', data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + size]
        if kind == b'IHDR':
            width, height = struct.unpack('>II', body[:8])
            assert body[8:] == b'\x08\x06\0\0\0', 'expects 8 bit RGBA'
        elif kind == b'IDAT':
            packed += body
        pos += 12 + size
    raw, stride, rows, above = zlib.decompress(packed), width * 4, [], bytes(width * 4)
    for y in range(height):
        start = y * (stride + 1)
        method, line = raw[start], bytearray(raw[start + 1:start + 1 + stride])
        for i in range(stride):
            a = line[i - 4] if i >= 4 else 0
            b, c = above[i], above[i - 4] if i >= 4 else 0
            if method == 1:
                add = a
            elif method == 2:
                add = b
            elif method == 3:
                add = (a + b) // 2
            elif method == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                add = a if pa <= pb and pa <= pc else b if pb <= pc else c
            else:
                add = 0
            line[i] = (line[i] + add) & 255
        rows.append(bytes(line))
        above = line
    return width, height, rows


def shrink(image, width):
    """Averages over the covered area; colours come out multiplied by their opacity."""
    w, h, rows = image
    scale = w / width
    height = round(h / scale)
    out = []
    for y in range(height):
        y0, y1, line = y * scale, min((y + 1) * scale, h), []
        for x in range(width):
            x0, x1, total, area = x * scale, min((x + 1) * scale, w), [0.0] * 4, 0.0
            for sy in range(int(y0), min(int(y1) + 1, h)):
                fy = min(y1, sy + 1) - max(y0, sy)
                if fy <= 0:
                    continue
                for sx in range(int(x0), min(int(x1) + 1, w)):
                    part = (min(x1, sx + 1) - max(x0, sx)) * fy
                    if part <= 0:
                        continue
                    r, g, b, a = rows[sy][sx * 4:sx * 4 + 4]
                    k = part * a / 255
                    total[0] += r * k
                    total[1] += g * k
                    total[2] += b * k
                    total[3] += k
                    area += part
            line.append([v / area for v in total])
        out.append(line)
    return width, height, out


def paint(canvas, logo, left, top):
    w, h, rows = logo
    for y in range(h):
        for x in range(w):
            r, g, b, a = rows[y][x]
            under = canvas[top + y][left + x]
            canvas[top + y][left + x] = [under[0] * (1 - a) + r, under[1] * (1 - a) + g, under[2] * (1 - a) + b]


def circle(canvas, cx, cy, radius, colour, opacity):
    for y in range(max(0, int(cy - radius - 1)), min(len(canvas), int(cy + radius + 2))):
        for x in range(max(0, int(cx - radius - 1)), min(len(canvas[0]), int(cx + radius + 2))):
            inside = radius + 0.5 - ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) ** 0.5
            k = max(0.0, min(1.0, inside)) * opacity
            if k:
                canvas[y][x] = [u * (1 - k) + c * k for u, c in zip(canvas[y][x], colour)]


def write_bmp(path, canvas):
    width, height = len(canvas[0]), len(canvas)
    pad = bytes(-width * 3 % 4)
    body = b''.join(
        b''.join(bytes(max(0, min(255, round(v))) for v in (p[2], p[1], p[0])) for p in row) + pad
        for row in reversed(canvas)
    )
    header = struct.pack('<IiiHHIIiiII', 40, width, height, 1, 24, 0, len(body), 5669, 5669, 0, 0)
    open(path, 'wb').write(struct.pack('<2sIHHI', b'BM', 54 + len(body), 0, 0, 54) + header + body)


logo = read_png(LOGO)
CYAN, BLUE = (0x4B, 0xC9, 0xF3), (0x2B, 0x8F, 0xE8)

# Welcome and finish page: the app's light background, a hint of clouds at the bottom.
W, H = 328, 628
top, bottom = (0xF4, 0xF8, 0xFC), (0xD3, 0xE9, 0xFA)
sidebar = [[[t + (b - t) * y / (H - 1) for t, b in zip(top, bottom)] for _ in range(W)] for y in range(H)]
for cx, cy, radius, colour, opacity in (
    (70, 640, 150, CYAN, 0.16),
    (250, 660, 190, BLUE, 0.14),
    (330, 560, 90, CYAN, 0.12),
):
    circle(sidebar, cx, cy, radius, colour, opacity)
mark = shrink(logo, 212)
paint(sidebar, mark, (W - mark[0]) // 2, 190)
write_bmp(OUT + 'sidebar.bmp', sidebar)

# Top right corner of the pages in between, which are white there.
header = [[[255.0] * 3 for _ in range(300)] for _ in range(114)]
mark = shrink(logo, 114)
paint(header, mark, 300 - mark[0] - 24, (114 - mark[1]) // 2)
write_bmp(OUT + 'header.bmp', header)
