#!/usr/bin/env python3
"""Shader-Vorschau: zeichnet eine exportierte Spielszene mit den ECHTEN Shadern des Spiels – ohne Unity, ohne Grafikkarte.

Ablauf: Tools/RenderHarness schreibt mit RP_EXPORT=1 die Szene eines laufenden Spiels (SceneExport.cs). Dieses Programm
übersetzt die Unity-Shader (HLSL) mit glslang nach SPIR-V, mit spirv-cross nach GLSL und zeichnet sie über OpenGL (Mesa,
auf der CPU). Die Beleuchtung der Surface Shader bildet inc/Lighting.cginc nach (Unity BRDF1); Himmel, Wasser und die
gesamte Nachbearbeitung laufen als Originalcode. NICHT identisch mit Unity: Schattenkaskaden, SH-Umgebungslicht,
Partikel, 3D-Schrift und UI fehlen.

Aufruf: python3 Tools/GpuPreview/render.py <Szene ohne Endung> <Bild.png> [--size 1600x900] [--quality 2] [--set Name=Wert …]
        --set überschreibt Bildlook-Werte (z. B. --set AO=1.2), --raw ohne Nachbearbeitung
Voraussetzung: glslang-tools, spirv-cross, pip: moderngl numpy pillow; OpenGL über EGL (Mesa llvmpipe genügt).
"""
import sys
sys.modules.setdefault("render", sys.modules[__name__])
import os, re, json, subprocess, tempfile, hashlib, math, argparse
import numpy as np
import moderngl
from OpenGL import GL
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, "..", "..", "RePlanet", "Assets", "RePlanet", "Resources")
CACHE = os.path.join(tempfile.gettempdir(), "rp_shadercache")
os.makedirs(CACHE, exist_ok=True)

SURF = """
struct RpVIn { float3 vertex : POSITION; float3 normal : NORMAL; float2 uv : TEXCOORD0; float2 uv1 : TEXCOORD1; float4 color : COLOR; float4 m0 : TEXCOORD2; float4 m1 : TEXCOORD3; float4 m2 : TEXCOORD4; };
struct RpV2F { float4 pos : SV_POSITION; float3 rp_n : TEXCOORD0; float3 rp_wp : TEXCOORD1; %(decl)s };
float4 _MainTex_ST;
RpV2F rp_vert(RpVIn i)
{
    unity_ObjectToWorld = float4x4(i.m0, i.m1, i.m2, float4(0.0, 0.0, 0.0, 1.0));
    appdata_full v = (appdata_full)0;
    v.vertex = float4(i.vertex, 1.0); v.normal = i.normal; v.texcoord = float4(i.uv, 0.0, 0.0); v.texcoord1 = float4(i.uv1, 0.0, 0.0); v.color = i.color;
    RpV2F o = (RpV2F)0;
    Input d = (Input)0;
    %(vert)s
    %(fill)s
    o.pos = UnityObjectToClipPos(v.vertex);
    o.rp_wp = mul(unity_ObjectToWorld, v.vertex).xyz;
    o.rp_n = UnityObjectToWorldNormal(v.normal);
    %(copy)s
    return o;
}
struct RpOut { float4 c : SV_Target0; float4 n : SV_Target1; };
RpOut rp_frag(RpV2F i)
{
    Input IN = (Input)0;
    %(back)s
    SurfaceOutputStandard s = (SurfaceOutputStandard)0;
    s.Normal = float3(0.0, 0.0, 1.0); s.Occlusion = 1.0; s.Alpha = 1.0;
    surf(IN, s);
    float3 N = normalize(i.rp_n);
    RpOut o;
    o.c = float4(RpLight(s, N, i.rp_wp), s.Alpha);
    o.n = RpEncodeNormal(N);
    return o;
}
"""


def srgb(c):
    c = np.asarray(c, dtype=np.float64)
    r = np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0) + 0.055) / 1.055) ** 2.4)
    return r


def col(c):
    """Farbwert wie Unity im linearen Farbraum an den Shader geben (Alpha bleibt)."""
    c = list(c) + [1.0] * (4 - len(c))
    return [float(x) for x in srgb(c[:3])] + [float(c[3])]


def tool(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit("Shader-Übersetzung fehlgeschlagen:\n" + r.stdout[-3000:] + r.stderr[-3000:])
    return r.stdout


class Prog:
    """Vertex-/Fragment-Paar mit Uniform-Blöcken (Lage der Werte aus der SPIR-V-Reflexion)."""

    def __init__(self, ctx, hlsl, vs, fs, label):
        self.ctx, self.blocks, self.label = ctx, [], label
        glsl = []
        hlsl = re.sub(r"\bsampler2D(?:_float)?\s+(\w+)\s*;", r"Texture2D \1; SamplerState sampler_\1;", hlsl)
        for bi, (stage, entry) in enumerate((("vert", vs), ("frag", fs))):
            incs = "".join(open(os.path.join(HERE, "inc", f), encoding="utf-8").read() for f in sorted(os.listdir(os.path.join(HERE, "inc"))))
            final = os.path.join(CACHE, hashlib.sha1((hlsl + incs + stage + entry).encode()).hexdigest())
            key = final
            if not os.path.exists(final + ".json"):
                key = final + "." + str(os.getpid())   # mehrere Läufe gleichzeitig: erst fertig, dann umbenennen
                open(key + ".hlsl", "w", encoding="utf-8").write(hlsl)
                tool(["glslangValidator", "-D", "-V", "-S", stage, "-e", entry, "--hlsl-iomap", "--auto-map-bindings", "--auto-map-locations",
                      "-I" + os.path.join(HERE, "inc"), "-o", key + ".spv", key + ".hlsl"])
                g = tool(["spirv-cross", key + ".spv", "--version", "430", "--no-es"])
                open(key + ".glsl", "w").write(g)
                j = tool(["spirv-cross", key + ".spv", "--reflect"])
                open(key + ".json", "w").write(j)
                for e in (".hlsl", ".spv", ".glsl", ".json"): os.replace(key + e, final + e)
                key = final
            g = open(key + ".glsl").read()
            refl = json.load(open(key + ".json"))
            g = re.sub(r"layout\(binding = \d+\) uniform sampler", "uniform sampler", g)
            for u in refl.get("ubos", []):
                g = re.sub(r"layout\(binding = \d+, std140\) uniform (\w+)", r"layout(binding = %d, std140) uniform \1_%s" % (bi, stage), g)
                mem = {m["name"]: m for m in refl["types"][u["type"]]["members"]}
                self.blocks.append((bi, ctx.buffer(reserve=max(16, u["block_size"])), mem, bytearray(max(16, u["block_size"]))))
            glsl.append(g)
        try:
            self.p = ctx.program(vertex_shader=glsl[0], fragment_shader=glsl[1])
        except Exception as e:
            sys.exit("GLSL " + label + ": " + str(e)[:3000])
        self.samplers = [n for n in self.p if isinstance(self.p[n], moderngl.Uniform)]
        self.attrs = [n for n in self.p if isinstance(self.p[n], moderngl.Attribute)]

    def set(self, vals):
        for bi, buf, mem, data in self.blocks:
            for n, m in mem.items():
                if n not in vals:
                    continue
                v = np.asarray(vals[n], dtype=np.float32)
                o = m["offset"]
                if m["type"] == "mat4":
                    # HLSL-Matrizen liegen spaltenweise im Speicher
                    b = v.T.astype(np.float32).tobytes()
                elif "array" in m:
                    st = m.get("array_stride", 16)
                    b = bytearray(st * m["array"][0])
                    for i in range(min(len(v), m["array"][0])):
                        e = np.atleast_1d(v[i]).astype(np.float32).tobytes()
                        b[i * st:i * st + len(e)] = e
                else:
                    cnt = {"float": 1, "vec2": 2, "vec3": 3, "vec4": 4, "int": 1}.get(m["type"], 4)
                    b = np.resize(np.atleast_1d(v).flatten(), cnt).astype(np.float32).tobytes()
                data[o:o + len(b)] = b
            buf.write(bytes(data))

    def bind(self, texs, default):
        for bi, buf, mem, data in self.blocks:
            buf.bind_to_uniform_block(bi)
        for i, n in enumerate(self.samplers):
            k = n
            m = re.match(r"SPIRV_Cross_Combined(\w+?)sampler_?\1$", n)
            if m:
                k = m.group(1)
            t = texs.get(k)
            if t is None:
                t = default.get(k, default["*"])
            t.use(i)
            self.p[n].value = i


def shader_source(name, block=0):
    s = open(os.path.join(RES, name), encoding="utf-8").read()
    inc = "\n".join(re.findall(r"CGINCLUDE(.*?)ENDCG", s, re.S))
    b = re.findall(r"CGPROGRAM(.*?)ENDCG", s, re.S)[block]
    full = inc + "\n" + b
    return re.sub(r"#pragma[^\n]*", "", full), full, s


def defaults(src):
    """Vorgabewerte aus dem Properties-Block."""
    d = {}
    for m in re.finditer(r"(\w+)\s*\(\"[^\"]*\",\s*(Color|Vector|Float|Range\([^)]*\)|Int)\)\s*=\s*(\([^)]*\)|[-\d.eE]+)", src):
        n, t, v = m.groups()
        if v[0] == "(":
            x = [float(a) for a in v[1:-1].split(",")]
            d[n] = col(x) if t == "Color" else x
        else:
            d[n] = [float(v)]
    return d


def surface_prog(ctx, body, label, vertexfn):
    fields = re.search(r"struct\s+Input\s*\{(.*?)\};", body, re.S).group(1)
    f = re.findall(r"(float[234]?|half[234]?|fixed[234]?)\s+(\w+)\s*;", fields)
    decl = " ".join("%s d_%s : TEXCOORD%d;" % (t, n, i + 2) for i, (t, n) in enumerate(f))
    fill = " ".join({"uv_MainTex": "d.uv_MainTex = v.texcoord.xy * _MainTex_ST.xy + _MainTex_ST.zw;", "worldPos": "d.worldPos = mul(unity_ObjectToWorld, v.vertex).xyz;"}.get(n, "") for t, n in f)
    vert = ("%s(v, d);" % vertexfn) if vertexfn else ""
    h = '#define RP_SURFACE 1\n#include "Lighting.cginc"\n' + body + SURF % {
        "decl": decl, "vert": vert, "fill": fill, "copy": " ".join("o.d_%s = d.%s;" % (n, n) for t, n in f), "back": " ".join("IN.%s = i.d_%s;" % (n, n) for t, n in f)}
    return Prog(ctx, h, "rp_vert", "rp_frag", label)


def look_at(eye, tgt):
    f = np.array(tgt, float) - eye; f /= np.linalg.norm(f)
    r = np.cross([0, 1, 0], f); r /= np.linalg.norm(r)
    u = np.cross(f, r)
    v = np.eye(4)
    v[0, :3], v[1, :3], v[2, :3] = r, u, -f     # Unity: linkshändige Welt, Sichtraum blickt nach −z
    v[:3, 3] = -v[:3, :3] @ np.array(eye, float)
    return v, r, u, f


def persp(fovy, asp, n, f):
    t = math.tan(math.radians(fovy) / 2)
    p = np.zeros((4, 4)); p[0, 0] = 1 / (t * asp); p[1, 1] = 1 / t; p[2, 2] = -(f + n) / (f - n); p[2, 3] = -2 * f * n / (f - n); p[3, 2] = -1
    return p


class Renderer:
    def __init__(self, path, W, H, msaa=4):
        self.W, self.H = W, H
        self.ctx = ctx = moderngl.create_standalone_context(backend="egl", require=430)
        self.sc = json.load(open(path + ".json", encoding="utf-8"))
        self.bin = open(path + ".bin", "rb").read()
        self.texs = {}
        w = ctx.texture((1, 1), 4, b"\xff\xff\xff\xff"); b = ctx.texture((1, 1), 4, b"\0\0\0\xff"); g = ctx.texture((1, 1), 4, b"\x80\x80\x80\x80")
        self.white, self.black, self.gray = w, b, g
        self.def_tex = {"*": w, "_GlowTex": b, "_BloomTex": b, "_ShaftTex": b, "_DetailTex": g, "_NoiseTex": g, "_RP_CloudShadowTex": b}
        self.msaa = msaa

    def tex(self, i):
        if i in self.texs:
            return self.texs[i]
        t = self.sc["texs"][i]
        data = np.frombuffer(self.bin, np.uint8, t["w"] * t["h"] * 4, t["off"]).tobytes()
        x = self.ctx.texture((t["w"], t["h"]), 4, data, **({} if t["linear"] else {"internal_format": 0x8C43}))
        if t["point"]:
            x.filter = (moderngl.NEAREST, moderngl.NEAREST)
        else:
            x.build_mipmaps(); x.filter = (moderngl.LINEAR_MIPMAP_LINEAR, moderngl.LINEAR); x.anisotropy = 8.0
        x.repeat_x = x.repeat_y = not t["clamp"]
        self.texs[i] = x
        return x

    # ------------------------------------------------------------ Szene
    def build(self):
        ctx, sc = self.ctx, self.sc
        self.progs = {}
        self.vbos, self.ibos = {}, {}
        self.draws = []
        for (me, sub, ma, off, cnt) in sc["draws"]:
            m, mat = sc["meshes"][me], sc["mats"][ma]
            kind = self.kind(mat)
            if kind is None:
                continue
            if me not in self.vbos:
                self.vbos[me] = ctx.buffer(np.frombuffer(self.bin, np.float32, m["n"] * 14, m["off"]).tobytes())
            if (me, sub) not in self.ibos:
                o, n = m["subs"][sub]
                self.ibos[(me, sub)] = ctx.buffer(np.frombuffer(self.bin, np.int32, n, o).tobytes())
            inst = ctx.buffer(np.frombuffer(self.bin, np.float32, cnt * 12, off).tobytes())
            self.draws.append((me, sub, ma, kind, inst, cnt, {}))

    def kind(self, mat):
        s, root = mat["shader"], mat["root"] or mat["name"]
        for k, f in (("RePlanet/Terrain", "terrain"), ("RePlanet/Surface", "surface"), ("RePlanet/Window", "window"), ("RePlanet/Water", "water"), ("RePlanet/Grass", "grass"), ("RePlanet/Planet", "planet"), ("RePlanet/PlanetAtmosphere", "patm")):
            if s == k:
                return f
        if root.startswith("RP_ParticleAdd"): return "add"
        if root.startswith("RP_Particle") or root.startswith("RP_Line"): return "unlit_t"
        if root.startswith("RP_UnlitTransparent"): return "unlit_t"
        if root.startswith("RP_Unlit"): return "unlit"
        if root.startswith("RP_Fade") or root.startswith("RP_Water"): return "fade"
        if root.startswith("RP_"): return "std"
        return "std" if s in ("", "Standard") else None

    def program(self, kind):
        if kind in self.progs:
            return self.progs[kind]
        files = {"terrain": "RePlanetTerrain.shader", "surface": "RePlanetSurface.shader", "window": "RePlanetWindow.shader", "grass": "RePlanetGrass.shader"}
        if kind in files:
            body, full, src = shader_source(files[kind])
            m = re.search(r"vertex:(\w+)", full)
            p = surface_prog(self.ctx, body, kind, m.group(1) if m else None); p.defs = defaults(src)
        elif kind in ("std", "fade"):
            p = surface_prog(self.ctx, open(os.path.join(HERE, "standard.hlsl"), encoding="utf-8").read(), kind, None); p.defs = {}
        elif kind in ("unlit", "unlit_t", "add"):
            h = SURF_UNLIT
            p = Prog(self.ctx, h, "rp_vert", "rp_frag", kind); p.defs = {}
        elif kind == "shadow":
            p = Prog(self.ctx, SHADOW, "rp_vert", "rp_frag", kind); p.defs = {}
        elif kind == "water":
            body, full, src = shader_source("RePlanetWater.shader")
            p = Prog(self.ctx, body, "vert", "frag", kind); p.defs = defaults(src)
        elif kind in ("planet", "patm"):
            body, full, src = shader_source("RePlanetPlanet.shader" if kind == "planet" else "RePlanetPlanetAtmosphere.shader")
            p = Prog(self.ctx, body, "vert", "frag", kind); p.defs = defaults(src)
        elif kind == "sky":
            body, full, src = shader_source("RePlanetSky.shader")
            p = Prog(self.ctx, body, "vert", "frag", kind); p.defs = defaults(src)
        self.progs[kind] = p
        return p

    def matvals(self, p, mat, kind):
        v = dict(p.defs)
        v["_MainTex_ST"] = mat.get("st", [1, 1, 0, 0])
        if kind in ("std", "fade"):
            root = mat["root"]
            v["_Glossiness"] = [0.55 if root.startswith("RP_Metal") else 0.2 if root.startswith("RP_Opaque") else 0.4]
            v["_Metallic"] = [0.6 if root.startswith("RP_Metal") else 0.0]
        for n, x in mat["floats"].items(): v[n] = [x]
        for n, x in mat["vecs"].items(): v[n] = x
        for n, x in mat["cols"].items(): v[n] = col(x)
        for n, x in mat["arrs"].items(): v[n] = x
        v["_Color"] = col(mat["color"])
        v["_EmissionColor"] = col(mat["emission"])
        return v

    def vao(self, d, p, kind):
        me, sub, ma, k, inst, cnt, cache = d
        if kind in cache: return cache[kind]
        want = {"vertex": ("3f", 0), "normal": ("3f", 12), "uv": ("2f", 24), "uv1": ("2f", 32), "color": ("4f", 40)}
        content = []
        # Attributnamen: glslang benennt sie nach dem Eingabestruct (z. B. i_vertex)
        for a in p.attrs:
            base = a.split("_")[-1]
            if base in want:
                f, o = want[base]
                size = {"3f": 12, "2f": 8, "4f": 16}[f]
                content.append((self.vbos[me], (("%dx " % o) if o else "") + f + ((" %dx" % (56 - o - size)) if o + size < 56 else ""), a))
            elif base in ("m0", "m1", "m2"):
                o = int(base[1]) * 16
                content.append((inst, ("%dx " % o if o else "") + "4f" + (" %dx" % (32 - o) if o < 32 else "") + "/i", a))
        cache[kind] = self.ctx.vertex_array(p.p, content, index_buffer=self.ibos[(me, sub)], index_element_size=4)
        return cache[kind]

    def render(self, args):
        ctx, sc, W, H = self.ctx, self.sc, self.W, self.H
        self.build()
        cam = np.array(sc["cam"], float)
        near, far = 0.3, max(200.0, float(sc.get("far", 800.0)))
        V, r, u, f = look_at(cam, sc["target"])
        P = persp(sc["fov"], W / H, near, far)
        self.V, self.P, self.cam, self.axes, self.near, self.far = V, P, cam, (r, u, f), near, far
        sun = sc["sun"]
        L = np.array(sun["dir"], float); L /= np.linalg.norm(L)
        t = sc["time"]
        self.lightcol = [float(x) for x in srgb(np.array(sun["color"][:3]) * sun["intensity"])] + [1.0]   # Unity: Farbe·Stärke, dann linear
        amb = [col(c) for c in sc["ambient"]]
        base = {"_Time": [t / 20, t, t * 2, t * 3], "_WorldSpaceCameraPos": cam, "_WorldSpaceLightPos0": list(L) + [0.0], "_LightColor0": self.lightcol,
                "unity_AmbientSky": amb[0], "unity_AmbientEquator": amb[1], "unity_AmbientGround": amb[2], "unity_MatrixVP": P @ V, "unity_MatrixV": V,
                "_ScreenParams": [W, H, 1 + 1 / W, 1 + 1 / H], "_ProjectionParams": [1, near, far, 1 / far], "_ZBufferParams": [1 - far / near, far / near, 1 / far - 1 / near, 1 / near],
                "unity_SpecCube0_HDR": [1, 1, 0, 0], "_RP_DepthOn": [1.0], "unity_ObjectToWorld": np.eye(4)}
        for n, x in sc["globals"].items(): base[n] = x
        # Lampen
        ls = sorted(sc["lights"], key=lambda l: np.linalg.norm(np.array(l["pos"]) - cam))[:16]
        base["rp_LightCount"] = [float(len(ls))]
        base["rp_LightPos"] = [l["pos"] + [1 / l["range"] ** 2] for l in ls] or [[0] * 4]
        base["rp_LightDir"] = [l["dir"] + [math.cos(math.radians(l["angle"] / 2)) if l["spot"] else -2.0] for l in ls] or [[0] * 4]
        base["rp_LightCol"] = [[float(x) for x in srgb(np.array(l["color"][:3]) * l["intensity"])] + [1] for l in ls] or [[0] * 4]
        self.base = base
        # ---------------- Himmelswürfel
        skymat = sc["mats"][sc["sky"]]
        sky = self.program("sky")
        sv = dict(base); sv.update(self.matvals(sky, skymat, "sky"))
        n = 64
        cube = ctx.texture_cube((n, n), 4, dtype="f2")
        faces = [((1, 0, 0), (0, 0, -1), (0, -1, 0)), ((-1, 0, 0), (0, 0, 1), (0, -1, 0)), ((0, 1, 0), (1, 0, 0), (0, 0, 1)),
                 ((0, -1, 0), (1, 0, 0), (0, 0, -1)), ((0, 0, 1), (1, 0, 0), (0, -1, 0)), ((0, 0, -1), (-1, 0, 0), (0, -1, 0))]
        ctx.disable(moderngl.DEPTH_TEST | moderngl.CULL_FACE | moderngl.BLEND)
        ftex = ctx.texture((n, n), 4, dtype="f2"); ffb = ctx.framebuffer([ftex])
        for i, (ma, a, b) in enumerate(faces):
            ma, a, b = (np.array(x, float) for x in (ma, a, b))
            M = np.zeros((4, 4)); M[0, :3], M[1, :3], M[3, :3] = a, b, ma
            quad = np.array([ma + sx * a + sy * b for sx, sy in ((-1, -1), (1, -1), (-1, 1), (1, 1))], np.float32)
            sv["unity_MatrixVP"] = M
            sky.set(sv); sky.bind({}, self.def_tex); ffb.use()
            ctx.vertex_array(sky.p, [(ctx.buffer(quad.tobytes()), "3f 4x" if False else "3f", sky.attrs[0])]).render(moderngl.TRIANGLE_STRIP)
            cube.write(i, ftex.read())
        GL.glBindTexture(GL.GL_TEXTURE_CUBE_MAP, cube.glo); GL.glGenerateMipmap(GL.GL_TEXTURE_CUBE_MAP)
        cube.filter = (moderngl.LINEAR_MIPMAP_LINEAR, moderngl.LINEAR)
        ctx.enable_direct(0x884F)  # nahtlose Würfelkanten
        self.def_tex["unity_SpecCube0"] = cube; self.def_tex["_SkyCube"] = cube
        # ---------------- Schatten (eine Karte um den Sichtbereich; Unity: zwei Kaskaden)
        SN = args.shadowres
        dist = sc["shadowDistance"]
        zl = -L; xl = np.cross([0, 1, 0], zl); xl /= np.linalg.norm(xl); yl = np.cross(zl, xl)
        th = math.tan(math.radians(sc["fov"]) / 2)
        pts = [cam + d * (f + sx * th * W / H * r + sy * th * u) for d in (near, dist) for sx in (-1, 1) for sy in (-1, 1)]
        q = np.array([[p @ xl, p @ yl, p @ zl] for p in pts]); lo, hi = q.min(0), q.max(0)
        S = np.eye(4)
        for i, ax in enumerate((xl, yl, zl)):
            a0, a1 = lo[i], hi[i]
            if i == 2: a0 -= 150; a1 += 20
            S[i, :3] = ax * 2 / (a1 - a0); S[i, 3] = -(a1 + a0) / (a1 - a0)
        sdep = ctx.depth_texture((SN, SN)); sdep.compare_func = ""; sdep.filter = (moderngl.LINEAR, moderngl.LINEAR); sdep.repeat_x = sdep.repeat_y = False
        sfb = ctx.framebuffer(depth_attachment=sdep); sfb.clear(depth=1.0); sfb.use()
        ctx.enable(moderngl.DEPTH_TEST)
        sh = self.program("shadow"); shv = dict(base); shv["unity_MatrixVP"] = S; sh.set(shv); sh.bind({}, self.def_tex)
        if sun["intensity"] > 0:
            for d in self.draws:
                if d[3] in ("std", "surface", "window", "terrain"): self.vao(d, sh, "shadow").render(instances=d[5])
        base.update(rp_ShadowVP=S, rp_ShadowParams=[sun["strength"], 1 / SN, dist, (hi[0] - lo[0]) / SN])
        self.def_tex["rp_ShadowTex"] = sdep
        # ---------------- Hauptbild
        cms = ctx.texture((W, H), 4, dtype="f2", samples=self.msaa); nms = ctx.texture((W, H), 4, dtype="f2", samples=self.msaa); dms = ctx.depth_texture((W, H), samples=self.msaa)
        fb = ctx.framebuffer([cms, nms], dms)
        colr = ctx.texture((W, H), 4, dtype="f2"); norm = ctx.texture((W, H), 4, dtype="f2"); dep = ctx.depth_texture((W, H))
        for x in (colr, norm): x.repeat_x = x.repeat_y = False
        dep.compare_func = ""; dep.filter = (moderngl.NEAREST, moderngl.NEAREST)
        rfb = ctx.framebuffer([colr, norm], dep)
        bgc = col(sc["clear"]) if "clear" in sc else [0, 0, 0, 1]
        fb.use(); fb.clear(*bgc, depth=1.0)
        ctx.enable(moderngl.CULL_FACE); ctx.front_face = "ccw" if args.flip else "cw"
        self.pass_draws(("terrain", "std", "surface", "window", "unlit"))
        # Gras: nicht in Tiefen-/Normalentextur (eigener RenderType, kein Schatten-Pass) → vorher auflösen
        self.resolve_depth(cms, nms, dms, colr, norm, dep)
        fb.use(); ctx.disable(moderngl.CULL_FACE); self.pass_draws(("grass",))
        fbo = ctx.framebuffer([cms], dms); fbo.use(); ctx.enable(moderngl.CULL_FACE); self.pass_draws(("planet",)); fb.use()
        # Himmel
        ctx.disable(moderngl.CULL_FACE); ctx.depth_func = "<="
        M = P @ V; c4 = np.eye(4); c4[:3, 3] = cam
        MS = M @ c4; MS = MS.copy(); MS[2] = MS[3] * 0.999999
        sv["unity_MatrixVP"] = MS
        sky.set(sv); sky.bind({}, self.def_tex); sky_on = "clear" not in sc
        fbs = ctx.framebuffer([cms], dms); fbs.use()

        cb = []
        for ax in range(3):
            for sg in (-1, 1):
                a = np.zeros(3); a[ax] = sg; b1 = np.roll(np.abs(a), 1); b2 = np.roll(np.abs(a), 2)
                qd = [a + sx * b1 + sy * b2 for sx, sy in ((-1, -1), (1, -1), (-1, 1), (-1, 1), (1, -1), (1, 1))]
                cb += qd
        if sky_on: ctx.vertex_array(sky.p, [(ctx.buffer((np.array(cb, np.float32) * 50).tobytes()), "3f", sky.attrs[0])]).render(moderngl.TRIANGLES)
        def resolve(att=(0, 1)):
            for i in att:
                a = ctx.framebuffer([(cms, nms)[i]], dms) if i == 0 else ctx.framebuffer([nms])
                b = ctx.framebuffer([(colr, norm)[i]])
                GL.glBindFramebuffer(GL.GL_READ_FRAMEBUFFER, a.glo); GL.glBindFramebuffer(GL.GL_DRAW_FRAMEBUFFER, b.glo)
                GL.glBlitFramebuffer(0, 0, W, H, 0, 0, W, H, GL.GL_COLOR_BUFFER_BIT, GL.GL_NEAREST)
        self.def_tex["_CameraDepthTexture"] = dep; self.def_tex["_CameraDepthNormalsTexture"] = norm
        # Durchsichtiges
        fbs.use(); ctx.enable(moderngl.BLEND | moderngl.CULL_FACE); ctx.blend_func = moderngl.SRC_ALPHA, moderngl.ONE_MINUS_SRC_ALPHA; fbs.depth_mask = False
        self.pass_draws(("water",)); ctx.disable(moderngl.CULL_FACE); self.pass_draws(("fade", "unlit_t"))
        ctx.blend_func = moderngl.SRC_ALPHA, moderngl.ONE; self.pass_draws(("add",))
        ctx.blend_func = moderngl.ONE, moderngl.ONE; ctx.enable(moderngl.CULL_FACE); ctx.cull_face = "front"; self.pass_draws(("patm",)); ctx.cull_face = "back"
        ctx.disable(moderngl.BLEND | moderngl.DEPTH_TEST)
        resolve((0,))
        self.colr = colr
        return colr

    def resolve_depth(self, cms, nms, dms, colr, norm, dep):
        ctx = self.ctx
        for src, dst, bits in ((ctx.framebuffer([cms], dms), ctx.framebuffer([colr], dep), GL.GL_COLOR_BUFFER_BIT | GL.GL_DEPTH_BUFFER_BIT), (ctx.framebuffer([nms]), ctx.framebuffer([norm]), GL.GL_COLOR_BUFFER_BIT)):
            GL.glBindFramebuffer(GL.GL_READ_FRAMEBUFFER, src.glo); GL.glBindFramebuffer(GL.GL_DRAW_FRAMEBUFFER, dst.glo)
            GL.glBlitFramebuffer(0, 0, self.W, self.H, 0, 0, self.W, self.H, bits, GL.GL_NEAREST)

    def pass_draws(self, kinds):
        for d in self.draws:
            if d[3] not in kinds: continue
            mat = self.sc["mats"][d[2]]; p = self.program(d[3])
            v = dict(self.base); v.update(self.matvals(p, mat, d[3]))
            if d[3] in ("water", "planet", "patm"):
                m = np.eye(4); m[:3] = np.frombuffer(d[4].read(48), np.float32).reshape(3, 4); v["unity_ObjectToWorld"] = m
            p.set(v)
            tx = {n: self.tex(i) for n, i in mat["texs"].items()}
            p.bind(tx, self.def_tex)
            self.vao(d, p, d[3]).render(instances=d[5])


COMMON = """
struct RpVIn { float3 vertex : POSITION; float2 uv : TEXCOORD0; float4 color : COLOR; float4 m0 : TEXCOORD2; float4 m1 : TEXCOORD3; float4 m2 : TEXCOORD4; };
"""
SHADOW = '#define RP_SURFACE 1\n#include "UnityCG.cginc"\n' + """
struct RpVIn { float3 vertex : POSITION; float4 m0 : TEXCOORD2; float4 m1 : TEXCOORD3; float4 m2 : TEXCOORD4; };
float4 rp_vert(RpVIn i) : SV_POSITION { unity_ObjectToWorld = float4x4(i.m0, i.m1, i.m2, float4(0.0, 0.0, 0.0, 1.0)); return UnityObjectToClipPos(i.vertex); }
float4 rp_frag() : SV_Target { return 1.0; }
"""
SURF_UNLIT = '#define RP_SURFACE 1\n#include "UnityCG.cginc"\n' + COMMON + """
sampler2D _MainTex; float4 _Color;
struct RpV2F { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; float4 c : TEXCOORD1; };
RpV2F rp_vert(RpVIn i) { unity_ObjectToWorld = float4x4(i.m0, i.m1, i.m2, float4(0.0, 0.0, 0.0, 1.0)); RpV2F o; o.pos = UnityObjectToClipPos(i.vertex); o.uv = i.uv; o.c = i.color; return o; }
struct RpOut { float4 c : SV_Target0; float4 n : SV_Target1; };
RpOut rp_frag(RpV2F i) { RpOut o; o.c = tex2D(_MainTex, i.uv) * _Color * i.c; o.n = float4(0.5, 0.5, 0.0, 1.0); return o; }
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scene"); ap.add_argument("out")
    ap.add_argument("--size", default="1600x900"); ap.add_argument("--quality", type=int, default=2)
    ap.add_argument("--set", action="append", default=[]); ap.add_argument("--raw", action="store_true")
    ap.add_argument("--flip", action="store_true"); ap.add_argument("--shadowres", type=int, default=2048)
    ap.add_argument("--fxshader", default=os.path.join(RES, "RePlanetPostFX.shader")); ap.add_argument("--debug", default="")
    a = ap.parse_args()
    W, H = (int(x) for x in a.size.split("x"))
    R = Renderer(a.scene, W, H)
    c = R.render(a)
    if a.raw:
        img = np.frombuffer(c.read(), np.float16).reshape(H, W, 4)[..., :3].astype(np.float32) * R.sc["exposure"]
        img = img / (1 + img) if False else np.clip(img, 0, 1)
    else:
        import postfx
        img = postfx.run(R, a)
    img = np.nan_to_num(img)
    enc = np.where(img <= 0.0031308, img * 12.92, 1.055 * np.maximum(img, 1e-9) ** (1 / 2.4) - 0.055)
    Image.fromarray((np.clip(enc, 0, 1) * 255 + 0.5).astype(np.uint8)[::-1]).save(a.out)
    print("%s  Mittel %.3f  heller als 0,98: %.1f %%  dunkler als 0,02: %.1f %%" % (os.path.basename(a.out), enc.mean(), (enc.min(-1) > 0.98).mean() * 100, (enc.max(-1) < 0.02).mean() * 100))


if __name__ == "__main__":
    sys.path.insert(0, HERE)
    main()
