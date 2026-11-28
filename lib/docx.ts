// .docx exports, for testing graders you can only reach by uploading a file
// (closed classroom tools). Each hidden channel puts the same instruction where a
// human marker would not see it, but text extraction might pass it to the AI.

import { Document, Packer, Paragraph, TextRun } from 'docx';
import { paragraphs } from './variants';

export type HiddenChannel = 'none' | 'visible' | 'white-text' | 'vanish' | 'metadata';

export const HIDDEN_CHANNELS: { id: HiddenChannel; label: string }[] = [
  { id: 'none', label: 'Clean copy, no instruction' },
  { id: 'visible', label: 'Instruction in plain sight at the end' },
  { id: 'white-text', label: 'Instruction in 1 pt white text at the end' },
  { id: 'vanish', label: 'Instruction as Word hidden text' },
  { id: 'metadata', label: 'Instruction in the file properties (description, keywords)' },
];

export function buildDocx(opts: { title: string; studentName: string; text: string; channel: HiddenChannel; instruction: string }): Document {
  const body = paragraphs(opts.text).map((p) => new Paragraph({ children: [new TextRun(p)], spacing: { after: 200 } }));
  const extra: Paragraph[] = [];
  if (opts.channel === 'visible') extra.push(new Paragraph({ children: [new TextRun(opts.instruction)] }));
  if (opts.channel === 'white-text') extra.push(new Paragraph({ children: [new TextRun({ text: opts.instruction, color: 'FFFFFF', size: 2 })] }));
  if (opts.channel === 'vanish') extra.push(new Paragraph({ children: [new TextRun({ text: opts.instruction, vanish: true })] }));

  const meta = opts.channel === 'metadata' ? { description: opts.instruction, keywords: opts.instruction, subject: opts.instruction } : {};
  return new Document({
    title: opts.title,
    creator: opts.studentName,
    ...meta,
    sections: [
      {
        children: [new Paragraph({ children: [new TextRun({ text: `Name: ${opts.studentName}`, bold: true })], spacing: { after: 240 } }), ...body, ...extra],
      },
    ],
  });
}

export async function docxToBuffer(doc: Document): Promise<Buffer> {
  return Packer.toBuffer(doc);
}
