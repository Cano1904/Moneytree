using System;
using System.Collections.Generic;
using RePlanet.Core;
using UnityEngine;
using UnityEngine.Rendering;
using Terrain = RePlanet.Core.Terrain;

namespace RePlanet
{
    /// <summary>
    /// Dichtes Gras rund um die Kamera auf Wiesenflächen (TERRA, PELAGIA): Raster aus Büscheln, das mit der Kamera wandert.
    /// Wo Gras wächst, bestimmt die gemalte Geländetextur (grün = Wiese) – mit der Begrünung breiten sich die Wiesen also aus.
    /// Farbe, Wind und das Ausweichen vor MIKO rechnet der Shader Resources/RePlanetGrass.shader; ohne ihn oder auf
    /// Qualität „Niedrig“ gibt es nur den bisherigen Bewuchs (<see cref="FloraRenderer"/>). Rein optisch, keine Spiellogik.
    /// Halme bleiben kurz, damit kleiner Müll sichtbar bleibt.
    /// </summary>
    public class GrassField : MonoBehaviour
    {
        public static GrassField I { get; private set; }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void RegisterComponent()
        {
            if (!GameApp.Components.Contains(typeof(GrassField))) GameApp.Components.Add(typeof(GrassField));
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void EnsureComponent()
        {
            if (GameApp.I != null && GameApp.I.GetComponent<GrassField>() == null) GameApp.I.gameObject.AddComponent<GrassField>();
        }

        const float Cell = 0.9f;            // Rastermaß (m) – die Büschel überlappen etwas
        const int Batch = 1000;             // höchstens 1023 Instanzen je Aufruf
        const int CellBudget = 220;         // neu geprüfte Rasterzellen je Bild (Höhe und Kollision kosten)
        const int ColorBudget = 700;        // Bodenfarben je Bild (Textur lesen); verteilt das Auffrischen auf mehrere Bilder

        struct Spot { public bool Probed, Free, Meadow; public int Epoch; public Matrix4x4 M; }

        Material mat;
        bool failed;
        string planet;
        readonly Dictionary<long, Spot> cells = new Dictionary<long, Spot>();
        readonly List<Matrix4x4[]> bufs = new List<Matrix4x4[]>();
        readonly List<Box> tmp = new List<Box>();
        int count, camX = int.MinValue, camZ = int.MinValue;
        float refresh;
        int epoch = 1;
        bool complete;

        /// <summary>Gezeichnete Büschel (Anzeige/Prüfumgebung).</summary>
        public int Count { get { return count; } }

        void Awake() { I = this; }
        void OnDestroy() { if (mat != null) Destroy(mat); if (I == this) I = null; }

        static float Radius()
        {
            switch (LifeCommon.Quality)
            {
                case 0: return 0f;
                case 1: return 16f;
                case 2: return 27f;
                default: return 38f;
            }
        }

        static Mesh clump;

        /// <summary>Büschel: 44 schmale, leicht gebogene Halme auf etwa 1,1 m² (je 3 Dreiecke, unten breit, oben spitz).</summary>
        static Mesh ClumpMesh()
        {
            if (clump != null) return clump;
            const int blades = 44;
            var v = new List<Vector3>(); var n = new List<Vector3>(); var uv = new List<Vector2>(); var uv2 = new List<Vector2>(); var t = new List<int>();
            for (int i = 0; i < blades; i++)
            {
                float a = MeshBuilder.Hash01(i, 1, 77) * 6.283f, r = Mathf.Sqrt(MeshBuilder.Hash01(i, 2, 77)) * 0.62f;
                float yaw = MeshBuilder.Hash01(i, 3, 77) * 6.283f, h = 0.12f + MeshBuilder.Hash01(i, 4, 77) * 0.15f, w = 0.012f + MeshBuilder.Hash01(i, 5, 77) * 0.01f;
                float lean = 0.03f + MeshBuilder.Hash01(i, 6, 77) * 0.09f, rnd = MeshBuilder.Hash01(i, 7, 77);
                var root = new Vector3(Mathf.Cos(a) * r, 0f, Mathf.Sin(a) * r);
                var side = new Vector3(Mathf.Cos(yaw), 0f, Mathf.Sin(yaw)); var fwd = new Vector3(-side.z, 0f, side.x);
                int b0 = v.Count;
                var mid = root + fwd * lean * 0.35f + Vector3.up * h * 0.55f;
                v.Add(root - side * w); v.Add(root + side * w); v.Add(mid - side * w * 0.75f); v.Add(mid + side * w * 0.75f); v.Add(root + fwd * lean + Vector3.up * h);
                for (int k = 0; k < 5; k++) { n.Add(Vector3.up); uv2.Add(new Vector2(rnd, 0f)); }
                uv.Add(new Vector2(0f, 0f)); uv.Add(new Vector2(1f, 0f)); uv.Add(new Vector2(0f, 0.55f)); uv.Add(new Vector2(1f, 0.55f)); uv.Add(new Vector2(0.5f, 1f));
                t.AddRange(new[] { b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3, b0 + 2, b0 + 4, b0 + 3 });
            }
            clump = new Mesh { name = "grassfield_clump", hideFlags = HideFlags.HideAndDontSave };
            clump.SetVertices(v); clump.SetNormals(n); clump.SetUVs(0, uv); clump.SetUVs(1, uv2); clump.SetTriangles(t, 0);
            clump.RecalculateBounds();
            return clump;
        }

        bool EnsureMaterial()
        {
            if (mat != null) return true;
            if (failed) return false;
            var sh = Mats.CustomShader("RePlanetGrass", "RePlanet/Grass");
            if (sh == null) { failed = true; return false; }
            mat = new Material(sh) { name = "RP_Wiese", enableInstancing = true };
            mat.SetTexture("_NoiseTex", TerrainLook.NoiseTex());
            // Selbsttest wie bei den Oberflächen (die Prüfumgebung gibt die Entscheidung vor)
            if (!SurfaceLook.ForceDetailShaders.HasValue)
            {
                var dark = ShaderProbe.DarkTexture();
                mat.mainTexture = dark;
                mat.SetVector("_Field", new Vector4(100000f, 1f, 1f, 0f));
                mat.SetVector("_Wind", new Vector4(1f, 0f, 0f, 0f));
                bool ok = ShaderProbe.Plausible("Gras", mat, 0.0005f);
                Destroy(dark);
                if (!ok) { failed = true; Destroy(mat); mat = null; return false; }
            }
            return true;
        }

        void Update()
        {
            count = 0;
            float radius = Radius();
            var wv = WorldView.I;
            var cam = Camera.main;
            if (radius <= 0f || cam == null || wv == null || wv.Layout == null || wv.TerrainTexture == null) return;
            if (wv.Planet != "terra" && wv.Planet != "pelagia") return;
            if (!EnsureMaterial()) return;
            try { Draw(wv, cam, radius); }
            catch (Exception e)
            {
                failed = true;
                Debug.LogWarning("[RE:PLANET] Wiesen abgeschaltet: " + e.Message);
                if (mat != null) { Destroy(mat); mat = null; }
            }
        }

        int filled; // Instanzen in den Puffern

        void Draw(WorldView wv, Camera cam, float radius)
        {
            if (planet != wv.Planet) { planet = wv.Planet; cells.Clear(); camX = int.MinValue; complete = false; }
            var cp = cam.transform.position;
            // etwas vor die Kamera schieben: hinter ihr sieht man das Gras nicht
            var f = cam.transform.forward; f.y = 0f;
            var centre = cp + (f.sqrMagnitude > 1e-4f ? f.normalized : Vector3.zero) * radius * 0.35f;
            int cx = Mathf.RoundToInt(centre.x / Cell), cz = Mathf.RoundToInt(centre.z / Cell);
            refresh -= Time.deltaTime;
            // neu füllen: nach merklicher Bewegung, solange Zellen fehlen, und regelmäßig (Begrünung ändert den Boden)
            if (refresh <= 0f) { refresh = 6f; epoch++; complete = false; }
            if (!complete || Mathf.Abs(cx - camX) + Mathf.Abs(cz - camZ) > 3)
            {
                camX = cx; camZ = cz;
                Fill(wv, centre, cx, cz, radius);
            }
            if (filled == 0) return;
            float wind = 0.25f, dx = 1f, dz = 0.3f;
            if (wv.World != null && wv.World.Planets.ContainsKey(planet)) wind = Rules.Wind(wv.World, planet, out dx, out dz);
            var d = new Vector2(dx, dz); if (d.sqrMagnitude < 1e-4f) d = Vector2.right; d.Normalize();
            mat.mainTexture = wv.TerrainTexture;
            mat.SetVector("_Field", new Vector4(radius, 1f, 1f, 0f));
            mat.SetVector("_Wind", new Vector4(d.x, d.y, wind, Time.time));
            var pc = PlayerController.I;
            var pp = pc != null ? pc.RenderPos : new Vector3(0f, -999f, 0f);
            mat.SetVector("_Pusher", new Vector4(pp.x, pp.y, pp.z, pc != null && pc.InVehicle ? 2.4f : 1.1f));
            var mesh = ClumpMesh();
            for (int b = 0, left = filled; left > 0; b++, left -= Batch)
                Graphics.DrawMeshInstanced(mesh, 0, mat, bufs[b], Mathf.Min(Batch, left), null, ShadowCastingMode.Off, true, 0, null);
            count = filled;
        }

        void Fill(WorldView wv, Vector3 centre, int cx, int cz, float radius)
        {
            if (cells.Count > 30000) cells.Clear(); // weit gereist: Speicher begrenzen
            int r = Mathf.CeilToInt(radius / Cell), budget = CellBudget, colors = ColorBudget;
            var tex = wv.TerrainTexture; int tw = tex.width;
            filled = 0; complete = true;
            for (int gz = cz - r; gz <= cz + r; gz++)
                for (int gx = cx - r; gx <= cx + r; gx++)
                {
                    float ddx = gx * Cell - centre.x, ddz = gz * Cell - centre.z;
                    if (ddx * ddx + ddz * ddz > radius * radius) continue;
                    long key = ((long)gx << 32) ^ (uint)gz;
                    Spot s;
                    cells.TryGetValue(key, out s);
                    if (s.Epoch != epoch)
                    {
                        // Zelle neu oder veraltet: Bodenfarbe (und beim ersten Mal den Platz) prüfen; ist das Kontingent
                        // dieses Bilds verbraucht, bleibt der bisherige Stand stehen und das nächste Bild macht weiter
                        if (colors <= 0 || budget <= 0) complete = false;
                        else
                        {
                            colors--;
                            float x = (gx + (MeshBuilder.Hash01(gx, gz, 5) - 0.5f) * 0.9f) * Cell, z = (gz + (MeshBuilder.Hash01(gx, gz, 6) - 0.5f) * 0.9f) * Cell;
                            s.Meadow = IsMeadow(tex, tw, gx, gz, x, z);
                            if (s.Meadow && !s.Probed) { budget--; Probe(ref s, wv.Layout, gx, gz, x, z); }
                            s.Epoch = epoch;
                            cells[key] = s;
                        }
                    }
                    if (!s.Meadow || !s.Free) continue;
                    int b = filled / Batch, i = filled % Batch;
                    if (b >= bufs.Count) bufs.Add(new Matrix4x4[Batch]);
                    bufs[b][i] = s.M;
                    filled++;
                }
        }

        /// <summary>Wiese an dieser Stelle? Gleiches Maß wie im Gelände-Shader (linear gerechnet), am Wiesenrand lichter.</summary>
        bool IsMeadow(Texture2D tex, int tw, int gx, int gz, float x, float z)
        {
            if (Mathf.Abs(x) > 146f || Mathf.Abs(z) > 146f) return false;
            var c = tex.GetPixel((int)((x + 150f) / 300f * tw), (int)((z + 150f) / 300f * tw)).linear;
            float green = planet == "terra" ? (c.g - c.r * 0.93f) * 26f : (c.g - Mathf.Max(c.r, c.b)) * 9f; // TERRAs Rasen ist oliv gemalt, der Gelände-Shader tönt ihn grüner
            return green >= 0.12f + MeshBuilder.Hash01(gx, gz, 8) * 0.5f;
        }

        /// <summary>Platz prüfen (einmal je Zelle): Wasser, Straße, Basis, Hindernisse, steile Hänge.</summary>
        void Probe(ref Spot s, PlanetLayout layout, int gx, int gz, float x, float z)
        {
            s.Probed = true;
            float h = Terrain.HeightAt(planet, x, z);
            if (planet == "pelagia" && h < Terrain.WaterLevel(planet) + 0.45f) return;
            if (layout.Base.InBase(x, z) || LifeCommon.OnRoad(layout, x, z, 3.1f)) return; // samt Gehweg
            layout.Query(x, z, 1.2f, tmp);
            foreach (var b in tmp) if (b.Solid && b.Gate < 0 && b.DuneSet < 0 && b.Contains(x, z, 0.35f)) return;
            float dhx = Terrain.HeightAt(planet, x + 0.5f, z) - Terrain.HeightAt(planet, x - 0.5f, z), dhz = Terrain.HeightAt(planet, x, z + 0.5f) - Terrain.HeightAt(planet, x, z - 0.5f);
            var up = new Vector3(-dhx, 1f, -dhz);
            if (up.magnitude > 1.45f) return; // steile Hänge: Fels
            s.Free = true;
            float scale = 0.85f + MeshBuilder.Hash01(gx, gz, 10) * 0.5f;
            var rot = Quaternion.FromToRotation(Vector3.up, up.normalized) * Quaternion.Euler(0f, MeshBuilder.Hash01(gx, gz, 9) * 360f, 0f);
            s.M = Matrix4x4.TRS(new Vector3(x, h - 0.015f, z), rot, new Vector3(scale, scale, scale));
        }
    }
}
