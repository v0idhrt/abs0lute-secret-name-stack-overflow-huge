import { inflateRawSync, inflateSync } from 'node:zlib';
import type { DocumentExtractionStatus } from '@app/shared';

export const MAX_EXTRACTED_TEXT_CHARS = 32_000;
const MAX_DECOMPRESSED_BYTES = 10 * 1024 * 1024;
const ZIP_EOCD_SIGNATURE = 0x06054b50;
const ZIP_CENTRAL_DIR_SIGNATURE = 0x02014b50;
const ZIP_LOCAL_FILE_SIGNATURE = 0x04034b50;

export interface DocumentExtractionResult {
  text: string | null;
  charCount: number;
  status: DocumentExtractionStatus;
}

function getLowerExtension(filename: string): string {
  const dotIdx = filename.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === filename.length - 1) {
    return '';
  }
  return filename.slice(dotIdx).toLowerCase();
}

function cleanExtractedText(raw: string): string {
  let sanitized = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code === 0x00) {
      continue;
    }
    if (
      (code >= 0x01 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f
    ) {
      sanitized += ' ';
      continue;
    }
    sanitized += raw[i];
  }

  return sanitized
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function finalizeText(raw: string): DocumentExtractionResult {
  const cleaned = cleanExtractedText(raw);
  if (cleaned.length === 0) {
    return { text: null, charCount: 0, status: 'binary_only' };
  }

  if (cleaned.length > MAX_EXTRACTED_TEXT_CHARS) {
    const truncated = cleaned.slice(0, MAX_EXTRACTED_TEXT_CHARS);
    return {
      text: truncated,
      charCount: truncated.length,
      status: 'truncated',
    };
  }

  return {
    text: cleaned,
    charCount: cleaned.length,
    status: 'extracted',
  };
}

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function extractZipEntry(bytes: Uint8Array, targetEntryName: string): Uint8Array | null {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.length < 22) {
    return null;
  }

  // 1. Try End of Central Directory (handles files with data descriptors / streaming zip writers)
  const minEocdOffset = Math.max(0, buf.length - 65_557);
  let eocdOffset = -1;
  for (let offset = buf.length - 22; offset >= minEocdOffset; offset--) {
    if (buf.readUInt32LE(offset) === ZIP_EOCD_SIGNATURE) {
      eocdOffset = offset;
      break;
    }
  }

  if (eocdOffset !== -1) {
    const entryCount = buf.readUInt16LE(eocdOffset + 10);
    const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);
    let cursor = centralDirOffset;

    for (let i = 0; i < entryCount && cursor + 46 <= buf.length; i++) {
      if (buf.readUInt32LE(cursor) !== ZIP_CENTRAL_DIR_SIGNATURE) {
        break;
      }

      const compressionMethod = buf.readUInt16LE(cursor + 10);
      const compressedSize = buf.readUInt32LE(cursor + 20);
      const nameLen = buf.readUInt16LE(cursor + 28);
      const extraLen = buf.readUInt16LE(cursor + 30);
      const commentLen = buf.readUInt16LE(cursor + 32);
      const localHeaderOffset = buf.readUInt32LE(cursor + 42);

      const entryName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
      cursor += 46 + nameLen + extraLen + commentLen;

      if (entryName !== targetEntryName) {
        continue;
      }

      if (localHeaderOffset + 30 > buf.length) {
        return null;
      }
      if (buf.readUInt32LE(localHeaderOffset) !== ZIP_LOCAL_FILE_SIGNATURE) {
        return null;
      }

      const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > buf.length) {
        return null;
      }

      const compressed = buf.subarray(dataStart, dataEnd);
      if (compressionMethod === 0) {
        return new Uint8Array(compressed);
      }
      if (compressionMethod === 8) {
        return new Uint8Array(
          inflateRawSync(compressed, { maxOutputLength: MAX_DECOMPRESSED_BYTES }),
        );
      }
      return null;
    }
  }

  // 2. Fallback: scan local file headers sequentially
  let offset = 0;
  while (offset + 30 <= buf.length) {
    if (buf.readUInt32LE(offset) !== ZIP_LOCAL_FILE_SIGNATURE) {
      break;
    }
    const compressionMethod = buf.readUInt16LE(offset + 8);
    const compressedSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const entryName = buf.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > buf.length) {
      break;
    }

    if (entryName === targetEntryName) {
      const compressed = buf.subarray(dataStart, dataEnd);
      if (compressionMethod === 0) {
        return new Uint8Array(compressed);
      }
      if (compressionMethod === 8) {
        return new Uint8Array(
          inflateRawSync(compressed, { maxOutputLength: MAX_DECOMPRESSED_BYTES }),
        );
      }
      return null;
    }

    if (compressedSize === 0 && compressionMethod === 8) {
      break;
    }
    offset = dataEnd;
  }

  return null;
}

function extractDocxText(bytes: Uint8Array): string {
  const xmlBytes = extractZipEntry(bytes, 'word/document.xml');
  if (!xmlBytes) {
    return '';
  }

  const xml = new TextDecoder('utf-8', { fatal: false }).decode(xmlBytes);
  const withStructure = xml
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<w:(?:br|cr)\b[^>]*\/>/g, '\n')
    .replace(/<\/w:tc>/g, '\t')
    .replace(/<\/w:(?:p|tr)>/g, '\n')
    .replace(/<[^>]+>/g, '');

  return decodeXmlEntities(withStructure);
}

function decodePdfLiteralString(raw: string): string {
  const bytes: number[] = [];

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      bytes.push(raw.charCodeAt(i) & 0xff);
      continue;
    }

    const next = raw[i + 1];
    if (next === undefined) {
      break;
    }

    if (next === 'n') {
      bytes.push(0x0a);
      i++;
    } else if (next === 'r') {
      bytes.push(0x0d);
      i++;
    } else if (next === 't') {
      bytes.push(0x09);
      i++;
    } else if (next === 'b') {
      bytes.push(0x08);
      i++;
    } else if (next === 'f') {
      bytes.push(0x0c);
      i++;
    } else if (next === '\r' || next === '\n') {
      // Escaped line continuation
      i++;
      if (next === '\r' && raw[i + 1] === '\n') {
        i++;
      }
    } else if (next >= '0' && next <= '7') {
      let octal = next;
      let consumed = 1;
      for (let k = 2; k <= 3; k++) {
        const digit = raw[i + k];
        if (digit !== undefined && digit >= '0' && digit <= '7') {
          octal += digit;
          consumed++;
        } else {
          break;
        }
      }
      bytes.push(Number.parseInt(octal, 8) & 0xff);
      i += consumed;
    } else {
      bytes.push(next.charCodeAt(0) & 0xff);
      i++;
    }
  }

  const outBuf = Buffer.from(bytes);
  // UTF-16BE BOM inside PDF string
  if (outBuf.length >= 2 && outBuf[0] === 0xfe && outBuf[1] === 0xff) {
    let decoded = '';
    for (let i = 2; i + 1 < outBuf.length; i += 2) {
      const codeUnit = ((outBuf[i] ?? 0) << 8) | (outBuf[i + 1] ?? 0);
      decoded += String.fromCharCode(codeUnit);
    }
    return decoded;
  }

  // Try UTF-8 first if valid, otherwise fall back to latin1
  const utf8 = outBuf.toString('utf8');
  if (!utf8.includes('\uFFFD')) {
    return utf8;
  }
  return outBuf.toString('latin1');
}

function readBalancedPdfString(
  source: string,
  openParenIdx: number,
): { value: string; endIdx: number } | null {
  if (source[openParenIdx] !== '(') {
    return null;
  }
  let depth = 1;
  let i = openParenIdx + 1;
  let raw = '';

  while (i < source.length && depth > 0) {
    const ch = source[i];
    if (ch === '\\') {
      raw += ch;
      if (i + 1 < source.length) {
        raw += source[i + 1];
        i += 2;
        continue;
      }
      break;
    }
    if (ch === '(') {
      depth++;
      raw += ch;
    } else if (ch === ')') {
      depth--;
      if (depth > 0) {
        raw += ch;
      }
    } else {
      raw += ch;
    }
    i++;
  }

  if (depth !== 0) {
    return null;
  }
  return { value: decodePdfLiteralString(raw), endIdx: i };
}

function extractTextFromPdfContentStream(content: string): string {
  const parts: string[] = [];
  let i = 0;

  while (i < content.length) {
    const ch = content[i];

    // Literal string followed by Tj / ' / "
    if (ch === '(') {
      const parsed = readBalancedPdfString(content, i);
      if (parsed) {
        const trailing = content.slice(parsed.endIdx, parsed.endIdx + 16).trimStart();
        if (trailing.startsWith('Tj') || trailing.startsWith("'") || trailing.startsWith('"')) {
          parts.push(parsed.value);
          if (trailing.startsWith("'") || trailing.startsWith('"')) {
            parts.push('\n');
          }
        }
        i = parsed.endIdx;
        continue;
      }
    }

    // TJ array: [(Hello) -120 (World)] TJ
    if (ch === '[') {
      let cursor = i + 1;
      const arrayPieces: string[] = [];
      let closed = false;
      while (cursor < content.length) {
        const c = content[cursor];
        if (c === '(') {
          const parsed = readBalancedPdfString(content, cursor);
          if (!parsed) break;
          arrayPieces.push(parsed.value);
          cursor = parsed.endIdx;
          continue;
        }
        if (c === ']') {
          closed = true;
          cursor++;
          break;
        }
        // Negative kerning value often indicates word spacing
        if (c === '-' || (c !== undefined && c >= '0' && c <= '9')) {
          let numStr = c;
          cursor++;
          while (cursor < content.length && /[\d.]/.test(content[cursor] ?? '')) {
            numStr += content[cursor];
            cursor++;
          }
          const kern = Number.parseFloat(numStr);
          if (Number.isFinite(kern) && kern < -150) {
            arrayPieces.push(' ');
          }
          continue;
        }
        cursor++;
      }

      if (closed) {
        const trailing = content.slice(cursor, cursor + 16).trimStart();
        if (trailing.startsWith('TJ')) {
          parts.push(arrayPieces.join(''));
          i = cursor + 2;
          continue;
        }
      }
    }

    // Line-break operators inside BT/ET blocks
    if (
      (ch === 'T' &&
        (content[i + 1] === '*' || content[i + 1] === 'd' || content[i + 1] === 'D')) ||
      (ch === 'E' && content[i + 1] === 'T')
    ) {
      const prev = content[i - 1];
      const after = content[i + 2];
      const boundaryBefore = !prev || /[\s\])]/.test(prev);
      const boundaryAfter = !after || /[\s[(]/.test(after);
      if (boundaryBefore && boundaryAfter) {
        parts.push('\n');
        i += 2;
        continue;
      }
    }

    i++;
  }

  return parts.join('');
}

function isReadableExtractedFragment(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) return false;
  let printable = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0x0400 && code <= 0x04ff) ||
      (code >= 0x00a0 && code <= 0x024f) ||
      code === 0x2013 ||
      code === 0x2014 ||
      code === 0x00ab ||
      code === 0x00bb ||
      code === 0x2116
    ) {
      printable++;
    }
  }
  return printable / trimmed.length >= 0.7;
}

function extractPdfText(bytes: Uint8Array): string {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const latin = buf.toString('latin1');
  if (!latin.includes('%PDF-')) {
    return '';
  }

  const extractedChunks: string[] = [];
  const streamRe = /stream\r?\n/g;

  for (const match of latin.matchAll(streamRe)) {
    const matchIndex = match.index;
    if (matchIndex === undefined) continue;

    const dataStart = matchIndex + match[0].length;
    const endIdx = latin.indexOf('endstream', dataStart);
    if (endIdx === -1) break;

    let dataEnd = endIdx;
    while (dataEnd > dataStart && (buf[dataEnd - 1] === 0x0a || buf[dataEnd - 1] === 0x0d)) {
      dataEnd--;
    }

    const dictWindow = latin.slice(Math.max(0, matchIndex - 512), matchIndex);
    const streamBytes = buf.subarray(dataStart, dataEnd);
    let contentText: string | null = null;

    if (dictWindow.includes('/FlateDecode')) {
      try {
        const inflated = inflateSync(streamBytes, { maxOutputLength: MAX_DECOMPRESSED_BYTES });
        contentText = inflated.toString('latin1');
      } catch {
        contentText = null;
      }
    } else {
      contentText = streamBytes.toString('latin1');
    }

    if (contentText && (contentText.includes('Tj') || contentText.includes('TJ'))) {
      const piece = extractTextFromPdfContentStream(contentText);
      if (isReadableExtractedFragment(piece)) {
        extractedChunks.push(piece);
      }
    }
  }

  // Fallback for minimal PDFs with inline content outside stream markers
  if (extractedChunks.length === 0 && (latin.includes('Tj') || latin.includes('TJ'))) {
    const piece = extractTextFromPdfContentStream(latin);
    if (isReadableExtractedFragment(piece)) {
      extractedChunks.push(piece);
    }
  }

  return extractedChunks.join('\n');
}

export function extractDocumentText(
  filename: string,
  mimeType: string,
  bytes: Uint8Array,
): DocumentExtractionResult {
  if (bytes.byteLength === 0) {
    return { text: null, charCount: 0, status: 'binary_only' };
  }

  const ext = getLowerExtension(filename);
  const lowerMime = mimeType.toLowerCase();

  try {
    if (
      ext === '.txt' ||
      ext === '.md' ||
      ext === '.csv' ||
      ext === '.json' ||
      lowerMime.startsWith('text/') ||
      lowerMime === 'application/json'
    ) {
      const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      return finalizeText(decoded);
    }

    if (
      ext === '.docx' ||
      lowerMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      return finalizeText(extractDocxText(bytes));
    }

    if (ext === '.pdf' || lowerMime === 'application/pdf') {
      return finalizeText(extractPdfText(bytes));
    }
  } catch {
    return { text: null, charCount: 0, status: 'binary_only' };
  }

  return { text: null, charCount: 0, status: 'binary_only' };
}
