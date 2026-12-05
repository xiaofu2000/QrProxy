#!/usr/bin/env python3
"""生成 qrProxy 图标的六个候选（1024×1024 SVG，macOS 图标网格：机身 824 居中）。
用法：python3 design-demos/logo/build.py
"""
import os

OUT = os.path.dirname(os.path.abspath(__file__))


def squircle(x=100.0, y=100.0, w=824.0, r=185.4):
    """macOS 图标机身：824×824、圆角 185.4 的连续曲率圆角矩形（UIBezierPath 连续圆角的常用近似）"""
    a, b, c, d, e, f, g = 1.528665, 1.088493, 0.868407, 0.631494, 0.372824, 0.169060, 0.074911
    x0, y0, x1, y1 = x, y, x + w, y + w

    def p(px, py):
        return f"{px:.1f} {py:.1f}"

    def curve(*pts):
        return "C" + " ".join(p(px, py) for px, py in pts)

    return (
        "M" + p(x0 + a * r, y0) + "L" + p(x1 - a * r, y0)
        + curve((x1 - b * r, y0), (x1 - c * r, y0), (x1 - d * r, y0 + g * r))
        + curve((x1 - e * r, y0 + f * r), (x1 - f * r, y0 + e * r), (x1 - g * r, y0 + d * r))
        + curve((x1, y0 + c * r), (x1, y0 + b * r), (x1, y0 + a * r))
        + "L" + p(x1, y1 - a * r)
        + curve((x1, y1 - b * r), (x1, y1 - c * r), (x1 - g * r, y1 - d * r))
        + curve((x1 - f * r, y1 - e * r), (x1 - e * r, y1 - f * r), (x1 - d * r, y1 - g * r))
        + curve((x1 - c * r, y1), (x1 - b * r, y1), (x1 - a * r, y1))
        + "L" + p(x0 + a * r, y1)
        + curve((x0 + b * r, y1), (x0 + c * r, y1), (x0 + d * r, y1 - g * r))
        + curve((x0 + e * r, y1 - f * r), (x0 + f * r, y1 - e * r), (x0 + g * r, y1 - d * r))
        + curve((x0, y1 - c * r), (x0, y1 - b * r), (x0, y1 - a * r))
        + "L" + p(x0, y0 + a * r)
        + curve((x0, y0 + b * r), (x0, y0 + c * r), (x0 + g * r, y0 + d * r))
        + curve((x0 + f * r, y0 + e * r), (x0 + e * r, y0 + f * r), (x0 + d * r, y0 + g * r))
        + curve((x0 + c * r, y0), (x0 + b * r, y0), (x0 + a * r, y0))
        + "Z"
    )


BODY = squircle()

EDGE_DEFS = (
    '<linearGradient id="edge" x1="0" y1="100" x2="0" y2="924" gradientUnits="userSpaceOnUse">'
    '<stop offset="0" stop-color="#fff" stop-opacity="{top}"/>'
    '<stop offset="0.35" stop-color="#fff" stop-opacity="0"/>'
    '<stop offset="0.7" stop-color="#000" stop-opacity="0"/>'
    '<stop offset="1" stop-color="#000" stop-opacity="{bottom}"/>'
    "</linearGradient>"
)


def wrap(defs, inner, edge_top=0.45, edge_bottom=0.22):
    edge = EDGE_DEFS.format(top=edge_top, bottom=edge_bottom)
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">'
        f'<defs><clipPath id="b"><path d="{BODY}"/></clipPath>{edge}{defs}</defs>'
        f'<g clip-path="url(#b)">{inner}'
        f'<path d="{BODY}" fill="none" stroke="url(#edge)" stroke-width="10"/></g>'
        "</svg>"
    )


def grad(id_, stops, x1=0, y1=100, x2=0, y2=924):
    s = "".join(
        f'<stop offset="{o}" stop-color="{c}"' + (f' stop-opacity="{a}"' if a is not None else "") + "/>"
        for o, c, a in stops
    )
    return (
        f'<linearGradient id="{id_}" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" '
        f'gradientUnits="userSpaceOnUse">{s}</linearGradient>'
    )


def icon_a():
    """A · qr 连字：圆环是端口（q 的字碗），竖笔往下走，顶上分出去的一臂是 r，也是出口"""
    defs = grad("g", [(0, "#22CB86", None), (1, "#0A9459", None)])
    w = 'fill="none" stroke="#fff" stroke-width="90" stroke-linecap="round"'
    inner = (
        f'<path d="{BODY}" fill="url(#g)"/>'
        '<g transform="translate(34 -40)">'
        f'<circle cx="410" cy="468" r="132" {w}/>'
        f'<path d="M542 336V768" {w}/>'
        f'<path d="M542 440C542 370 596 336 678 336" {w}/>'
        "</g>"
    )
    return wrap(defs, inner, 0.5, 0.2)


def icon_b():
    """B · 跳线盘：一块硬件面板，三个插孔三个端口，三根跳线各走各的"""
    jy = 392
    defs = (
        grad("g", [(0, "#F3F3EE", None), (1, "#D4D4CE", None)])
        + grad("ring", [(0, "#FFFFFF", None), (1, "#ABABA4", None)], y1=jy - 92, y2=jy + 92)
        + grad("or", [(0, "#FF7A3D", None), (1, "#F2480F", None)], y1=jy - 74, y2=jy + 74)
        + grad("bk", [(0, "#3A3A3A", None), (1, "#0E0E0E", None)], y1=jy - 74, y2=jy + 74)
        + grad("yl", [(0, "#FFD75A", None), (1, "#F5B400", None)], y1=jy - 74, y2=jy + 74)
        + '<filter id="sh" x="-20%" y="-20%" width="140%" height="140%">'
        '<feGaussianBlur stdDeviation="11"/></filter>'
    )
    mono = 'font-family="Menlo, ui-monospace, monospace" font-weight="700" font-size="44" text-anchor="middle" fill="#5A5A55"'

    def jack(x):
        return (
            f'<circle cx="{x}" cy="{jy}" r="92" fill="url(#ring)" stroke="#8C8C86" stroke-width="3"/>'
            f'<circle cx="{x}" cy="{jy}" r="66" fill="#2B2B2B"/>'
        )

    def cable(x, y_run, r, fill, stroke):
        k = r * 0.45
        path = f"M{x} {jy}V{y_run - r}C{x} {y_run - k} {x + k} {y_run} {x + r} {y_run}H990"
        return (
            f'<path d="{path}" transform="translate(12 14)" fill="none" stroke="#000" stroke-opacity="0.24" '
            'stroke-width="60" stroke-linecap="round" filter="url(#sh)"/>'
            f'<path d="{path}" fill="none" stroke="{stroke}" stroke-width="58" stroke-linecap="round"/>'
            f'<circle cx="{x}" cy="{jy}" r="74" fill="{fill}"/>'
            f'<circle cx="{x}" cy="{jy}" r="29" fill="{stroke}"/>'
            f'<circle cx="{x}" cy="{jy}" r="29" fill="#000" fill-opacity="0.16"/>'
        )

    def led(x):
        return (
            f'<circle cx="{x}" cy="186" r="22" fill="#2DD274" fill-opacity="0.25"/>'
            f'<circle cx="{x}" cy="186" r="12" fill="#1FBF63"/>'
        )

    xs = (286, 496, 706)
    inner = (
        f'<path d="{BODY}" fill="url(#g)"/>'
        + "".join(led(x) for x in xs)
        + "".join(f'<text x="{x}" y="266" {mono}>{t}</text>' for x, t in zip(xs, ("8888", "1900", "7001")))
        + "".join(jack(x) for x in xs)
        + cable(xs[0], 836, 180, "url(#or)", "#F2480F")
        + cable(xs[1], 718, 150, "url(#bk)", "#161616")
        + cable(xs[2], 600, 120, "url(#yl)", "#F5B400")
    )
    return wrap(defs, inner, 0.9, 0.18)


def icon_c():
    """C · 穿环：一支箭穿过三个不同颜色的环，每个环是一跳"""
    hoops = [
        (352, "y", "#FFD95A", "#F0A400"),
        (512, "n", "#62E592", "#18A651"),
        (672, "u", "#63BBFF", "#1B74DB"),
    ]
    defs = grad("g", [(0, "#2C2D31", None), (1, "#0F1012", None)])
    for _, k, c1, c2 in hoops:
        defs += grad(k, [(0, c1, None), (1, c2, None)], y1=316, y2=708)
    defs += "".join(
        f'<clipPath id="r{k}"><rect x="{cx}" y="250" width="200" height="524"/></clipPath>'
        for cx, k, _, _ in hoops
    )

    def hoop(cx, k, clip=False):
        c = f' clip-path="url(#r{k})"' if clip else ""
        under = (
            f'<ellipse cx="{cx}" cy="512" rx="76" ry="200" fill="none" stroke="#0F1012" '
            f'stroke-opacity="0.55" stroke-width="72"/>'
            if clip
            else ""
        )
        return (
            f"<g{c}>{under}"
            f'<ellipse cx="{cx}" cy="512" rx="76" ry="200" fill="none" stroke="url(#{k})" stroke-width="52"/>'
            f'<path d="M{cx - 58} 395A76 196 0 0 1 {cx + 22} 318" fill="none" stroke="#fff" '
            'stroke-opacity="0.38" stroke-width="10" stroke-linecap="round"/></g>'
        )

    arrow = (
        '<path d="M176 512H800" fill="none" stroke="#0F1012" stroke-opacity="0.5" stroke-width="80" stroke-linecap="round"/>'
        '<path d="M176 512H800" fill="none" stroke="#F6F6F3" stroke-width="50" stroke-linecap="round"/>'
        '<path d="M792 434L882 512L792 590Z" fill="#F6F6F3" stroke="#F6F6F3" stroke-width="26" stroke-linejoin="round"/>'
    )
    inner = (
        f'<path d="{BODY}" fill="url(#g)"/>'
        + "".join(hoop(cx, k) for cx, k, _, _ in hoops)
        + arrow
        + "".join(hoop(cx, k, True) for cx, k, _, _ in hoops)
    )
    return wrap(defs, inner, 0.28, 0.4)


def icon_d():
    """D · 回：三层叠起来的玻璃框，像正对着看一条隧道，也是二维码的定位角"""
    defs = (
        grad("g", [(0, "#1CC8BE", None), (0.55, "#1B7FD0", None), (1, "#2A3FB8", None)], x1=140, y1=140, x2=884, y2=884)
        + grad("f1", [(0, "#FFFFFF", 0.98), (1, "#FFFFFF", 0.8)], x1=250, y1=300, x2=760, y2=810)
        + grad("f2", [(0, "#FFFFFF", 0.62), (1, "#FFFFFF", 0.36)], x1=390, y1=330, x2=700, y2=640)
        + '<filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="16"/></filter>'
    )

    def frame(cx, cy, size, rx, sw, stroke):
        x, y = cx - size / 2, cy - size / 2
        return (
            f'<rect x="{x + 10}" y="{y + 18}" width="{size}" height="{size}" rx="{rx}" fill="none" '
            f'stroke="#0B1F5C" stroke-opacity="0.3" stroke-width="{sw}" filter="url(#sh)"/>'
            f'<rect x="{x}" y="{y}" width="{size}" height="{size}" rx="{rx}" fill="none" '
            f'stroke="{stroke}" stroke-width="{sw}"/>'
        )

    inner = (
        f'<path d="{BODY}" fill="url(#g)"/>'
        '<rect x="506" y="398" width="120" height="120" rx="30" fill="#0B1F5C" fill-opacity="0.3" '
        'transform="translate(8 14)" filter="url(#sh)"/>'
        '<rect x="506" y="398" width="120" height="120" rx="30" fill="#fff"/>'
        + frame(539, 485, 292, 70, 48, "url(#f2)")
        + frame(512, 512, 480, 116, 66, "url(#f1)")
    )
    return wrap(defs, inner, 0.5, 0.2)


def icon_e():
    """E · :q：端口写法里的冒号加 q，后面跟一根光标"""
    defs = grad("g", [(0, "#1B1D21", None), (1, "#08090B", None)])
    inner = (
        f'<path d="{BODY}" fill="url(#g)"/>'
        f'<path d="{BODY}" fill="none" stroke="#3A3E44" stroke-width="8"/>'
        '<g transform="translate(10 -40)">'
        '<circle cx="292" cy="432" r="42" fill="#59D499"/>'
        '<circle cx="292" cy="590" r="42" fill="#59D499"/>'
        '<circle cx="504" cy="512" r="114" fill="none" stroke="#F4F4F1" stroke-width="72"/>'
        '<path d="M618 362V790" fill="none" stroke="#F4F4F1" stroke-width="72"/>'
        '<rect x="724" y="362" width="30" height="300" rx="15" fill="#FF6363"/>'
        "</g>"
    )
    return wrap(defs, inner, 0.18, 0.5)


def icon_f():
    """F · 分水：三股水从左边并在一起流进来，往右各走各的，用月白、松石、朱砂三个传统色"""
    defs = grad("g", [(0, "#2B4566", None), (1, "#172840", None)])
    bands = [
        ("#EDF4F3", "M20 426H380C520 426 560 268 760 268"),
        ("#3FBFAD", "M20 512H800"),
        ("#E8573A", "M20 598H380C520 598 560 756 760 756"),
    ]
    ends = [(760, 268), (800, 512), (760, 756)]
    inner = f'<path d="{BODY}" fill="url(#g)"/>'
    for color, d in bands:
        inner += f'<path d="{d}" fill="none" stroke="{color}" stroke-width="86" stroke-linecap="round"/>'
    for x, y in ends:
        inner += f'<circle cx="{x}" cy="{y}" r="19" fill="#1D3150"/>'
    return wrap(defs, inner, 0.3, 0.35)


ICONS = {
    "a-qr-ligature": icon_a,
    "b-patch-bay": icon_b,
    "c-hoops": icon_c,
    "d-glass-frames": icon_d,
    "e-colon-q": icon_e,
    "f-fenshui": icon_f,
}

if __name__ == "__main__":
    for name, fn in ICONS.items():
        path = os.path.join(OUT, f"{name}.svg")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(fn())
        print("wrote", path, os.path.getsize(path), "bytes")
