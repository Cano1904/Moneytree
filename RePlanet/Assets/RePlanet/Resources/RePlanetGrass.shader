// RE:PLANET – dichtes Gras um die Kamera (Built-in, Surface Shader, GPU-Instancing). Gesteuert von Runtime/Render/GrassField.cs.
// Jede Instanz ist ein Büschel aus schmalen Halmen (UV0: x quer, y Höhe 0..1; UV1.x Zufall je Halm). Die Farbe kommt aus der
// gemalten Geländetextur am Fußpunkt – das Gras passt dadurch immer zum Boden (Verschmutzung, Begrünung). Unten dunkler
// (dichte Halme verdecken das Licht), Spitzen heller und trockener. Im Vertex-Programm: Wind mit Böen, Ausweichen vor MIKO,
// weiches Einblenden am Rand. Eigener RenderType und kein Schatten-Pass: bewusst nicht in Tiefen-/Normalentextur
// (keine Konturlinien auf Halmen, kein zusätzlicher Durchgang).
Shader "RePlanet/Grass"
{
    Properties
    {
        _MainTex ("Geländetextur", 2D) = "white" {}
        _NoiseTex ("Rauschen (RGBA, kachelbar)", 2D) = "gray" {}
        _Field ("Reichweite (m), Halmhöhe, Sättigung, –", Vector) = (28, 1, 1, 0)
        _Wind ("Wind (Richtung x, z, Stärke, Zeit)", Vector) = (1, 0, 0.3, 0)
        _Pusher ("MIKO (Position, Radius)", Vector) = (0, -999, 0, 1)
    }

    SubShader
    {
        Tags { "RenderType" = "RePlanetGrass" "Queue" = "Geometry+40" "IgnoreProjector" = "True" }
        LOD 200
        Cull Off

        CGPROGRAM
        #pragma surface surf Standard vertex:vert exclude_path:deferred exclude_path:prepass noshadowmask nolightmap nometa
        #pragma target 3.0
        #pragma multi_compile_instancing

        sampler2D _MainTex;
        sampler2D _NoiseTex;
        float4 _Field, _Wind, _Pusher;

        struct Input
        {
            float4 gdata;       // x Höhe 0..1, y Zufall, zw Fußpunkt (Welt-xz)
        };

        void vert(inout appdata_full v, out Input o)
        {
            UNITY_INITIALIZE_OUTPUT(Input, o);
            float h = v.texcoord.y;
            float rnd = v.texcoord1.x;
            float3 wp = mul(unity_ObjectToWorld, float4(v.vertex.xyz, 1.0)).xyz;
            float3 root = mul(unity_ObjectToWorld, float4(v.vertex.x, 0.0, v.vertex.z, 1.0)).xyz;
            // am Rand der Reichweite wachsen die Halme weich aus dem Boden
            float d = distance(root.xz, _WorldSpaceCameraPos.xz);
            float grow = 1.0 - smoothstep(_Field.x * (0.55 + rnd * 0.25), _Field.x * (0.8 + rnd * 0.2), d);
            float3 off = float3(0.0, (wp.y - root.y) * (grow * _Field.y - 1.0), 0.0);
            // Wind: ruhiges Wiegen, darüber Böen als wandernde Wellen
            float2 dir = _Wind.xy;
            float ph = dot(root.xz, dir) * 0.55 - _Wind.w * 2.2;
            float gust = sin(ph) * 0.5 + sin(ph * 2.7 + rnd * 4.0) * 0.25 + sin(_Wind.w * 5.0 + rnd * 40.0 + root.x) * 0.12;
            float bend = (0.25 + 0.75 * _Wind.z) * (0.35 + gust * 0.6) * h * h * 0.2 * grow;
            off.xz += dir * bend;
            // MIKO drückt das Gras zur Seite und nieder
            float2 away = root.xz - _Pusher.xz;
            float pd = length(away);
            float push = saturate(1.0 - pd / max(_Pusher.w, 0.01)) * step(abs(root.y - _Pusher.y), 1.5);
            off.xz += away / max(pd, 0.05) * push * h * 0.28;
            off.y -= (wp.y - root.y) * push * 0.6;
            // Weltversatz zurück in den Objektraum (Instanzen: Drehung und gleichmäßige Skalierung)
            float3 ax = float3(unity_ObjectToWorld[0].x, unity_ObjectToWorld[1].x, unity_ObjectToWorld[2].x);
            float3 ay = float3(unity_ObjectToWorld[0].y, unity_ObjectToWorld[1].y, unity_ObjectToWorld[2].y);
            float3 az = float3(unity_ObjectToWorld[0].z, unity_ObjectToWorld[1].z, unity_ObjectToWorld[2].z);
            float3 lo = float3(dot(off, ax), dot(off, ay), dot(off, az)) / max(dot(ay, ay), 1e-4);
            v.vertex.xyz += lo;
            v.normal = float3(0.0, 1.0, 0.0); // wie der Boden beleuchtet: Wiese als eine Fläche, kein Flimmern einzelner Halme
            o.gdata = float4(h, rnd, root.xz);
        }

        float LumG(float3 c) { return dot(c, float3(0.2126, 0.7152, 0.0722)); }

        void surf(Input IN, inout SurfaceOutputStandard o)
        {
            float h = saturate(IN.gdata.x);
            float rnd = saturate(IN.gdata.y);
            float2 wp = IN.gdata.zw;
            float3 base = tex2D(_MainTex, (wp + 150.0) / 300.0).rgb;
            float hue = tex2D(_NoiseTex, wp * 0.011 + 0.21).r;                  // gleiche Farbwanderung wie im Gelände-Shader
            float clump = tex2D(_NoiseTex, wp * 0.115 + 0.53).g;
            float3 col = base * lerp(float3(1.02, 1.04, 0.66), float3(0.72, 0.98, 0.9), smoothstep(0.3, 0.7, hue));
            col = lerp(LumG(col).xxx, col, _Field.z);
            col *= lerp(0.85, 1.12, clump) * lerp(0.86, 1.16, rnd);
            // trockene Halme und helle Spitzen
            float dry = step(0.88, frac(rnd * 7.31));
            col = lerp(col, LumG(col) * float3(1.55, 1.3, 0.75), dry * 0.4);
            col *= lerp(0.55, 1.18, h);
            col = lerp(col, col * float3(1.06, 1.08, 0.86), h * h);
            o.Albedo = saturate(col);
            o.Metallic = 0.0;
            o.Smoothness = 0.12 * h;
            o.Occlusion = lerp(0.45, 1.0, h);
            o.Alpha = 1.0;
        }
        ENDCG
    }
    Fallback Off
}
