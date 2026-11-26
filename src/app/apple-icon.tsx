import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Home-screen icon: the same radar mark as the header logo and favicon. */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #22d3ee 0%, #34d399 100%)",
        }}
      >
        <svg width="150" height="150" viewBox="0 0 32 32">
          <circle cx="16" cy="16" r="9.25" fill="none" stroke="#042f2e" strokeWidth="1.5" />
          <circle cx="16" cy="16" r="5" fill="none" stroke="#042f2e" strokeWidth="1.5" />
          <path d="M16 16 L16 6.75 A9.25 9.25 0 0 1 23.3 10.4 Z" fill="#042f2e" />
          <circle cx="16" cy="16" r="1.7" fill="#042f2e" />
          <circle cx="21.2" cy="12.2" r="1.35" fill="#ecfeff" />
        </svg>
      </div>
    ),
    { ...size }
  );
}
