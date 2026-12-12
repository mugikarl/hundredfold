"""Render pixel-art product images for every product in catalog.json.

Shot 1: item sprite on a framed vellum plate with the floor tier's glow + rarity pips.
Shot 2: the item in an iron inventory slot on dark stone, with class + floor emblems.
Output: catalog/images/<handle>-1.jpg and -2.jpg (1120x1120, nearest-neighbour scaled).

Usage: python catalog/render_sprites.py [--only handle ...] [--sheet]
Needs Pillow.
"""
import argparse, json, math, random, re
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
ASSETS = HERE.parent / "theme" / "assets"
IMG_DIR = HERE / "images"
PLATE, PLATE_SCALE = 44, 25  # shot 1: 44 px screen -> 1100 px
SLOT, SLOT_SCALE = 64, 17    # shot 2: 64 px screen -> 1088 px

C = {  # theme tokens (theme/config/settings_schema.json defaults)
    "bg": "#26241f", "bg_deep": "#1d1b17", "surface": "#302d27", "fog": "#4a463e",
    "vellum": "#e6dcc6", "ink": "#2a241c", "gold": "#b8975a", "gold_hi": "#e0c48a",
    "iron": "#8f897c", "ember": "#d9822b", "outline": "#1a1815",
}
TIER = {"verdant": "#8fb46a", "archive": "#5fb3a8", "forge": "#e5823a", "frost": "#aed2e4", "summit": "#ddb94f"}
RARITY = {"common": "#a8a294", "uncommon": "#86b86f", "rare": "#6ea9de", "epic": "#b98ae0", "legendary": "#e6a83e"}
RARITY_N = {"common": 1, "uncommon": 2, "rare": 3, "epic": 4, "legendary": 5}


def hx(s):
    s = s.lstrip("#")
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t):
    a, b = hx(a) if isinstance(a, str) else a, hx(b) if isinstance(b, str) else b
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


# ----------------------------------------------------------------------------------------------
# Sprite toolkit. A sprite is a list of rows of palette chars ('.' = empty).
# Palette values: "#hex" (flat) or ("#base", "#light", "#dark") for automatic edge shading.
# ----------------------------------------------------------------------------------------------

def G(s):
    rows = [r.rstrip() for r in s.strip("\n").splitlines()]
    w = max(len(r) for r in rows)
    return [list(r.ljust(w, ".")) for r in rows]


def blank(w, h):
    return [["."] * w for _ in range(h)]


def put(g, x, y, ch):
    if 0 <= y < len(g) and 0 <= x < len(g[0]):
        g[y][x] = ch


def rect(g, x, y, w, h, ch):
    for j in range(y, y + h):
        for i in range(x, x + w):
            put(g, i, j, ch)


def disc(g, cx, cy, r, ch, only=None):
    for j in range(len(g)):
        for i in range(len(g[0])):
            if (i + .5 - cx) ** 2 + (j + .5 - cy) ** 2 <= r * r and (only is None or g[j][i] in only):
                g[j][i] = ch


def ring(g, cx, cy, r0, r1, ch):
    for j in range(len(g)):
        for i in range(len(g[0])):
            d = (i + .5 - cx) ** 2 + (j + .5 - cy) ** 2
            if r0 * r0 <= d <= r1 * r1:
                g[j][i] = ch


def stamp(g, pattern, x, y):
    for j, row in enumerate(G(pattern)):
        for i, ch in enumerate(row):
            if ch != ".":
                put(g, x + i, y + j, ch)


def scatter(g, ch, on, n, seed):
    rnd = random.Random(seed)
    cells = [(i, j) for j, r in enumerate(g) for i, c in enumerate(r) if c in on]
    for i, j in rnd.sample(cells, min(n, len(cells))):
        g[j][i] = ch


EMB = {  # small class emblems for garments
    "shield": "eeeee\neEEEe\neEEEe\n.eEe.\n..e..",
    "book": "ee.ee\neEeEe\neEeEe\neeeee",
    "arrows": "e...e\n.e.e.\n..e..\n.e.e.\ne...e",
    "lantern": ".eee.\n.e.e.\neEEEe\neEEEe\n.eee.",
    "feather": "...ee\n..eEe\n.eEe.\neEe..\ne....",
}

HOODIE = """
........hhhhhhhh........
......hhhhhhhhhhhh......
.....hhhhddddddhhhh.....
.....hhhddddddddhhh.....
.....hhhddddddddhhh.....
....bhhhhddddddhhhhb....
..bbbbhhhhhhhhhhhhbbbb..
.bbbbbbbbbbsbbbbbbbbbbb.
bbbbbbbbbbbsbbbbbbbbbbbb
bbbbsbbbbbbsbbbbbbbsbbbb
bbbbsbbbbbbsbbbbbbbsbbbb
bbbbsbbbbbbbbbbbbbbsbbbb
bbbbsbbbbbbbbbbbbbbsbbbb
bbbbsbbbbbbbbbbbbbbsbbbb
bbbbsbbbbbbbbbbbbbbsbbbb
bbbbsbbbbssssssbbbbsbbbb
bbbbsbbbsbbbbbbsbbbsbbbb
bbbbsbbbsbbbbbbsbbbsbbbb
cccc.bbbbbbbbbbbbbbb.cccc
cccc.bbbbbbbbbbbbbbb.cccc
.....ccccccccccccccc.....
"""

TEE = """
......bbbbb..bbbbb......
...bbbbbbbbddbbbbbbbb...
.bbbbbbbbbbbbbbbbbbbbbb.
bbbbbbbbbbbbbbbbbbbbbbbb
bbbbbsbbbbbbbbbbbbbsbbbb
.bbbbsbbbbbbbbbbbbbsbbb.
...bbsbbbbbbbbbbbbbsb...
.....sbbbbbbbbbbbbbs....
.....bbbbbbbbbbbbbbb....
.....bbbbbbbbbbbbbbb....
.....bbbbbbbbbbbbbbb....
.....bbbbbbbbbbbbbbb....
.....bbbbbbbbbbbbbbb....
.....bbbbbbbbbbbbbbb....
.....bbbbbbbbbbbbbbb....
.....bbbbbbbbbbbbbbb....
.....bbbbbbbbbbbbbbb....
.....sssssssssssssss....
"""

BEANIE = """
........pppp........
.......pppppp.......
........pppp........
......bbbbbbbb......
....bbbbbbbbbbbb....
...bbsbbsbbsbbsbb...
..bbsbbsbbsbbsbbsbb.
..bsbbsbbsbbsbbsbbb.
.bbsbbsbbsbbsbbsbbsb
.bsbbsbbsbbsbbsbbsbb
.bsbbsbbsbbsbbsbbsbb
cccccccccccccccccccc
crcrcrcrcrcrcrcrcrcr
crcrcrcrcrcrcrcrcrcr
cccccccccccccccccccc
"""

CLOAK = """
.........hhhhhh.........
.......hhhhhhhhhh.......
......hhhnnnnnnhhh......
......hhnddddddnhh......
......hhnddddddnhh......
......hhnnddddnnhh......
.....bbhhhnnnnhhhbb.....
....bbbbbhhhgghhhbbbb...
...bbbbbbbbbggbbbbbbbb..
...bbbbfbbbbnbbbbfbbbb..
..bbbbbfbbbbnbbbbbfbbbb.
..bbbbbfbbbbnbbbbbfbbbb.
..bbbbfbbbbbnbbbbbbfbbb.
.bbbbbfbbbbbnbbbbbbfbbbb
.bbbbbfbbbbbnbbbbbbfbbbb
.bbbbfbbbbbbnbbbbbbbfbbb
bbbbbfbbbbbbnbbbbbbbfbbb
bbbbbfbbbbbbnbbbbbbbfbbb
bbbbfbbbbbbbnbbbbbbbbfbb
bbbbfbbbbbbbnbbbbbbbbfbb
bbbbfbbbbbbbnbbbbbbbbfbb
bbbbbbbbbbbbnbbbbbbbbbbb
"""


def garment(template, pal, emblem=None, at=None, emblem_pal=None):
    g = G(template)
    if emblem:
        stamp(g, EMB[emblem], *at)
    p = dict(pal)
    p.update(emblem_pal or {})
    return g, p


VAN = {"b": ("#4b4f55", "#6a7077", "#34373c"), "h": ("#4b4f55", "#6a7077", "#34373c"), "s": "#34373c",
       "d": "#1d1b17", "c": "#3c4045", "e": "#e5823a", "E": "#f2a95e"}
WAR = {"b": ("#5f7d3b", "#7f9d55", "#445a29"), "h": ("#5f7d3b", "#7f9d55", "#445a29"), "s": "#445a29",
       "d": "#1f2a14", "c": "#4d6830", "e": "#e6dcc6", "E": "#b8975a"}
ARC = {"b": ("#2f6f6a", "#3f8a84", "#22504d"), "s": "#22504d", "d": "#173836", "e": "#e6dcc6", "E": "#2f6f6a"}
CHA = {"b": ("#e9e1cc", "#f6f0e1", "#c9bfa6"), "s": "#c9bfa6", "d": "#aed2e4", "e": "#7fb0c8", "E": "#e6a83e"}


def S_vanguard_hoodie():
    return garment(HOODIE, VAN, "shield", (13, 9))


def S_warden_hoodie():
    return garment(HOODIE, WAR, "arrows", (13, 9))


def S_arcanist_tee():
    return garment(TEE, ARC, "book", (10, 6))


def S_chaplain_tee():
    return garment(TEE, CHA, "lantern", (10, 5))


def S_vanguard_beanie():
    g, p = garment(BEANIE, {"b": ("#4b4f55", "#6a7077", "#34373c"), "s": "#3c4045", "p": ("#4b4f55", "#6a7077", "#34373c"),
                            "c": ("#3c4045", "#565b61", "#2b2e32"), "r": "#2b2e32"})
    stamp(g, "eeee\neEEe\neEEe\n.ee.", 8, 11)
    p.update({"e": "#e5823a", "E": "#f2a95e"})
    return g, p


def S_candlehood():
    g, p = garment(BEANIE, {"b": ("#e9e1cc", "#f6f0e1", "#c9bfa6"), "s": "#d6ccb4", "p": ("#e9e1cc", "#f6f0e1", "#c9bfa6"),
                            "c": ("#aed2e4", "#cde4ef", "#7fb0c8"), "r": "#8fbcd2"})
    stamp(g, ".ee.\neEEe\neEEe\n.ee.", 8, 11)
    p.update({"e": "#2a241c", "E": "#e6a83e"})
    return g, p


def S_fletcher_cap():
    g = G("""
.....bbbbbbbbb..........
...bbbbbbbbbbbbb........
..bbbbbbsbbbbbbbb.......
.bbbbbbbsbbbbbbbbb......
.bbbbbbbsbbbbbbbbbb.....
bbbbbbbbsbbbbbbbbbb.....
bbbbbbbbsbbbbbbbbbb.....
ssssssssssssssssssvvvvv.
.......kk.....vvvvvvvvvv
.......kk.......vvvvvvv.
""")
    stamp(g, EMB["feather"], 3, 2)
    return g, {"b": ("#6b7444", "#868f58", "#50572f"), "s": "#50572f", "v": ("#5b633a", "#737c4b", "#40462a"),
               "k": "#b8975a", "e": "#e6dcc6", "E": "#c9bfa6"}


def S_bucket_hat():
    g = G("""
.....bbbbbbbbbbbb.....
....bbbbbbbbbbbbbb....
...bbbbbbbbbbbbbbbb...
...bbbbbbbbbbbbbbbb...
...bbbbbbbbbbbbbbbb...
...bbbbbbbbbbbbbbbb...
...ssssssssssssssss...
..bbbbbbbbbbbbbbbbbb..
.vvvvvvvvvvvvvvvvvvvv.
vvvvvvvvvvvvvvvvvvvvvv
.vvvvvvvvvvvvvvvvvvvv.
""")
    stamp(g, EMB["book"], 9, 2)
    return g, {"b": ("#2f6f6a", "#3f8a84", "#22504d"), "s": "#22504d", "v": ("#2a625e", "#3a7f79", "#1d4643"),
               "e": "#e6dcc6", "E": "#2f6f6a"}


def cloak(pal, deco=None, seed=0):
    g = G(CLOAK)
    if deco == "stars":
        scatter(g, "x", "b", 26, seed); scatter(g, "X", "b", 6, seed + 1)
    if deco == "moss":
        scatter(g, "m", "bh", 70, seed); scatter(g, "M", "bh", 40, seed + 1)
    if deco == "lantern":
        stamp(g, "e.e\neee", 11, 1)
    return g, pal


def S_starweave():
    return cloak({"b": ("#232a4a", "#323b63", "#181d35"), "h": ("#232a4a", "#323b63", "#181d35"), "f": "#181d35",
                  "n": "#3b2f55", "d": "#0f1222", "g": "#b9c0c6", "x": "#b9c0c6", "X": "#f4f8fb"}, "stars", 7)


def S_vigil_cloak():
    return cloak({"b": ("#aed2e4", "#cde4ef", "#7fb0c8"), "h": ("#aed2e4", "#cde4ef", "#7fb0c8"), "f": "#8fbcd2",
                  "n": "#f3ecdc", "d": "#2a3a44", "g": "#8a6a3a", "e": "#e6a83e"}, "lantern")


def S_mossweave():
    return cloak({"b": ("#55703a", "#6e8c4c", "#3e5329"), "h": ("#55703a", "#6e8c4c", "#3e5329"), "f": "#3e5329",
                  "n": "#c9b48e", "d": "#1a2410", "g": "#a0794a", "m": "#4a6232", "M": "#6a8746"}, "moss", 3)


def S_forgeguard_cape():
    g = G("""
.........dddddd.........
......bbbddddddbbb......
....bbbbbbddddbbbbbbb...
...bbggbbbbbbbbbbbbbbb..
..bbgGGgbbbbbbbbbbbbbbb.
..bbgGGgbbbbbbbbbbbbbbb.
.bbbbggbbbfbbbbbfbbbbbbb
.bbbbbbbbbfbbbbbfbbbbbbb
bbbbbbbbbfbbbbbbbfbbbbbb
bbbbbbbbbfbbbbbbbfbbbbbb
bbbbbbbbfbbbbbbbbbfbbbbb
bbbbbbbbfbbbbbbbbbfbbbbb
bbbbbbbbfbbbbbbbbbfbbbbb
oooooooooooooooooooooooo
oOoooOooooOoooOoooooOooo
o.oo.ooo.ooo.oo.ooo.oo.o
""")
    return g, {"b": ("#3c3f44", "#55595f", "#2a2c30"), "f": "#2a2c30", "d": "#1d1b17", "g": "#8f897c", "G": "#c9c3b5",
               "o": ("#e5823a", "#f2a95e", "#b5601f"), "O": "#f6c27d"}


def S_inkwisp_pins():
    g = blank(28, 18)
    rect(g, 0, 0, 28, 18, "p")
    rect(g, 0, 2, 28, 1, "r")
    for y in (6, 10, 14):
        rect(g, 1, y, 26, 1, "q")
    drop = "..gg..\n.gttg.\ngttttg\ngtktkg\ngttttg\n.gttg.\n..gg.."
    for x, y in ((3, 5), (11, 8), (19, 5)):
        stamp(g, drop, x, y)
    return g, {"p": ("#f5efe0", "#fbf8f0", "#d8ccb2"), "r": "#c0504d", "q": "#cfdde6", "g": "#d9b65a",
               "t": ("#5fb3a8", "#8fd0c6", "#3f8a84"), "k": "#173836"}


def S_longbow_pins():
    g = blank(26, 24)
    rect(g, 0, 0, 26, 24, "p")
    rect(g, 12, 1, 2, 2, "h")
    for j in range(20):  # bow arc
        x = 3 + round(3 * math.sin(math.pi * j / 19))
        put(g, x, 2 + j, "z"); put(g, x + 1, 2 + j, "Z")
    rect(g, 3, 2, 1, 20, "w")
    rect(g, 16, 7, 6, 14, "z"); rect(g, 17, 8, 4, 12, "Z")
    for x in (17, 19, 21):
        rect(g, x, 3, 1, 4, "a"); put(g, x, 2, "f")
    return g, {"p": ("#b08a5a", "#c49f6c", "#8a6a42"), "h": "#5a4228", "z": "#7a5a32", "Z": "#a7804a",
               "w": "#e6dcc6", "a": "#5a4228", "f": "#8fb46a"}


def S_golden_stair_pin():
    g = blank(24, 24)
    disc(g, 12, 12, 12, "g")
    disc(g, 12, 12, 10.5, "m")
    scatter(g, "x", "m", 18, 5)
    rect(g, 6, 13, 12, 3, "G"); rect(g, 6, 13, 12, 1, "W"); rect(g, 6, 16, 12, 1, "D")
    rect(g, 9, 10, 9, 3, "G"); rect(g, 9, 10, 9, 1, "W")
    return g, {"g": ("#ddb94f", "#f3dc8b", "#a8862f"), "m": ("#1c2142", "#2a3160", "#12152c"), "x": "#c9c3ff",
               "G": "#ddb94f", "W": "#f6e7a8", "D": "#a8862f"}


def S_ironjaw():
    g = G("""
......bbbbbbbbbb......
....bbbbbbbbbbbbbb....
...bbbbobbbbbbbbbbb...
..bbbbbbobbbbbbobbbb..
.bbbbbbbbobbbbobbbbbb.
.bbbyybbbbbbbbbbyybbb.
bbbbyybbbbbbbbbbyybbbb
bbbbbbbbbbbbbbbbbbbbbb
bbjjjjjjjjjjjjjjjjjjbb
bbjwjjwjjjwjjwjjjwjjbb
bbjjjjjjjjjjjjjjjjjjbb
.bjjjojjjjjjjjjojjjjb.
..bbbbbbbbbbbbbbbbbb..
.bbbbbbbbbbbbbbbbbbbb.
.bbbbbbbbbbobbbbbbbbb.
.bbbb.bbbbbbbbbbb.bbbb
.bbbb............bbbb.
""")
    return g, {"b": ("#5a5650", "#77726a", "#403d38"), "j": ("#4a4742", "#625e57", "#35332f"), "o": "#f2853a",
               "y": "#ffd27a", "w": "#e6dcc6"}


def S_stag():
    g = G("""
.a.a..........a.a.
.aaa..........aaa.
..aLa........aLa..
...aa........aa...
....aa......aa....
.....aabbbbaa.....
...eebbbbbbbbee...
....ebbbbbbbbe....
.....bkbbbbkb.....
.....bbbbbbbb.....
......bbnnbb......
.......bbbb.......
.....bbbbbbbb.....
...bbbbccccbbbb...
..bbbbccccccbbbb..
..bbbbccccccbbbb..
..bbbbbccccbbbbb..
...bbb.bbbb.bbb...
...hhh......hhh...
""")
    return g, {"a": ("#7a5a32", "#9a7848", "#5a4228"), "L": "#8fb46a", "b": ("#a87a4e", "#c29468", "#82593a"),
               "e": "#c29468", "k": "#1a1815", "n": "#3a2410", "c": "#efe2c6", "h": "#5a4228"}


def S_pip():
    g = G("""
.......o........
.......oo.......
......ooo.......
......oyoo......
.....ooyyo......
....ooyyyoo.....
...ooyyyyyoo....
..ooyywwwyyoo...
..oyywwwwwyyo...
.ooyywwwwwyyoo..
.oyykwwwwwkyyo..
.oyykwwwwwkyyo..
.oyyywwwwwyyyo..
.oyyyyykyyyyyo..
.ooyyyyyyyyyoo..
..ooyyyyyyyoo...
....ooooooo.....
""")
    return g, {"o": "#d9822b", "y": "#f2a33a", "w": "#ffe3a3", "k": "#3a2410"}


def S_bookmoth():
    g = G("""
.......n..........n.......
........n........n........
.........n......n.........
..vvvvvv..bbbbbb..vvvvvv..
.vvvvvvvvbbbbbbbbvvvvvvvv.
vvqqqqvvvbkbbbbkbvvvqqqqvv
vvvvvvvvvbkbbbbkbvvvvvvvvv
vvqqqqqvvbbbbbbbbvvqqqqqvv
vvvvvvvvvvbbbbbbvvvvvvvvvv
.vvqqqvvvvbbbbbbvvvvqqqvv.
..vvvvvvvbbbbbbbbvvvvvvv..
...vvvvvvbbbbbbbbvvvvvv...
....vvvvtbbbbbbbbtvvvv....
...vvvvtttbbbbbbtttvvvv...
..vvqqvvttbbbbbbttvvqqvv..
..vvvvvvt.bbbbbb.tvvvvvv..
...vvvv....bbbb....vvvv...
""")
    return g, {"n": "#5a4228", "v": ("#eadfc2", "#f7f0de", "#c9bb98"), "q": "#5fb3a8", "t": "#3f8a84",
               "b": ("#b9a27a", "#d2bd96", "#8f7a58"), "k": "#1a1815"}


def S_wyrm():
    g = G("""
...........hhhh.........
.....f....hhhhhhh.......
.....ff..hhkhhhhhhh.....
......ffhhhhhhhhhhhh....
.......hhhhhhhhhhhh.....
........hhhhhh..........
.........bbbb...........
....ffbbbbbbbbbbb.......
...bbbbbbbbbbbbbbbb.....
..bbcccccccccccccbbb....
...bbbbbbbbbbbbbbbbbb...
..bbbbbbbbbbbbbbbbbbbbf.
.bbcccccccccccccccccbbff
..bbbbbbbbbbbbbbbbbbbb..
.bbbbbbbbbbbbbbbbbbbbbbb
bbccccccccccccccccccccbb
.bbbbbbbbbbbbbbbbbbbbbb.
""")
    return g, {"h": ("#aed2e4", "#d3e8f2", "#7fb0c8"), "b": ("#aed2e4", "#d3e8f2", "#7fb0c8"), "c": "#f4f8fb",
               "f": "#b9c0c6", "k": "#1a1815"}


def S_keycaps():
    g = blank(28, 20)
    rect(g, 0, 0, 28, 20, "i"); rect(g, 1, 1, 26, 18, "t")
    for (x, y) in ((1, 1), (25, 1), (1, 17), (25, 17)):
        rect(g, x, y, 2, 2, "R")
    for row in range(4):
        for col in range(6):
            x, y = 3 + col * 4, 3 + row * 4
            ch = "o" if (row, col) in ((0, 0), (3, 5), (1, 5), (3, 0)) else "k"
            rect(g, x, y, 3, 3, ch); rect(g, x, y, 3, 1, ch.upper())
    stamp(g, ".W.\n.W.\nWWW", 3, 3)  # sword on esc
    return g, {"i": ("#5a5650", "#77726a", "#403d38"), "t": "#1d1b17", "R": "#b8975a", "k": "#6f777e", "K": "#9aa1a7",
               "o": "#e5823a", "O": "#f2a95e", "W": "#1d1b17"}


def S_deskmat():
    g = blank(30, 18)
    rect(g, 0, 2, 24, 16, "m")
    rect(g, 1, 3, 22, 14, "p")
    for (x, y, w, h) in ((3, 5, 5, 3), (10, 4, 4, 5), (16, 6, 5, 4), (4, 11, 7, 3), (14, 12, 6, 3)):
        rect(g, x, y, w, h, "t")
    for x, y in ((8, 7), (9, 7), (14, 9), (15, 9), (11, 12), (12, 12)):
        put(g, x, y, "l")
    rect(g, 23, 0, 7, 18, "r"); rect(g, 23, 0, 7, 2, "R"); rect(g, 25, 0, 3, 1, "c")
    for y in range(3, 18, 3):
        rect(g, 24, y, 5, 1, "c")
    return g, {"m": "#22504d", "p": ("#d8ccb2", "#e6dcc6", "#b9ae98"), "t": "#5fb3a8", "l": "#22504d",
               "r": ("#2f6f6a", "#3f8a84", "#22504d"), "R": "#3f8a84", "c": "#22504d"}


def S_lantern():
    g = G("""
.......rrrr.......
......r....r......
.......rrrr.......
........ii........
.....iiiiiiii.....
....iiiiiiiiii....
...iiiiiiiiiiii...
...iggiwwwwiggi...
...igyiwyywiygi...
...igyiwyywiygi...
...igyiyYYyiygi...
...igyiyYYyiygi...
...igyiyyyyiygi...
...igyiyyyyiygi...
...iggiyyyyiggi...
...iiiiiiiiiiii...
....iiiiiiiiii....
...iiiiiiiiiiii...
..iiiiiiiiiiiiii..
""")
    return g, {"r": "#8f897c", "i": ("#3c3f44", "#5a5e64", "#2a2c30"), "g": "#d7c79a", "y": "#f2a33a",
               "Y": "#fff1c4", "w": "#ffe3a3"}


def S_vinyl():
    g = blank(30, 24)
    disc(g, 20, 12, 10, "o"); ring(g, 20, 12, 5, 5.8, "O"); disc(g, 20, 12, 3, "l"); disc(g, 20, 12, 0.9, "k")
    for k in range(0, 360, 40):
        a = math.radians(k)
        put(g, round(20 + 7.5 * math.cos(a)), round(12 + 7.5 * math.sin(a)), "s")
    rect(g, 0, 1, 22, 22, "v")
    rect(g, 1, 2, 20, 20, "a")
    rect(g, 1, 16, 20, 6, "c")
    rect(g, 9, 4, 4, 14, "t"); rect(g, 10, 3, 2, 1, "t"); rect(g, 8, 8, 6, 1, "T"); rect(g, 8, 13, 6, 1, "T")
    rect(g, 10, 6, 1, 1, "w"); rect(g, 11, 10, 1, 1, "w")
    scatter(g, "C", "c", 18, 2)
    return g, {"o": "#d9822b", "O": "#f2a95e", "s": "#b5601f", "l": "#e6dcc6", "k": "#1a1815", "v": "#1d1b17",
               "a": ("#2c4a6e", "#3e5f86", "#203852"), "c": "#e6dcc6", "C": "#c9cfd6", "t": "#4a463e",
               "T": "#5a5650", "w": "#ffd27a"}


def S_artbook():
    g = blank(24, 28)
    rect(g, 0, 0, 4, 28, "s"); rect(g, 4, 0, 20, 28, "c")
    rect(g, 5, 1, 18, 26, "g"); rect(g, 6, 2, 16, 24, "a")
    rect(g, 6, 18, 16, 8, "f")
    rect(g, 12, 5, 4, 16, "t"); rect(g, 13, 3, 2, 2, "t"); rect(g, 11, 9, 6, 1, "T"); rect(g, 11, 14, 6, 1, "T")
    put(g, 13, 7, "w"); put(g, 14, 11, "w"); put(g, 13, 16, "w")
    rect(g, 1, 3, 2, 1, "g"); rect(g, 1, 24, 2, 1, "g")
    scatter(g, "F", "f", 20, 9)
    return g, {"s": ("#5a2a24", "#7a3a30", "#401d19"), "c": "#6e3329", "g": "#ddb94f", "a": ("#3c4a68", "#4e5f82", "#2c3750"),
               "f": "#c9d4e2", "F": "#f4f8fb", "t": "#4a463e", "T": "#77726a", "w": "#ffd27a"}


def S_anvil_keychain():
    g = G("""
........rrrr........
.......r....r.......
.......r....r.......
........rrrr........
.........cc.........
.........cc.........
.........cc.........
.........cc.........
...aaaaaaaaaaaaaaa..
.aaaaaaaaaaaaaaaaa..
...aaaaaoooooaaaa...
......aaooooaaa.....
.......aaaaaaa......
......aaaaaaaaa.....
....aaaaaaaaaaaaa...
""")
    return g, {"r": "#b9c0c6", "c": "#8f897c", "a": ("#55595f", "#7a7f86", "#3c3f44"), "o": "#e5823a"}


def S_compass():
    g = blank(26, 28)
    for j in range(10):
        put(g, 6 + j, j, "c"); put(g, 19 - j, j, "c")
    disc(g, 13, 18, 9, "b"); disc(g, 13, 18, 7.5, "d"); disc(g, 13, 18, 6.3, "f")
    rect(g, 13, 13, 1, 5, "n"); rect(g, 13, 18, 1, 5, "s"); put(g, 13, 18, "k")
    for a in (0, 90, 180, 270):
        put(g, round(13 + 5.6 * math.cos(math.radians(a))), round(18 + 5.6 * math.sin(math.radians(a))), "k")
    rect(g, 11, 8, 5, 2, "b")
    return g, {"c": "#b8975a", "b": ("#c9a457", "#e6c77b", "#9a7a38"), "d": "#9a7a38", "f": ("#cfe5ef", "#eef7fb", "#aed2e4"),
               "n": "#c0504d", "s": "#4a463e", "k": "#2a241c"}


def S_bracelet():
    g = blank(26, 26)
    for k in range(12):
        a = math.radians(k * 30 + 15)
        x, y = 13 + 9.5 * math.cos(a), 11 + 8 * math.sin(a)
        disc(g, x, y, 1.9, "w" if k % 3 else "o")
    rect(g, 12, 19, 2, 2, "c")
    stamp(g, ".cc.\ncyyc\ncyyc\n.cc.", 11, 21)
    return g, {"w": ("#e9e6df", "#ffffff", "#c2bdb2"), "o": ("#9a6b3f", "#b88752", "#7a5230"), "c": "#b8975a",
               "y": "#f2a33a"}


def S_summit_cache():
    g = G("""
...gggggggggggggggggggggg...
..gkkkkkkkkkkkkkkkkkkkkkkg..
.gkkkkkkkkkkkkkkkkkkkkkkkkg.
.gkkkkkkkkkkkkkkkkkkkkkkkkg.
gkkkkkkkkkkkkkkkkkkkkkkkkkkg
gkkkkkkkkkkkkkkkkkkkkkkkkkkg
yyyyyyyyyyyyyyyyyyyyyyyyyyyy
gkkkkkkkkkkrrrrrkkkkkkkkkkkg
gkkkkkkkkkrrRRRrrkkkkkkkkkkg
gkkkkkkkkkrRRRRRrkkkkkkkkkkg
gkkkkkkkkkrrRRRrrkkkkkkkkkkg
gkkkkkkkkkkrrrrrkkkkkkkkkkkg
gkkkkkkkkkkkkkkkkkkkkkkkkkkg
gkkkkkkkkkkkkkkkkkkkkkkkkkkg
gkkkkkkkkkkkkkkkkkkkkkkkkkkg
gggggggggggggggggggggggggggg
""")
    for y in range(1, 15):
        if g[y][6] == "k": g[y][6] = "t"
        if g[y][21] == "k": g[y][21] = "t"
    return g, {"g": ("#ddb94f", "#f3dc8b", "#a8862f"), "k": ("#b08a5a", "#c49f6c", "#8a6a42"), "y": "#fff1c4",
               "r": "#a8862f", "R": "#ddb94f", "t": "#d9c39a"}


SPRITES = {
    "vanguard-guild-hoodie": S_vanguard_hoodie, "vanguard-bulwark-beanie": S_vanguard_beanie,
    "oathsword-keycap-set": S_keycaps, "ironjaw-plush": S_ironjaw, "arcanist-sigil-tee": S_arcanist_tee,
    "drowned-index-deskmat": S_deskmat, "starweave-cloak": S_starweave, "inkwisp-pin-set": S_inkwisp_pins,
    "warden-ranger-hoodie": S_warden_hoodie, "warden-fletcher-cap": S_fletcher_cap,
    "longbow-pin-set": S_longbow_pins, "thornback-stag-plush": S_stag, "pip-plush": S_pip,
    "chaplain-replica-lantern": S_lantern, "vigil-cloak": S_vigil_cloak, "chaplain-hymnal-tee": S_chaplain_tee,
    "hundredfold-ost-vinyl": S_vinyl, "spire-ascendant-art-book": S_artbook, "frostcrown-wyrm-plush": S_wyrm,
    "forgeguard-cape": S_forgeguard_cape, "anvil-oath-keychain": S_anvil_keychain,
    "drowned-scholar-bucket-hat": S_bucket_hat, "bookmoth-plush": S_bookmoth, "mossweave-field-cloak": S_mossweave,
    "waymark-compass-pendant": S_compass, "candlehood-beanie": S_candlehood, "vigil-bead-bracelet": S_bracelet,
    "sealed-summit-cache": S_summit_cache, "golden-stair-pin": S_golden_stair_pin,
}


def sprite_image(handle, outline=C["outline"]):
    """Render a sprite to an RGBA image (1 px per cell) with edge shading and a 1 px outline."""
    g, pal = SPRITES[handle]()
    h, w = len(g), len(g[0])
    img = Image.new("RGBA", (w + 2, h + 2), (0, 0, 0, 0))
    filled = lambda x, y: 0 <= y < h and 0 <= x < w and g[y][x] != "."
    for y in range(h):
        for x in range(w):
            ch = g[y][x]
            if ch == ".":
                continue
            col = pal[ch]
            if isinstance(col, tuple):
                base, light, dark = col
                if not filled(x + 1, y) or not filled(x, y + 1):
                    col = dark
                elif not filled(x - 1, y) or not filled(x, y - 1):
                    col = light
                else:
                    col = base
            img.putpixel((x + 1, y + 1), hx(col) + (255,))
    out = img.copy()
    for y in range(h + 2):
        for x in range(w + 2):
            if img.getpixel((x, y))[3]:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w + 2 and 0 <= ny < h + 2 and img.getpixel((nx, ny))[3]:
                    out.putpixel((x, y), hx(outline) + (255,))
                    break
    return out


def svg_pixels(path):
    """Rasterise the theme's rect-only pixel SVGs (M x yh w v h h-w z) to an RGBA image."""
    txt = path.read_text()
    vb = [int(v) for v in re.search(r'viewBox="0 0 (\d+) (\d+)"', txt).groups()]
    img = Image.new("RGBA", tuple(vb), (0, 0, 0, 0))
    for fill, d in re.findall(r'<path fill="(#[0-9a-fA-F]{6})" d="([^"]+)"', txt):
        for x, y, w, hh in re.findall(r"M(\d+) (\d+)h(\d+)v(\d+)h-\d+z", d):
            for j in range(int(hh)):
                for i in range(int(w)):
                    img.putpixel((int(x) + i, int(y) + j), hx(fill) + (255,))
    return img


# ----------------------------------------------------------------------------------------------
# Composition
# ----------------------------------------------------------------------------------------------

def texture(size, base, alts, n, seed):
    img = Image.new("RGB", (size, size), hx(base))
    rnd = random.Random(seed)
    for _ in range(n):
        img.putpixel((rnd.randrange(size), rnd.randrange(size)), hx(rnd.choice(alts)))
    return img


def glow(img, cx, cy, color, bands):
    for y in range(img.height):
        for x in range(img.width):
            d = math.hypot(x + .5 - cx, y + .5 - cy)
            for r, a in bands:
                if d <= r:
                    img.putpixel((x, y), mix(img.getpixel((x, y)), color, a))
                    break


def corners(img, inset):
    corner = svg_pixels(ASSETS / "frame-corner.svg")
    n = img.width
    for flipx in (False, True):
        for flipy in (False, True):
            c = corner
            if flipx: c = c.transpose(Image.FLIP_LEFT_RIGHT)
            if flipy: c = c.transpose(Image.FLIP_TOP_BOTTOM)
            x = n - inset - c.width if flipx else inset
            y = n - inset - c.height if flipy else inset
            img.paste(c, (x, y), c)


def border(img, inset, color):
    n = img.width
    for i in range(inset, n - inset):
        for p in ((i, inset), (i, n - 1 - inset), (inset, i), (n - 1 - inset, i)):
            img.putpixel(p, hx(color))


def pips(img, count, color, y):
    total = count * 4 - 1
    x0 = (img.width - total) // 2
    for k in range(count):
        cx = x0 + k * 4 + 1
        for dx, dy, col in ((0, -1, color), (-1, 0, color), (0, 0, C["gold_hi"]), (1, 0, color), (0, 1, color)):
            img.putpixel((cx + dx, y + dy), hx(col))


def tags_of(p):
    t = {}
    for tag in p["tags"]:
        k, _, v = tag.partition(":")
        t[k] = v
    return t



def shot_plate(p):
    t = tags_of(p)
    tier, rar = TIER[t.get("floor", "forge")], RARITY[t["rarity"]]
    N = PLATE
    img = texture(N, C["vellum"], ["#d8ccb2", "#efe6d3", "#ddd1b8"], 160, p["handle"])
    glow(img, N / 2, 21, tier, [(8, .42), (12, .30), (16, .18), (20, .09)])
    spr = sprite_image(p["handle"])
    sx, sy = (N - spr.width) // 2, 21 - spr.height // 2
    # soft floor shadow
    by = min(sy + spr.height + 1, 35)
    for x in range(sx + 3, sx + spr.width - 3):
        img.putpixel((x, by), mix(img.getpixel((x, by)), C["ink"], .25))
    img.paste(spr, (sx, sy), spr)
    border(img, 0, C["bg_deep"]); border(img, 1, C["bg_deep"]); border(img, 2, rar); border(img, 3, C["gold"])
    corners(img, 2)
    pips(img, RARITY_N[t["rarity"]], rar, 37)
    return img


def shot_slot(p):
    t = tags_of(p)
    tier, rar = TIER[t.get("floor", "forge")], RARITY[t["rarity"]]
    SCREEN = SLOT
    img = texture(SCREEN, C["bg"], [C["surface"], C["bg_deep"], "#2c2a24"], 380, p["handle"] + "s")
    for y in range(0, SCREEN, 7):  # stone courses
        for x in range(SCREEN):
            img.putpixel((x, y), hx(C["bg_deep"]))
        off = 0 if (y // 7) % 2 else 6
        for x in range(off, SCREEN, 12):
            for yy in range(y, min(y + 7, SCREEN)):
                img.putpixel((x, yy), hx(C["bg_deep"]))
    # inventory slot panel
    x0, y0, s = 14, 20, 36
    for y in range(y0, y0 + s):
        for x in range(x0, x0 + s):
            img.putpixel((x, y), hx(C["surface"]))
    glow(img, x0 + s / 2, y0 + s / 2, rar, [(10, .22), (15, .13), (19, .06)])
    for y in range(SCREEN):
        for x in range(SCREEN):
            if not (x0 <= x < x0 + s and y0 <= y < y0 + s):
                continue
            if x in (x0, x0 + s - 1) or y in (y0, y0 + s - 1):
                img.putpixel((x, y), hx(C["iron"]))
            elif x in (x0 + 1, x0 + s - 2) or y in (y0 + 1, y0 + s - 2):
                img.putpixel((x, y), hx(C["bg_deep"]))
    for cx, cy in ((x0 + 2, y0 + 2), (x0 + s - 4, y0 + 2), (x0 + 2, y0 + s - 4), (x0 + s - 4, y0 + s - 4)):
        for dx in range(2):
            for dy in range(2):
                img.putpixel((cx + dx, cy + dy), hx(C["gold"] if dx + dy == 0 else C["iron"]))
    spr = sprite_image(p["handle"])
    img.paste(spr, (x0 + (s - spr.width) // 2, y0 + (s - spr.height) // 2), spr)
    # emblems: class (top-left), floor (top-right), each on a small plate
    marks = []
    if "class" in t:
        marks.append((ASSETS / f"class-{t['class']}.svg", 1))
    marks.append((ASSETS / f"emblem-{t.get('floor', 'forge')}.svg", 2))
    for path, slot in marks:
        em = svg_pixels(path)
        ex = 3 if slot == 1 else SCREEN - 3 - em.width
        img.paste(em, (ex, 2), em)
    # tier stripe + rarity pips under the slot
    for x in range(x0, x0 + s):
        img.putpixel((x, y0 + s), hx(tier))
    pips(img, RARITY_N[t["rarity"]], rar, 60)
    return img


def save(img, path, scale):
    img.resize((img.width * scale, img.height * scale), Image.NEAREST).save(path, "JPEG", quality=92, subsampling=0, optimize=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--sheet", action="store_true", help="also write a contact sheet to catalog/images/_sheet.png")
    args = ap.parse_args()
    IMG_DIR.mkdir(exist_ok=True)
    products = json.load(open(HERE / "catalog.json", encoding="utf-8"))["products"]
    if args.only:
        products = [p for p in products if p["handle"] in args.only]
    tiles = []
    for p in products:
        a, b = shot_plate(p), shot_slot(p)
        save(a, IMG_DIR / f"{p['handle']}-1.jpg", PLATE_SCALE)
        save(b, IMG_DIR / f"{p['handle']}-2.jpg", SLOT_SCALE)
        tiles.append((a, b))
    print(f"Rendered {len(tiles) * 2} images to {IMG_DIR}")
    if args.sheet:
        cols, cell = 6, 256
        rows = math.ceil(len(tiles) * 2 / cols)
        sheet = Image.new("RGB", (cols * cell, rows * cell), (0, 0, 0))
        for i, im in enumerate(x for pair in tiles for x in pair):
            sheet.paste(im.resize((cell, cell), Image.NEAREST), ((i % cols) * cell, (i // cols) * cell))
        sheet.save(IMG_DIR / "_sheet.png")


if __name__ == "__main__":
    main()
