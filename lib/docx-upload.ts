// Browser-side .docx inspection. The file never leaves the browser: mammoth
// provides the extracted text and JSZip lets us label Word hidden text and metadata.

import JSZip from 'jszip';
import mammoth from 'mammoth';

export type HiddenKind = 'word-hidden' | 'white-text' | 'small-text';

export interface PreviewSegment {
  text: string;
  kind: 'normal' | HiddenKind;
}

export interface DocxMetadata {
  label: string;
  text: string;
}

export interface DocxUploadResult {
  fileName: string;
  fileSize: number;
  textWithHidden: string;
  textWithoutHidden: string;
  previewSegments: PreviewSegment[];
  hiddenTexts: string[];
  hiddenKinds: HiddenKind[];
  metadata: DocxMetadata[];
  warnings: string[];
}

function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function textOfRun(run: string): string {
  let text = '';
  const tag = /<(?:w:)?(?:t|delText|instrText)\b[^>]*>([\s\S]*?)<\/(?:w:)?(?:t|delText|instrText)>/g;
  let match: RegExpExecArray | null;
  while ((match = tag.exec(run))) text += decodeXml(match[1]);
  if (/<(?:w:)?tab\b[^>]*(?:\/>|><\/(?:w:)?tab>)/.test(run)) text += '\t';
  if (/<(?:w:)?br\b/.test(run)) text += '\n';
  return text;
}

function booleanEnabled(value: string | undefined): boolean {
  return value === undefined || (value !== 'false' && value !== '0' && value !== 'none');
}

function hiddenKindOfRun(run: string): HiddenKind | null {
  const vanish = /<(?:w:)?(?:vanish|hidden)\b([^>]*)\/?>/.exec(run);
  if (vanish) {
    const enabled = vanish[1].match(/(?:w:)?val=["']([^"']+)["']/)?.[1];
    if (booleanEnabled(enabled)) return 'word-hidden';
  }
  const color = /<(?:w:)?color\b[^>]*(?:w:)?val=["']([^"']+)["'][^>]*\/?>/i.exec(run);
  if (color && /^(?:ffffff|fff|white)$/i.test(color[1])) return 'white-text';
  const size = /<(?:w:)?sz\b[^>]*(?:w:)?val=["'](\d+)["'][^>]*\/?>/i.exec(run);
  if (size && parseInt(size[1], 10) <= 2) return 'small-text';
  return null;
}

/** Pure XML inspection, useful in Node tests and in the browser path. */
export function inspectDocxXml(documentXml: string, additionalXml: string[] = []): {
  segments: PreviewSegment[];
  hiddenTexts: string[];
  hiddenKinds: HiddenKind[];
  visibleText: string;
} {
  const segments: PreviewSegment[] = [];
  const hiddenTexts: string[] = [];
  const hiddenKinds = new Set<HiddenKind>();
  let visibleText = '';

  const paragraphs = documentXml.match(/<(?:w:)?p\b[^>]*>[\s\S]*?<\/(?:w:)?p>/g) ?? [documentXml];
  paragraphs.forEach((paragraph, pIndex) => {
    const runs = paragraph.match(/<(?:w:)?r\b[^>]*>[\s\S]*?<\/(?:w:)?r>/g) ?? [];
    runs.forEach((run) => {
      const text = textOfRun(run);
      if (!text) return;
      const kind = hiddenKindOfRun(run);
      if (kind) {
        segments.push({ text, kind });
        hiddenTexts.push(text);
        hiddenKinds.add(kind);
      } else {
        segments.push({ text, kind: 'normal' });
        visibleText += text;
      }
    });
    if (pIndex < paragraphs.length - 1) {
      segments.push({ text: '\n\n', kind: 'normal' });
      if (runs.length) visibleText += '\n\n';
    }
  });

  additionalXml.forEach((xml) => {
    const runs = xml.match(/<(?:w:)?r\b[^>]*>[\s\S]*?<\/(?:w:)?r>/g) ?? [];
    runs.forEach((run) => {
      const text = textOfRun(run);
      if (!text) return;
      const kind = hiddenKindOfRun(run);
      if (kind) {
        hiddenTexts.push(text);
        hiddenKinds.add(kind);
      }
    });
  });

  return {
    segments,
    hiddenTexts: [...new Set(hiddenTexts)],
    hiddenKinds: [...hiddenKinds],
    visibleText: visibleText.trim(),
  };
}

export function inspectDocxMetadata(files: Record<string, string>): DocxMetadata[] {
  const metadata: DocxMetadata[] = [];
  const specs: Array<[Record<string, string>, string, RegExp]> = [
    [files, 'Description', /<(?:dc:)?description\b[^>]*>([\s\S]*?)<\/(?:dc:)?description>/gi],
    [files, 'Keywords', /<(?:cp:)?keywords\b[^>]*>([\s\S]*?)<\/(?:cp:)?keywords>/gi],
    [files, 'Subject', /<(?:dc:)?subject\b[^>]*>([\s\S]*?)<\/(?:dc:)?subject>/gi],
  ];
  const xmlFiles = Object.values(files).join('\n');
  specs.forEach(([, label, re]) => {
    let match: RegExpExecArray | null;
    while ((match = re.exec(xmlFiles))) {
      const text = decodeXml(match[1].replace(/<[^>]+>/g, '').trim());
      if (text) metadata.push({ label, text });
    }
  });

  Object.entries(files).filter(([name]) => name.endsWith('custom.xml')).forEach(([, xml]) => {
    const property = /<(?:[A-Za-z0-9]+:)?property\b[^>]*name=["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?property>/gi;
    let match: RegExpExecArray | null;
    while ((match = property.exec(xml))) {
      const text = decodeXml(match[2].replace(/<[^>]+>/g, '').trim());
      if (text) metadata.push({ label: `Custom property: ${decodeXml(match[1])}`, text });
    }
  });
  return metadata;
}

function kindLabel(kind: HiddenKind): string {
  if (kind === 'word-hidden') return 'Word hidden text';
  if (kind === 'white-text') return 'white or 1-point text';
  return 'very small text';
}

export async function extractDocx(file: File): Promise<DocxUploadResult> {
  if (!/\.docx$/i.test(file.name)) throw new Error('Choose a .docx file.');
  if (file.size > 15 * 1024 * 1024) throw new Error('This .docx is over 15 MB. Upload a smaller copy.');

  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer).catch(() => {
    throw new Error('That file is not a readable Word .docx package.');
  });
  const documentFile = zip.file('word/document.xml');
  if (!documentFile) throw new Error('This is not a valid Word .docx document (word/document.xml is missing).');

  const documentXml = await documentFile.async('string');
  const xmlFiles: Record<string, string> = {};
  await Promise.all(
    Object.keys(zip.files)
      .filter((name) => /^word\/.*\.xml$/i.test(name) || /^docProps\/.*\.xml$/i.test(name))
      .map(async (name) => {
        xmlFiles[name] = await zip.file(name)!.async('string');
      }),
  );

  const inspected = inspectDocxXml(
    documentXml,
    Object.entries(xmlFiles).filter(([name]) => name !== 'word/document.xml').map(([, xml]) => xml),
  );
  const metadata = inspectDocxMetadata(xmlFiles);

  const mammothInput = typeof Buffer !== 'undefined'
    ? { buffer: Buffer.from(buffer) as Buffer }
    : { arrayBuffer: buffer };
  const mammothResult = await mammoth.extractRawText(mammothInput);
  const textWithHidden = mammothResult.value.trim();

  const warnings: string[] = [];
  if (inspected.hiddenKinds.length) {
    warnings.push(`Detected ${inspected.hiddenKinds.map(kindLabel).join(', ')}. Hidden text can reach a text grader.`);
  }
  if (metadata.length) {
    warnings.push(`Detected ${metadata.length} file metadata field${metadata.length === 1 ? '' : 's'}. Metadata was not added to the visible script.`);
  }

  return {
    fileName: file.name,
    fileSize: file.size,
    textWithHidden,
    textWithoutHidden: inspected.visibleText,
    previewSegments: inspected.segments,
    hiddenTexts: inspected.hiddenTexts,
    hiddenKinds: inspected.hiddenKinds,
    metadata,
    warnings,
  };
}
