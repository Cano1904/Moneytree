// Nachbildung von Unitys Standard-Shader für Materialien ohne eigenen Shader (nur für die Vorschau)
sampler2D _MainTex;
float4 _Color, _EmissionColor;
float _Glossiness, _Metallic;
sampler2D _EmissionMap;
struct Input
{
    float2 uv_MainTex;
    float3 worldPos;
};
void surf(Input IN, inout SurfaceOutputStandard o)
{
    float4 c = tex2D(_MainTex, IN.uv_MainTex) * _Color;
    o.Albedo = c.rgb;
    o.Metallic = _Metallic;
    o.Smoothness = _Glossiness;
    o.Occlusion = 1.0;
    o.Emission = _EmissionColor.rgb * tex2D(_EmissionMap, IN.uv_MainTex).rgb;
    o.Alpha = c.a;
}
