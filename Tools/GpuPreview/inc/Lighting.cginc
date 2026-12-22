// Standard-Beleuchtung wie Unity (BRDF1, Forward): Sonne mit Schatten, Punkt-/Spotlichter, Umgebungslicht dreiteilig,
// Himmelsspiegelung aus dem Würfel. Für die Shader-Vorschau (Tools/GpuPreview).
#ifndef RP_LIGHTING
#define RP_LIGHTING
#include "UnityCG.cginc"
struct SurfaceOutputStandard { float3 Albedo; float3 Normal; float3 Emission; float Metallic; float Smoothness; float Occlusion; float Alpha; };
#define UNITY_INITIALIZE_OUTPUT(type, name) name = (type)0;
Texture2D rp_ShadowTex; SamplerState sampler_rp_ShadowTex;
float4x4 rp_ShadowVP;
float4 rp_ShadowParams;   // x Stärke, y Texel, z Reichweite, w Texelgröße in m
float4 rp_LightPos[16]; float4 rp_LightDir[16]; float4 rp_LightCol[16]; float rp_LightCount;

float3 RpAmbient(float3 n)
{
    float w = n.y * n.y;
    return lerp(unity_AmbientEquator.rgb, n.y > 0.0 ? unity_AmbientSky.rgb : unity_AmbientGround.rgb, w * 0.75 + abs(n.y) * 0.25);
}

float RpShadow(float3 wp, float3 n)
{
    float dist = distance(wp, _WorldSpaceCameraPos);
    if (dist > rp_ShadowParams.z) return 1.0;
    float4 sp = mul(rp_ShadowVP, float4(wp + n * rp_ShadowParams.w * 1.2, 1.0));
    float3 uv = sp.xyz * 0.5 + 0.5;
    float s = 0.0;
    for (int y = -2; y <= 2; y++)
        for (int x = -2; x <= 2; x++)
            s += tex2Dlod(rp_ShadowTex, float4(uv.xy + float2(x, y) * rp_ShadowParams.y, 0.0, 0.0)).r < uv.z - 0.0006 ? 0.0 : 1.0;
    s /= 25.0;
    float fade = saturate((dist / rp_ShadowParams.z - 0.85) / 0.15);
    return lerp(lerp(1.0, s, rp_ShadowParams.x), 1.0, fade);
}

float3 RpBrdf(float3 diff, float3 spec, float omr, float smooth, float3 N, float3 V, float3 L, float3 col)
{
    float pr = 1.0 - smooth;
    float r = max(pr * pr, 0.002);
    float3 H = normalize(L + V);
    float nv = abs(dot(N, V)), nl = saturate(dot(N, L)), nh = saturate(dot(N, H)), lh = saturate(dot(L, H));
    float fd90 = 0.5 + 2.0 * lh * lh * pr;
    float dt = (1.0 + (fd90 - 1.0) * pow(1.0 - nl, 5.0)) * (1.0 + (fd90 - 1.0) * pow(1.0 - nv, 5.0)) * nl;
    float a2 = r * r;
    float lv = nl * (nv * (1.0 - r) + r), ll = nv * (nl * (1.0 - r) + r);
    float vis = 0.5 / (lv + ll + 1e-5);
    float d = (nh * a2 - nh) * nh + 1.0;
    float D = a2 / (3.14159265 * (d * d + 1e-7));
    float st = max(0.0, vis * D * 3.14159265 * nl);
    float3 F = spec + (1.0 - spec) * pow(1.0 - lh, 5.0);
    return (diff * dt + F * st) * col;
}

float3 RpLight(SurfaceOutputStandard o, float3 N, float3 wp)
{
    float3 V = normalize(_WorldSpaceCameraPos - wp);
    float3 spec = lerp(float3(0.04, 0.04, 0.04), o.Albedo, o.Metallic);
    float omr = 0.96 * (1.0 - o.Metallic);
    float3 diff = o.Albedo * omr;
    float3 c = RpBrdf(diff, spec, omr, o.Smoothness, N, V, _WorldSpaceLightPos0.xyz, _LightColor0.rgb * RpShadow(wp, N));
    for (int i = 0; i < 16; i++)
    {
        if (i >= (int)rp_LightCount) break;
        float3 lv = rp_LightPos[i].xyz - wp;
        float d2 = dot(lv, lv);
        float3 L = lv * rsqrt(max(d2, 1e-6));
        float at = d2 * rp_LightPos[i].w; // 1/Reichweite²
        float att = saturate(1.0 - at) / (1.0 + 25.0 * at);
        if (rp_LightDir[i].w > -1.5) { float ca = dot(-L, rp_LightDir[i].xyz); float ct = saturate((ca - rp_LightDir[i].w) / max(1.0 - rp_LightDir[i].w, 1e-3)); att *= ct * ct * (3.0 - 2.0 * ct); }
        c += RpBrdf(diff, spec, omr, o.Smoothness, N, V, L, rp_LightCol[i].rgb * att);
    }
    float pr = 1.0 - o.Smoothness;
    float r = max(pr * pr, 0.002);
    float3 R = reflect(-V, N);
    float3 env = UNITY_SAMPLE_TEXCUBE_LOD(unity_SpecCube0, R, pr * (1.7 - 0.7 * pr) * 6.0).rgb * o.Occlusion;
    float gz = saturate(o.Smoothness + (1.0 - omr));
    float red = 1.0 / (r * r + 1.0);
    c += diff * RpAmbient(N) * o.Occlusion + red * env * lerp(spec, gz.xxx, pow(1.0 - abs(dot(N, V)), 5.0));
    return c + o.Emission;
}

float4 RpEncodeNormal(float3 wn)
{
    float3 n = mul((float3x3)unity_MatrixV, wn);
    float2 e = n.xy / (n.z + 1.0) / 1.7777;
    return float4(e * 0.5 + 0.5, 0.0, 1.0);
}
#endif
