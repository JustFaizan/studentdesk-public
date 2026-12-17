/**
 * Upload hardening shared by every feature that accepts files (pure functions, safe in server functions).
 * The real type is detected from magic bytes — the browser MIME type and the file extension are never trusted.
 */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export interface SniffedFile {
  mime: string;
  ext: string;
  kind: "pdf" | "image" | "word";
}

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function startsWith(b: Uint8Array, sig: number[]) {
  return b.length >= sig.length && sig.every((v, i) => b[i] === v);
}

function containsLatin1(b: Uint8Array, needle: string) {
  return new TextDecoder("latin1").decode(b).includes(needle);
}

export function sniffFile(bytes: Uint8Array, opts: { allowWord?: boolean } = {}): SniffedFile | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: "application/pdf", ext: "pdf", kind: "pdf" };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: "image/png", ext: "png", kind: "image" };
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { mime: "image/jpeg", ext: "jpg", kind: "image" };

  if (opts.allowWord) {
    // .docx = ZIP container that holds word/document.xml (rules out xlsx / pptx / plain zip files)
    if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) && containsLatin1(bytes, "word/document.xml")) {
      return { mime: DOCX_MIME, ext: "docx", kind: "word" };
    }
    // legacy .doc = OLE2 container whose directory lists the "WordDocument" stream (UTF-16LE)
    if (
      startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) &&
      containsLatin1(bytes, "W\u0000o\u0000r\u0000d\u0000D\u0000o\u0000c\u0000u\u0000m\u0000e\u0000n\u0000t")
    ) {
      return { mime: "application/msword", ext: "doc", kind: "word" };
    }
  }
  return null;
}

/** Strip path separators / traversal / odd characters, then force the verified extension. */
export function safeFileName(originalName: string, verifiedExt: string) {
  const base =
    originalName
      .replace(/\.\.+/g, ".")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .replace(/^[._]+/, "")
      .replace(/\.[^.]*$/, "")
      .slice(0, 80) || "file";
  return `${base}.${verifiedExt}`;
}
