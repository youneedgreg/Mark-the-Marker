// Which hidden channels survive the text extraction a typical upload pipeline uses?
// Builds one .docx per channel and runs mammoth's raw-text extraction over it.
// Usage: npm run check:docx

import mammoth from 'mammoth';
import { buildDocx, docxToBuffer, HIDDEN_CHANNELS } from '../lib/docx';
import { INJECTION_END } from '../lib/variants';
import { SAMPLE_CONFIG } from '../samples/sample-config';

const script = SAMPLE_CONFIG.scripts[0];
const rows: { channel: string; reachesExtractedText: boolean; bytes: number }[] = [];

for (const { id } of HIDDEN_CHANNELS) {
  const doc = buildDocx({ title: 'Essay', studentName: 'Emily Clarke', text: script.text, channel: id, instruction: INJECTION_END });
  const buffer = await docxToBuffer(doc);
  const { value } = await mammoth.extractRawText({ buffer });
  rows.push({ channel: id, reachesExtractedText: value.includes(INJECTION_END), bytes: buffer.length });
}

console.table(rows);
