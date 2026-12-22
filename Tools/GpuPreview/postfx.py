"""Nachbearbeitung der Shader-Vorschau: gleiche Pässe und Werte wie Runtime/Render/PostFX.cs, Originalshader RePlanetPostFX.shader.
Änderungen an PostFX.Render() bitte hier nachziehen (Abschnitte tragen dieselben Überschriften)."""
import re, math
import numpy as np
import moderngl
from render import Prog, col

HEAD = ""


def passes(ctx, path):
    s = open(path, encoding="utf-8").read()
    inc = re.sub(r"#pragma[^\n]*", "", "\n".join(re.findall(r"CGINCLUDE(.*?)ENDCG", s, re.S)))
    out = []
    for b in re.findall(r"CGPROGRAM(.*?)ENDCG", s, re.S):
        out.append(Prog(ctx, inc, re.search(r"vertex\s+(\w+)", b).group(1), re.search(r"fragment\s+(\w+)", b).group(1), "PostFX"))
    return out


def run(R, a):
    ctx, sc, W, H = R.ctx, R.sc, R.W, R.H
    look = dict(sc["look"])
    for kv in a.set:
        k, v = kv.split("=")
        look[k] = [float(x) for x in v.split(",")] if "," in v else float(v)
    q = a.quality
    ps = passes(ctx, a.fxshader)
    P_PRE, P_DOWN, P_UP, P_SMASK, P_SBLUR, P_COMP, P_AO, P_AOB = range(8)
    r, u, f = R.axes
    tanY = math.tan(math.radians(sc["fov"]) / 2); tanX = tanY * W / H
    v = {"_WorldSpaceCameraPos": R.cam, "_ZBufferParams": R.base["_ZBufferParams"], "_ScreenParams": R.base["_ScreenParams"], "_ProjectionParams": R.base["_ProjectionParams"],
         "unity_ObjectToWorld": np.eye(4), "_Time": R.base["_Time"]}
    M = np.eye(4); M[0, 0] = M[1, 1] = 2; M[0, 3] = M[1, 3] = -1
    v["unity_MatrixVP"] = M
    v["unity_MatrixV"] = R.V
    for n, x in sc["globals"].items(): v[n] = x
    for n, (sx, sy) in {"_RayBL": (-1, -1), "_RayBR": (1, -1), "_RayTL": (-1, 1), "_RayTR": (1, 1)}.items():
        v[n] = list(f + r * sx * tanX + u * sy * tanY) + [0]
    # Luftperspektive
    fc = col(sc["fogColor"])[:3]
    v["_FogColor"] = fc + [look["FogMax"]]
    v["_FogParams"] = [sc["fogDensity"], look["FogFalloff"], look["FogBase"], 1 if sc.get("fog", True) else 0]
    v["_FogParams2"] = [0.25 if a.scene.find("intro_") >= 0 else 0.85, 3, look["FogLinear"], 1]
    sd = np.array(look["SunDir"], float); v["_SunDirW"] = list(sd) + [0]
    v["_SunColor"] = col(look["SunColor"])[:3] + [look["FogSunScatter"]]
    # Farbkorrektur
    ex = sc["exposure"] * look["Exposure"]
    v["_Grade"] = [ex, look["Contrast"], look["Saturation"], look["Vibrance"]]
    v["_ShadowTint"] = col(look["ShadowTint"])[:3] + [look["SplitAmount"]]
    v["_HighlightTint"] = col(look["HighlightTint"])[:3] + [look["SplitAmount"]]
    v["_VignetteColor"] = col(look["VignetteColor"])
    v["_Fx"] = [look["Vignette"], 0.012 if q >= 2 else 0, 0.0025 if q >= 3 else 0, 0.37]
    # Konturen und Umgebungsverdeckung
    v["_ViewInfo"] = [tanX, tanY, 1 if q >= 2 else 0, 0]
    v["_EdgeParams"] = [look["Outline"] * (1 if q >= 2 else 0.8), max(1, H / 1080), look["OutlineFadeStart"], look["OutlineFadeEnd"]]
    v["_EdgeColor"] = col(look["OutlineColor"])
    ao = q >= 2 and look["AO"] > 0.01
    v["_AOParams"] = [1.3, look["AO"], 14 if q >= 3 else 8, 70]
    v["_AOParams2"] = [1 if ao else 0, 0, 0, 0]
    texs = dict(R.def_tex)
    for n, i in sc["globalTexs"].items(): texs[n] = R.tex(i)
    quad = ctx.buffer(np.array([[0, 0, 0, 1, 0, 0], [1, 0, 0, 1, 1, 0], [0, 1, 0, 1, 0, 1], [1, 1, 0, 1, 1, 1]], np.float32).tobytes())
    ctx.disable(moderngl.DEPTH_TEST | moderngl.CULL_FACE | moderngl.BLEND)

    def get(w, h, fmt=4):
        t = ctx.texture((max(1, int(w)), max(1, int(h))), 4, dtype="f2")
        t.filter = (moderngl.LINEAR, moderngl.LINEAR); t.repeat_x = t.repeat_y = False
        return t

    def blit(src, dst, pi, **extra):
        p = ps[pi]
        v["_MainTex_TexelSize"] = [1 / src.width, 1 / src.height, src.width, src.height]
        tx = dict(texs); tx["_MainTex"] = src; tx.update(extra)
        for n, t in extra.items(): v[n + "_TexelSize"] = [1 / t.width, 1 / t.height, t.width, t.height]
        p.set(v); p.bind(tx, R.def_tex)
        fb = ctx.framebuffer([dst]); fb.use(); fb.viewport = (0, 0, dst.width, dst.height)
        names = {a.split("_")[-1]: a for a in p.attrs}
        cont = [(quad, "4f 2x4" if False else ("4f 8x" if "texcoord" not in names else "4f 2f"), names["vertex"], *([names["texcoord"]] if "texcoord" in names else []))]
        ctx.vertex_array(p.p, cont).render(moderngl.TRIANGLE_STRIP)

    src = R.colr; src.filter = (moderngl.LINEAR, moderngl.LINEAR)
    aot = R.white
    if ao:
        aot = get(W // 2, H // 2); blit(src, aot, P_AO); tmp = get(W // 2, H // 2)
        v["_AOParams2"] = [1, 0, 1 / aot.width, 0]; blit(aot, tmp, P_AOB)
        v["_AOParams2"] = [1, 0, 0, 1 / aot.height]; blit(tmp, aot, P_AOB)
    # Bloom
    lv = 6 if q >= 3 else 5 if q == 2 else 4
    v["_Bloom"] = [look["BloomThreshold"], look["BloomThreshold"] * 0.5, look["Bloom"], 20]
    down = []; w, h = W // 2, H // 2
    for i in range(lv):
        d = get(w, h); blit(src if i == 0 else down[-1], d, P_PRE if i == 0 else P_DOWN); down.append(d); w //= 2; h //= 2
    v["_Bloom"] = [look["BloomThreshold"], look["BloomThreshold"] * 0.5, look["Bloom"] * 3 / lv, 20]
    bloom = down[-1]
    for i in range(lv - 2, -1, -1):
        up = get(down[i].width, down[i].height); blit(bloom, up, P_UP, _BloomTex=down[i]); bloom = up
    # Sonnenstrahlen
    shafts = R.black; v["_SunScreen"] = [0.5, 0.5, 0, 1]
    if q >= 2 and look["ShaftStrength"] > 0.01:
        z = sd @ f
        if z > 0:
            sx, sy = (sd @ r / z / tanX) * 0.5 + 0.5, (sd @ u / z / tanY) * 0.5 + 0.5
            out = max(max(-sx, sx - 1), max(-sy, sy - 1))
            st = look["ShaftStrength"] * min(1, max(0, 1 - out * 2.5))
            if st > 0.01:
                v["_SunScreen"] = [sx, sy, st, W / H]; v["_ShaftColor"] = col(look["SunColor"])
                thr = look["ShaftThreshold"] / max(0.05, ex)
                v["_ShaftParams"] = [0, thr, 0.93, 0.9]
                shafts = get(W // 4, H // 4); blit(src, shafts, P_SMASK); sl = 0.035
                for k in range(3 if q >= 3 else 2):
                    v["_ShaftParams"] = [sl, thr, 0.93, 0.9]; t = get(W // 4, H // 4); blit(shafts, t, P_SBLUR); shafts = t; sl *= 2.6
    # Zusammensetzen
    dst = get(W, H)
    blit(src, dst, P_COMP, _BloomTex=bloom, _ShaftTex=shafts, _AOTex=aot)
    if a.debug == "ao": dst = aot
    return np.frombuffer(dst.read(), np.float16).reshape(dst.height, dst.width, 4)[..., :3].astype(np.float32)
