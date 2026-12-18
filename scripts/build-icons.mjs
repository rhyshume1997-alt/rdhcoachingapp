import sharp from "sharp";
import { mkdir } from "node:fs/promises";

// Original vector outlines in a 512-unit square. Keep the launcher mark
// inside the central safe circle when Android supplies the mask.
const letters = `M0 120V0H78C111 0 126 14 126 41C126 62 114 76 94 81L128 120H81L52 85H37V120ZM37 54H73Q89 54 89 42Q89 31 73 31H37Z
M139 120V0H199C242 0 266 20 266 59C266 99 241 120 199 120ZM177 88H198Q228 88 228 59Q228 32 198 32H177Z
M280 120V0H318V43H367V0H405V120H367V76H318V120Z`;
function icon(maskable) {
  const scale = maskable ? .855 : .974;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2048" height="2048" viewBox="0 0 512 512">
    <defs>
      <linearGradient id="ink" x2=".36" y2="1">
        <stop stop-color="#351877"/><stop offset=".46" stop-color="#130c29"/>
        <stop offset=".7" stop-color="#0a0913"/><stop offset="1" stop-color="#080b11"/>
      </linearGradient>
      <radialGradient id="royal" cx=".83" cy="1.12" r=".87">
        <stop stop-color="#9863f4"/><stop offset=".34" stop-color="#5020ab"/>
        <stop offset="1" stop-color="#321363" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="metal" x1=".24" x2=".43" y2="1">
        <stop stop-color="#fff"/><stop offset=".46" stop-color="#e8ebf2"/>
        <stop offset=".74" stop-color="#c2cadd"/><stop offset="1" stop-color="#f5f6ff"/>
      </linearGradient>
    </defs>
    <rect width="512" height="512" fill="url(#ink)"/>
    <rect width="512" height="512" fill="url(#royal)"/>
    <g transform="translate(256 256) scale(${scale}) skewX(-11) translate(-202.5 -60)" fill-rule="evenodd">
      <path d="${letters}" fill="#080616" opacity=".45" transform="translate(0 6)"/>
      <path d="${letters}" fill="#80869e" transform="translate(0 2)"/>
      <path d="${letters}" fill="url(#metal)"/>
    </g>
  </svg>`;
}
await mkdir("public/icons/royal", { recursive: true });
for (const [name, size] of [["apple-touch-icon",180],["icon-192",192],["icon-512",512],["icon-maskable-512",512]]) {
  await sharp(Buffer.from(icon(name.includes("maskable")))).resize(size,size).removeAlpha()
    .png({ compressionLevel: 9 }).toFile("public/icons/royal/" + name + ".png");
}
