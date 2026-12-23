# Usage: pip install fonttools brotli; python3 community/web/scripts/make-digit-fonts.py community/web/public/fonts
# Build digits-only Atkinson subsets whose zero has no slash (U12). Outer contour kept; the two
# slashed counters become one oval counter: the outer contour scaled into their combined box.
#
# Chromium bug: font-variant-numeric: tabular-nums substitutes zero -> zero.tf via GSUB tnum.
# TTGlyphPen.glyph() resets the pen, so assigning pen.glyph() a second time wrote an empty
# zero.tf. After subsetting that empty glyph is glyph00011, so "40" renders as "4 " (blank 0).
import copy
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.reverseContourPen import ReverseContourPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools import subset

def contours(rec):
    out, cur = [], []
    for op, args in rec.value:
        cur.append((op, args))
        if op in ("closePath", "endPath"):
            out.append(cur); cur = []
    return out

def bounds(c, gs):
    bp = BoundsPen(gs)
    for op, args in c: getattr(bp, op)(*args)
    return bp.bounds

def oval_zero_glyph(gs):
    rec = RecordingPen(); gs["zero"].draw(rec)
    cs = contours(rec)
    bs = [bounds(c, gs) for c in cs]
    area = lambda b: (b[2]-b[0])*(b[3]-b[1])
    oi = max(range(len(cs)), key=lambda i: area(bs[i]))
    outer, ob = cs[oi], bs[oi]
    inner = [bs[i] for i in range(len(cs)) if i != oi]
    if not inner:
        pen = TTGlyphPen(gs)
        for op, args in outer: getattr(pen, op)(*args)
        return pen.glyph()
    ib = (min(b[0] for b in inner), min(b[1] for b in inner), max(b[2] for b in inner), max(b[3] for b in inner))
    sx = (ib[2]-ib[0]) / (ob[2]-ob[0]); sy = (ib[3]-ib[1]) / (ob[3]-ob[1])
    ocx, ocy = (ob[0]+ob[2])/2, (ob[1]+ob[3])/2
    icx, icy = (ib[0]+ib[2])/2, (ib[1]+ib[3])/2
    pen = TTGlyphPen(gs)
    for op, args in outer: getattr(pen, op)(*args)
    tp = TransformPen(ReverseContourPen(pen), (sx, 0, 0, sy, icx - sx*ocx, icy - sy*ocy))
    for op, args in outer: getattr(tp, op)(*args)
    return pen.glyph()

def glyph_has_ink(g):
    n = getattr(g, "numberOfContours", None)
    if n is None: return False
    if n > 0: return True
    if n == -1: return True  # composite; components reference a live glyph
    return False

def assert_digits_have_ink(path):
    f = TTFont(path)
    glyf = f["glyf"]
    cmap = {}
    for t in f["cmap"].tables:
        cmap.update(t.cmap)
    for code in range(0x30, 0x3A):
        name = cmap.get(code)
        assert name, f"{path} missing cmap for {chr(code)}"
        assert glyph_has_ink(glyf[name]), f"{path} {name} ({chr(code)}) has no ink"
    if "GSUB" in f:
        gsub = f["GSUB"].table
        for rec in gsub.FeatureList.FeatureRecord:
            if rec.FeatureTag != "tnum":
                continue
            for li in rec.Feature.LookupListIndex:
                for st in gsub.LookupList.Lookup[li].SubTable:
                    mapping = getattr(st, "mapping", None) or {}
                    for src, dst in mapping.items():
                        if src == "zero" or src.endswith("zero"):
                            assert glyph_has_ink(glyf[dst]), (
                                f"{path} tnum maps {src} -> {dst} which has no ink "
                                f"(contours={getattr(glyf[dst], 'numberOfContours', None)})"
                            )

def build(src, dst, family):
    f = TTFont(src)
    gs = f.getGlyphSet()
    g = oval_zero_glyph(gs)
    g.recalcBounds(f["glyf"])
    f["glyf"]["zero"] = g
    # tnum substitutes zero.tf (tabular figures). Copy the oval, keep tabular metrics.
    if "zero.tf" in f["glyf"].glyphs:
        tf = copy.deepcopy(g)
        tf.recalcBounds(f["glyf"])
        f["glyf"]["zero.tf"] = tf
    # OFL 1.1: "Atkinson" and "Hyperlegible" are Reserved Font Names, so the modified font gets its own
    # name. Copyright (ID 0) and license (IDs 13, 14) records are kept.
    ps = family.replace(" ", "") + "-" + ("Bold" if "700" in src else "Regular")
    for rec_ in f["name"].names:
        if rec_.nameID in (1, 16): rec_.string = family
        elif rec_.nameID in (3, 4): rec_.string = family + (" Bold" if "700" in src else "")
        elif rec_.nameID == 6: rec_.string = ps
        elif rec_.nameID in (17,): rec_.string = "Bold" if "700" in src else "Regular"
    opts = subset.Options(); opts.flavor = "woff2"; opts.layout_features = ["tnum", "pnum"]; opts.name_IDs = ["*"]
    s = subset.Subsetter(opts); s.populate(unicodes=range(0x30, 0x3A)); s.subset(f)
    f.flavor = "woff2"; f.save(dst)
    assert_digits_have_ink(dst)

d = sys.argv[1]
build(f"{d}/atkinson-400.woff2", f"{d}/sl-digits-400.woff2", "Shroom Labs Digits")
build(f"{d}/atkinson-700.woff2", f"{d}/sl-digits-700.woff2", "Shroom Labs Digits")
