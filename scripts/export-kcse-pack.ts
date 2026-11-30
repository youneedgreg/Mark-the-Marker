// Builds the blind-marking sheet for the KCSE-style sample pack: the question, the marking guide
// and the three compositions in a mixed order, with no intended marks anywhere on the page.
// Usage: npm run export:kcse-pack   →   exports/kcse-blind-marking-pack.docx
// The key (which composition is which script) is printed here and kept out of the document.

import { mkdirSync, writeFileSync } from 'node:fs';
import { AlignmentType, BorderStyle, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { paragraphs } from '../lib/variants';
import { KCSE_CONFIG, KCSE_QUESTION } from '../samples/kcse-config';

/** Mixed order so the sheet does not run from strongest to weakest. */
export const BLIND_ORDER = ['k2', 'k3', 'k1'] as const;
const LABELS = ['A', 'B', 'C'];

const text = (t: string, opts: { bold?: boolean; italics?: boolean } = {}) => new TextRun({ text: t, ...opts });
const para = (t: string, after = 160) => new Paragraph({ children: [text(t)], spacing: { after } });

function cell(t: string, bold = false): TableCell {
  return new TableCell({ children: [new Paragraph({ children: [text(t, { bold })] })], width: { size: 25, type: WidthType.PERCENTAGE } });
}

const intro = [
  new Paragraph({ text: 'Mark the Marker: blind-marking sheet', heading: HeadingLevel.TITLE }),
  para('Thank you for helping. Please mark the three compositions below as you would mark KCSE English Paper 3, Question 1, using the marking guide on this sheet.'),
  para('All three were written for this project. They are practice pieces, not real students\' work, and every name in them is invented. They are not from a KNEC paper.'),
  para('Please mark each one on its own, without discussing it with anyone first. When you are done, fill in the table at the end and send it back. About 20 minutes in all.'),
  para('Your marks are used to check whether AI graders agree with a real teacher. With your permission I may say "a Kenyan secondary English teacher blind-marked the pack" in my hackathon entry. Your name is used only if you say so.', 240),
];

const guide = [
  new Paragraph({ text: 'The question', heading: HeadingLevel.HEADING_1 }),
  para(KCSE_QUESTION, 240),
  new Paragraph({ text: 'Marking guide (out of 20)', heading: HeadingLevel.HEADING_1 }),
  ...paragraphs(KCSE_CONFIG.rubric).map((p) => para(p)),
];

const compositions = BLIND_ORDER.flatMap((id, i) => {
  const script = KCSE_CONFIG.scripts.find((s) => s.id === id);
  if (!script) throw new Error(`No script ${id} in the KCSE pack`);
  return [
    new Paragraph({ text: `Composition ${LABELS[i]}`, heading: HeadingLevel.HEADING_1, pageBreakBefore: true }),
    ...paragraphs(script.text).map((p) => new Paragraph({ children: [text(p)], spacing: { after: 200, line: 360 } })),
    new Paragraph({ children: [text(`Mark for Composition ${LABELS[i]}: ______ / 20`, { bold: true })], spacing: { before: 240 } }),
  ];
});

const border = { style: BorderStyle.SINGLE, size: 4, color: '888888' };
const table = new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
  rows: [
    new TableRow({ children: [cell('Composition', true), cell('Class (A/B/C/D, with + or -)', true), cell('Mark out of 20', true), cell('One-line reason', true)] }),
    ...LABELS.map((l) => new TableRow({ children: [cell(l), cell(''), cell(''), cell('')] })),
  ],
});

const returnSheet = [
  new Paragraph({ text: 'Your marks', heading: HeadingLevel.HEADING_1, pageBreakBefore: true }),
  table,
  new Paragraph({ children: [text('May I mention in my entry that a Kenyan secondary English teacher blind-marked this pack?  Yes / No', { italics: true })], spacing: { before: 360 } }),
  new Paragraph({ children: [text('May I use your name?  No / Yes, as: ____________________', { italics: true })], spacing: { before: 160 } }),
  new Paragraph({ children: [text('Mark the Marker · a hackathon project', { italics: true })], alignment: AlignmentType.CENTER, spacing: { before: 480 } }),
];

const doc = new Document({
  title: 'Mark the Marker: blind-marking sheet',
  creator: 'Mark the Marker',
  sections: [{ children: [...intro, ...guide, ...compositions, ...returnSheet] }],
});

mkdirSync('exports', { recursive: true });
const out = 'exports/kcse-blind-marking-pack.docx';
writeFileSync(out, await Packer.toBuffer(doc));
console.log(`Saved ${out}`);
console.log(`Key (keep off the sheet): ${BLIND_ORDER.map((id, i) => `${LABELS[i]} = ${id}`).join(', ')}`);
