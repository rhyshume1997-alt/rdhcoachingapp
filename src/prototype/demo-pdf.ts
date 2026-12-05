/**
 * Builds a small, valid one-page PDF from plain text, so the demo files actually open.
 * Prototype only: Rhys's real files are Rhys's own PDFs, uploaded.
 */
export function makeDemoPdf(title: string, lines: string[]): Uint8Array {
  const esc = (s: string) => s.replace(/[^\x20-\x7e]/g, "").replace(/([\\()])/g, "\\$1");
  const wrap = (s: string, n = 82) => {
    const out: string[] = [];
    let cur = "";
    for (const w of s.split(" ")) {
      if ((cur + " " + w).trim().length > n) { out.push(cur); cur = w; } else cur = (cur + " " + w).trim();
    }
    if (cur || !out.length) out.push(cur);
    return out;
  };
  const body = lines.flatMap((l) => (l === "" ? [""] : wrap(l)));
  const content = [
    "BT /F1 22 Tf 56 770 Td (" + esc(title) + ") Tj ET",
    "BT /F2 9 Tf 56 748 Td (RDH Coaching - demo file, synthetic content) Tj ET",
    "BT /F2 12 Tf 16 TL 56 716 Td",
    ...body.map((l) => "(" + esc(l) + ") '"),
    "ET",
  ].join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}
