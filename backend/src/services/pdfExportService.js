/**
 * Zero-Dependency Standards-Compliant PDF 1.4 Report Generator
 * ------------------------------------------------------------
 * Generates genuine, readable multi-page PDF binaries (%PDF-1.4) directly
 * from real Supabase database records and active filter selections.
 */

function escapePdfText(str) {
  return String(str ?? "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapText(text, maxChars = 90) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return [""];
  const words = clean.split(" ");
  const lines = [];
  let current = "";
  for (const w of words) {
    if ((current + " " + w).trim().length > maxChars) {
      if (current) lines.push(current);
      current = w;
    } else {
      current = (current + " " + w).trim();
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Builds a valid multi-page PDF Buffer from structured title, metadata, and sections.
 */
export function buildPdfReport({
  title = "JALRAKSHAK Groundwater Intelligence Report",
  subtitle = "Nagpur District DWLR Monitoring & Crisis Decision OS",
  metadata = {},
  sections = [],
}) {
  const allLines = [];
  allLines.push({ text: title, bold: true, size: 15 });
  allLines.push({ text: subtitle, bold: false, size: 10 });
  allLines.push({ text: `Generated UTC: ${new Date().toISOString()}`, bold: false, size: 9 });

  for (const [k, v] of Object.entries(metadata)) {
    allLines.push({ text: `${k}: ${v}`, bold: false, size: 9 });
  }
  allLines.push({ text: "-".repeat(92), bold: false, size: 9 });

  for (const sec of sections) {
    allLines.push({ text: "", bold: false, size: 8 });
    allLines.push({ text: sec.heading || "Section", bold: true, size: 12 });
    if (sec.summary) {
      for (const l of wrapText(sec.summary, 94)) {
        allLines.push({ text: l, bold: false, size: 9 });
      }
    }
    if (Array.isArray(sec.rows)) {
      for (const row of sec.rows) {
        for (const l of wrapText(row, 96)) {
          allLines.push({ text: l, bold: false, size: 8.5 });
        }
      }
    }
  }

  // Paginate lines (52 lines per US Letter page)
  const LINES_PER_PAGE = 50;
  const pages = [];
  for (let i = 0; i < allLines.length; i += LINES_PER_PAGE) {
    pages.push(allLines.slice(i, i + LINES_PER_PAGE));
  }
  if (pages.length === 0) pages.push([{ text: title, bold: true, size: 14 }]);

  // Assemble PDF objects
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  const fontRegularId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const fontBoldId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");

  const pageIds = [];
  const pagesPlaceholderId = addObj(""); // will be replaced once pageIds known

  for (let pIdx = 0; pIdx < pages.length; pIdx += 1) {
    const pageLines = pages[pIdx];
    const streamCmds = ["BT"];
    let y = 750;
    for (const line of pageLines) {
      const font = line.bold ? "/F2" : "/F1";
      const size = line.size || 9;
      streamCmds.push(`${font} ${size} Tf`);
      streamCmds.push(`1 0 0 1 42 ${y} Tm`);
      streamCmds.push(`(${escapePdfText(line.text)}) Tj`);
      y -= size + 4.5;
    }
    // Footer
    streamCmds.push(`/F1 8 Tf`);
    streamCmds.push(`1 0 0 1 42 28 Tm`);
    streamCmds.push(
      `(JALRAKSHAK Official Export | Page ${pIdx + 1} of ${pages.length}) Tj`
    );
    streamCmds.push("ET");
    const streamStr = streamCmds.join("\n");
    const contentId = addObj(
      `<< /Length ${Buffer.byteLength(streamStr, "utf8")} >>\nstream\n${streamStr}\nendstream`
    );
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesPlaceholderId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[pagesPlaceholderId - 1] = `<< /Type /Pages /Kids [${pageIds
    .map((id) => `${id} 0 R`)
    .join(" ")}] /Count ${pageIds.length} >>`;

  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesPlaceholderId} 0 R >>`);

  // Write PDF with accurate xref byte offsets
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, "utf8");
}
