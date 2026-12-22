// Szenen-Export für die Shader-Vorschau (Tools/GpuPreview): schreibt alles, was ein Bild des laufenden Spiels ausmacht –
// Meshes, Lagen, Materialien mit allen gesetzten Werten, Texturen, Licht, Himmel, Bildlook – in eine JSON- und eine
// Binärdatei. Die Vorschau zeichnet daraus mit den echten Shadern des Spiels. Aufruf über „shots“ mit RP_EXPORT=1.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Text;
using RePlanet;
using UnityEngine;
using Object = UnityEngine.Object;

public static class SceneExport
{
    static readonly CultureInfo Inv = CultureInfo.InvariantCulture;
    static string F(float v) => v.ToString("R", Inv);
    static string V(Vector3 v) => "[" + F(v.x) + "," + F(v.y) + "," + F(v.z) + "]";
    static string V(Vector4 v) => "[" + F(v.x) + "," + F(v.y) + "," + F(v.z) + "," + F(v.w) + "]";
    static string C(Color c) => "[" + F(c.r) + "," + F(c.g) + "," + F(c.b) + "," + F(c.a) + "]";
    static string S(string s) => "\"" + (s ?? "").Replace("\\", "/").Replace("\"", "'") + "\"";

    public static void Write(string path, Vector3 cam, Vector3 target, float fov, List<(Mesh mesh, Matrix4x4 m, Material[] mats)> scene, List<(Mesh, Matrix4x4, Material[])> extra)
    {
        using (var bin = new BinaryWriter(File.Create(path + ".bin")))
        {
            var j = new StringBuilder("{");
            var meshIds = new Dictionary<Mesh, int>(); var meshJ = new List<string>();
            var matIds = new Dictionary<Material, int>(); var matJ = new List<string>();
            var texIds = new Dictionary<Texture2D, int>(); var texJ = new List<string>();
            int Tex(Texture2D t)
            {
                if (texIds.TryGetValue(t, out var id)) return id;
                id = texJ.Count; texIds[t] = id;
                texJ.Add($"{{\"w\":{t.W},\"h\":{t.H},\"linear\":{(t.Linear ? "true" : "false")},\"point\":{(t.filterMode == FilterMode.Point ? "true" : "false")},\"clamp\":{(t.wrapMode == TextureWrapMode.Clamp ? "true" : "false")},\"name\":{S(t.name)},\"off\":{bin.BaseStream.Position}}}");
                foreach (var p in t.Px) { bin.Write(B(p.r)); bin.Write(B(p.g)); bin.Write(B(p.b)); bin.Write(B(p.a)); }
                return id;
            }
            int Mat(Material m)
            {
                if (matIds.TryGetValue(m, out var id)) return id;
                id = matJ.Count; matIds[m] = id; matJ.Add(null);
                var b = new StringBuilder("{");
                b.Append("\"name\":" + S(m.name) + ",\"shader\":" + S(m.shader != null ? m.shader.name : "") + ",\"root\":" + S(m.root ?? m.tpl ?? m.name) + ",\"color\":" + C(m.color) + ",\"emission\":" + C(m.emission) + ",\"keys\":[" + string.Join(",", new List<string>(m.keys).ConvertAll(S)) + "]");
                b.Append(",\"st\":" + V(new Vector4(m.mainTextureScale.x, m.mainTextureScale.y, m.mainTextureOffset.x, m.mainTextureOffset.y)));
                b.Append(",\"floats\":{" + Join(m.floats, F) + "},\"vecs\":{" + Join(m.vecs, V) + "},\"cols\":{" + Join(m.cols, C) + "}");
                var texs = new Dictionary<string, int>();
                foreach (var kv in m.texs) texs[kv.Key] = Tex(kv.Value);
                if (m.mainTexture is Texture2D mt) texs["_MainTex"] = Tex(mt);
                b.Append(",\"texs\":{" + Join(texs, i => i.ToString()) + "}");
                b.Append(",\"arrs\":{" + Join(m.arrs, a => "[" + string.Join(",", Array.ConvertAll(a, x => V(x))) + "]") + "}}");
                matJ[id] = b.ToString();
                return id;
            }
            int MeshId(Mesh m)
            {
                if (meshIds.TryGetValue(m, out var id)) return id;
                id = meshJ.Count; meshIds[m] = id;
                long off = bin.BaseStream.Position; int n = m.V.Count;
                bool hasN = m.N.Count == n, hasU = m.UV.Count == n, hasU2 = m.UV2.Count == n, hasC = m.Col.Count == n;
                for (int i = 0; i < n; i++)
                {
                    var p = m.V[i]; var q = hasN ? m.N[i] : Vector3.up; var u = hasU ? m.UV[i] : Vector2.zero; var u2 = hasU2 ? m.UV2[i] : Vector2.zero; var c = hasC ? m.Col[i] : Color.white;
                    bin.Write(p.x); bin.Write(p.y); bin.Write(p.z); bin.Write(q.x); bin.Write(q.y); bin.Write(q.z); bin.Write(u.x); bin.Write(u.y); bin.Write(u2.x); bin.Write(u2.y); bin.Write(c.r); bin.Write(c.g); bin.Write(c.b); bin.Write(c.a);
                }
                var subs = new List<string>();
                for (int s = 0; s < m.subMeshCount; s++)
                {
                    subs.Add("[" + bin.BaseStream.Position + "," + m.T[s].Count + "]");
                    foreach (var t in m.T[s]) bin.Write(t);
                }
                meshJ.Add($"{{\"name\":{S(m.name)},\"n\":{n},\"off\":{off},\"subs\":[{string.Join(",", subs)}]}}");
                return id;
            }
            // Zeichenaufträge nach (Mesh, Untermesh, Material) zusammenfassen
            var groups = new Dictionary<(int, int, int), List<Matrix4x4>>();
            void Add(Mesh mesh, Matrix4x4 m, Material[] mats)
            {
                if (mesh == null || mesh.V.Count == 0) return;
                for (int s = 0; s < mesh.subMeshCount && s < mats.Length; s++)
                {
                    if (mats[s] == null || mesh.T[s].Count == 0) continue;
                    var k = (MeshId(mesh), s, Mat(mats[s]));
                    if (!groups.TryGetValue(k, out var l)) groups[k] = l = new List<Matrix4x4>();
                    l.Add(m);
                }
            }
            foreach (var (mesh, m, mats) in scene) Add(mesh, m, mats);
            foreach (var (mesh, m, mats) in extra) Add(mesh, m, mats);
            var drawJ = new List<string>();
            foreach (var kv in groups)
            {
                drawJ.Add($"[{kv.Key.Item1},{kv.Key.Item2},{kv.Key.Item3},{bin.BaseStream.Position},{kv.Value.Count}]");
                foreach (var m in kv.Value) for (int r = 0; r < 3; r++) for (int c = 0; c < 4; c++) bin.Write(m[r, c]);
            }
            var lights = new List<string>();
            foreach (var l in Object.FindObjectsOfType<Light>())
            {
                if (!l.isActiveAndEnabled || l.intensity <= 0.001f || l.type == LightType.Directional) continue;
                lights.Add($"{{\"spot\":{(l.type == LightType.Spot ? "true" : "false")},\"pos\":{V(l.transform.position)},\"dir\":{V(l.transform.forward)},\"color\":{C(l.color)},\"intensity\":{F(l.intensity)},\"range\":{F(l.range)},\"angle\":{F(l.spotAngle)}}}");
            }
            var sun = RenderSettings.sun;
            j.Append("\"cam\":" + V(cam) + ",\"target\":" + V(target) + ",\"fov\":" + F(fov) + ",\"far\":" + F(Camera.main != null ? Camera.main.farClipPlane : 800f) + ",\"time\":" + F(Time.time));
            if (Camera.main != null && Camera.main.clearFlags == CameraClearFlags.SolidColor) j.Append(",\"clear\":" + C(Camera.main.backgroundColor));
            j.Append(",\"fog\":" + (RenderSettings.fog ? "true" : "false"));
            j.Append(",\"sun\":{\"dir\":" + V(-sun.transform.forward) + ",\"color\":" + C(sun.color) + ",\"intensity\":" + F(sun.isActiveAndEnabled ? sun.intensity : 0f) + ",\"strength\":" + F(sun.shadowStrength) + "}");
            j.Append(",\"ambient\":[" + C(RenderSettings.ambientSkyColor) + "," + C(RenderSettings.ambientEquatorColor) + "," + C(RenderSettings.ambientGroundColor) + "]");
            j.Append(",\"fogColor\":" + C(RenderSettings.fogColor) + ",\"fogDensity\":" + F(RenderSettings.fogDensity) + ",\"shadowDistance\":" + F(QualitySettings.shadowDistance));
            j.Append(",\"exposure\":" + F(Atmosphere.AutoExposureFor(1f)));
            var look = new List<string>();
            foreach (var f in typeof(Atmosphere.LookInfo).GetFields(BindingFlags.Public | BindingFlags.Instance))
            {
                var v = f.GetValue(Atmosphere.I.Look);
                if (v is float fl) look.Add(S(f.Name) + ":" + F(fl));
                else if (v is Color co) look.Add(S(f.Name) + ":" + C(co));
                else if (v is Vector3 ve) look.Add(S(f.Name) + ":" + V(ve));
                else if (v is bool bo) look.Add(S(f.Name) + ":" + (bo ? "true" : "false"));
            }
            j.Append(",\"look\":{" + string.Join(",", look) + "}");
            j.Append(",\"sky\":" + Mat(RenderSettings.skybox));
            var gt = new Dictionary<string, int>();
            foreach (var kv in Shader.GlobalTexs) if (kv.Value is Texture2D t2) gt[kv.Key] = Tex(t2);
            j.Append(",\"globals\":{" + Join(Shader.GlobalVecs, V) + "},\"globalTexs\":{" + Join(gt, i => i.ToString()) + "}");
            j.Append(",\"lights\":[" + string.Join(",", lights) + "]");
            j.Append(",\"meshes\":[" + string.Join(",\n", meshJ) + "],\"mats\":[" + string.Join(",\n", matJ) + "],\"texs\":[" + string.Join(",\n", texJ) + "],\"draws\":[" + string.Join(",", drawJ) + "]}");
            File.WriteAllText(path + ".json", j.ToString());
        }
    }

    static byte B(float v) => (byte)Math.Max(0, Math.Min(255, (int)Math.Round(v * 255f)));

    static string Join<T>(Dictionary<string, T> d, Func<T, string> f)
    {
        var l = new List<string>();
        foreach (var kv in d) l.Add(S(kv.Key) + ":" + f(kv.Value));
        return string.Join(",", l);
    }
}
