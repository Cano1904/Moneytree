using System;
using UnityEngine;

namespace RePlanet
{
    /// <summary>
    /// Selbsttest für eigene Shader: zeichnet beim ersten Gebrauch eine kleine, dunkel gefärbte Probefläche unsichtbar in
    /// eine Mini-Textur und liest das Ergebnis zurück. Kommt etwas Unplausibles heraus (reinweiß, NaN, nichts), nimmt der
    /// Aufrufer sein Standard-Material. Hintergrund: Ein Shader kann fehlerfrei übersetzen und auf einer bestimmten
    /// Grafikkarte/Unity-Version trotzdem falsch zeichnen – so geschehen mit weißen Gebäuden in einer früheren Fassung.
    /// </summary>
    public static class ShaderProbe
    {
        const int Layer = 31, Size = 16;

        /// <summary>
        /// true, wenn das Material plausibel zeichnet: Helligkeit einer dunklen Fläche (Albedo ≈ 0,05–0,1) bei Licht der
        /// Stärke 1 zwischen <paramref name="min"/> und <paramref name="max"/> (linear). Schlägt der Test selbst fehl: false.
        /// </summary>
        public static bool Plausible(string what, Material mat, float min = 0.004f, float max = 0.45f)
        {
            GameObject root = null; RenderTexture rt = null; Texture2D read = null; Mesh mesh = null;
            var oldActive = RenderTexture.active;
            bool fog = RenderSettings.fog;
            try
            {
                var at = new Vector3(0f, -4000f, 0f); // weit unter der Welt, eigene Ebene
                root = new GameObject("ShaderProbe") { hideFlags = HideFlags.HideAndDontSave };
                root.transform.position = at;

                mesh = new Mesh { name = "probe" };
                mesh.vertices = new[] { new Vector3(-2, -2, 0), new Vector3(-2, 2, 0), new Vector3(2, 2, 0), new Vector3(2, -2, 0) };
                var n = Vector3.back;
                mesh.normals = new[] { n, n, n, n };
                mesh.uv = new[] { new Vector2(0.5f, 0.2f), new Vector2(0.5f, 0.8f), new Vector2(0.5f, 0.8f), new Vector2(0.5f, 0.2f) };
                mesh.uv2 = new[] { new Vector2(0.4f, 0.1f), new Vector2(0.4f, 0f), new Vector2(0.4f, 0f), new Vector2(0.4f, 0.1f) };
                mesh.triangles = new[] { 0, 1, 2, 0, 2, 3 };
                mesh.RecalculateBounds();
                var quad = new GameObject("flaeche") { layer = Layer };
                quad.transform.SetParent(root.transform, false);
                quad.AddComponent<MeshFilter>().sharedMesh = mesh;
                quad.AddComponent<MeshRenderer>().sharedMaterial = mat;

                var lg = new GameObject("licht");
                lg.transform.SetParent(root.transform, false);
                lg.transform.rotation = Quaternion.LookRotation(new Vector3(0.2f, -0.5f, 1f));
                var l = lg.AddComponent<Light>();
                l.type = LightType.Directional; l.intensity = 1f; l.color = Color.white; l.shadows = LightShadows.None; l.cullingMask = 1 << Layer;

                var cg = new GameObject("kamera");
                cg.transform.SetParent(root.transform, false);
                cg.transform.localPosition = new Vector3(0f, 0f, -3f);
                var cam = cg.AddComponent<Camera>();
                cam.enabled = false;
                cam.orthographic = true; cam.orthographicSize = 1f; cam.nearClipPlane = 0.1f; cam.farClipPlane = 10f;
                cam.cullingMask = 1 << Layer; cam.clearFlags = CameraClearFlags.SolidColor; cam.backgroundColor = Color.black;
                cam.allowHDR = true; cam.allowMSAA = false; cam.renderingPath = RenderingPath.Forward;
                rt = RenderTexture.GetTemporary(Size, Size, 16, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear);
                cam.targetTexture = rt;
                RenderSettings.fog = false;
                cam.Render();
                cam.targetTexture = null;

                RenderTexture.active = rt;
                read = new Texture2D(Size, Size, TextureFormat.RGBAHalf, false, true);
                read.ReadPixels(new Rect(0, 0, Size, Size), 0, 0);
                read.Apply();
                float worst = 0f, sum = 0f; bool bad = false;
                foreach (var c in read.GetPixels())
                {
                    float v = Mathf.Max(c.r, Mathf.Max(c.g, c.b));
                    if (float.IsNaN(v) || float.IsInfinity(v)) { bad = true; break; }
                    worst = Mathf.Max(worst, v); sum += v;
                }
                float mean = sum / (Size * Size);
                bool ok = !bad && mean >= min && worst <= max;
                if (!ok) Debug.LogWarning("[RE:PLANET] Shader-Selbsttest „" + what + "“ nicht bestanden (Mittel " + mean.ToString("0.000") + ", Spitze " + worst.ToString("0.000") + (bad ? ", ungültige Werte" : "") + ") – sicheres Standard-Material wird benutzt.");
                else Debug.Log("[RE:PLANET] Shader-Selbsttest „" + what + "“ bestanden (Mittel " + mean.ToString("0.000") + ").");
                return ok;
            }
            catch (Exception e)
            {
                Debug.LogWarning("[RE:PLANET] Shader-Selbsttest „" + what + "“: " + e.Message + " – sicheres Standard-Material wird benutzt.");
                return false;
            }
            finally
            {
                RenderSettings.fog = fog;
                RenderTexture.active = oldActive;
                if (rt != null) RenderTexture.ReleaseTemporary(rt);
                if (root != null) UnityEngine.Object.DestroyImmediate(root);
                if (mesh != null) UnityEngine.Object.DestroyImmediate(mesh);
                if (read != null) UnityEngine.Object.DestroyImmediate(read);
            }
        }

        /// <summary>Dunkle, einfarbige 2×2-Grundfarbtextur für den Test (Alpha = Glätte 0,2).</summary>
        public static Texture2D DarkTexture()
        {
            var t = new Texture2D(2, 2, TextureFormat.RGBA32, false) { hideFlags = HideFlags.HideAndDontSave };
            var c = new Color(0.32f, 0.3f, 0.24f, 0.2f);
            t.SetPixels(new[] { c, c, c, c });
            t.Apply();
            return t;
        }
    }
}
