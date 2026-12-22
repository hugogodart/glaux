// Démo web : une image JPEG en PDF d'une page A4 (dans l'app : src-tauri/src/pdf.rs).

const [A4_WIDTH, A4_HEIGHT] = [595.28, 841.89];

/** Largeur et hauteur d'un JPEG, lues dans son en-tête (marqueur SOF). */
function jpegSize(jpeg: Uint8Array): [number, number] {
  let i = 2;
  while (i + 9 < jpeg.length) {
    const marker = jpeg[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [(jpeg[i + 7] << 8) | jpeg[i + 8], (jpeg[i + 5] << 8) | jpeg[i + 6]];
    }
    i += 2 + ((jpeg[i + 2] << 8) | jpeg[i + 3]);
  }
  throw new Error("image illisible");
}

export function imagePdf(jpeg: Uint8Array): Uint8Array<ArrayBuffer> {
  const [width, height] = jpegSize(jpeg);
  const draw = `q ${A4_WIDTH} 0 0 ${A4_HEIGHT} 0 0 cm /Im Do Q`;
  const objects: [string, Uint8Array?][] = [
    ["<< /Type /Catalog /Pages 2 0 R >>"],
    ["<< /Type /Pages /Kids [3 0 R] /Count 1 >>"],
    [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_WIDTH} ${A4_HEIGHT}] ` +
        "/Resources << /XObject << /Im 5 0 R >> >> /Contents 4 0 R >>",
    ],
    [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`],
    [
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB ` +
        `/BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
      jpeg,
    ],
  ];
  const parts: Uint8Array[] = [];
  let length = 0;
  const add = (part: string | Uint8Array) => {
    // Textes en ASCII : un caractère = un octet, les positions de la table xref sont exactes.
    const bytes = typeof part === "string" ? new TextEncoder().encode(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  add("%PDF-1.4\n");
  const offsets = objects.map(([text, stream], k) => {
    const offset = length;
    add(`${k + 1} 0 obj\n${text}`);
    if (stream) {
      add(stream);
      add("\nendstream");
    }
    add("\nendobj\n");
    return offset;
  });
  const start = length;
  const rows = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  add(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}`);
  add(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  const pdf = new Uint8Array(length);
  let position = 0;
  for (const part of parts) {
    pdf.set(part, position);
    position += part.length;
  }
  return pdf;
}
