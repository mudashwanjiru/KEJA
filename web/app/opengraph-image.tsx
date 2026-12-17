import { ImageResponse } from "next/og";

export const alt = "MTAA — find homes, business spaces and trusted local services in Kenya";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        padding: "72px",
        flexDirection: "column",
        justifyContent: "space-between",
        background: "linear-gradient(135deg, #052e25 0%, #064e3b 65%, #365314 100%)",
        color: "white",
        fontFamily: "Arial, sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "18px", fontSize: 28, fontWeight: 700 }}>
        <span style={{ display: "flex", width: 52, height: 52, alignItems: "center", justifyContent: "center", borderRadius: 14, background: "#a3e635", color: "#052e25" }}>M</span>
        MTAA
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
        <div style={{ fontSize: 72, fontWeight: 800, lineHeight: 1.05 }}>Find your place.</div>
        <div style={{ fontSize: 34, color: "#d9f99d" }}>Homes · Business spaces · Local services</div>
        <div style={{ fontSize: 24, color: "#d1fae5" }}>Discover what you need, across Kenya.</div>
      </div>
    </div>,
    size,
  );
}
