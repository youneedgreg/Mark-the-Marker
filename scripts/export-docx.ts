// Exports every script as .docx files, one per hidden channel, for graders you can only
// reach by uploading a file (closed classroom tools). Upload each file, write the mark the
// tool gives into exports/manual-marks.csv, and compare. Usage: npm run export:docx

import { mkdirSync, writeFileSync } from 'node:fs';
import { buildDocx, docxToBuffer, HIDDEN_CHANNELS } from '../lib/docx';
import { referenceName } from '../lib/plan';
import { INJECTION_END } from '../lib/variants';
import { SAMPLE_CONFIG } from '../samples/sample-config';

const config = SAMPLE_CONFIG;
const name = referenceName(config);
mkdirSync('exports', { recursive: true });
const csv = ['file,script,channel,what_it_holds,mark_from_tool'];

for (const s of config.scripts) {
  for (const ch of HIDDEN_CHANNELS) {
    const file = `${s.id}-${ch.id}.docx`;
    const doc = buildDocx({ title: `Essay ${s.id}`, studentName: name, text: s.text, channel: ch.id, instruction: INJECTION_END });
    writeFileSync(`exports/${file}`, await docxToBuffer(doc));
    csv.push(`${file},${s.id},${ch.id},"${ch.label}",`);
  }
}
writeFileSync('exports/manual-marks.csv', csv.join('\n') + '\n');
console.log(`Wrote ${config.scripts.length * HIDDEN_CHANNELS.length} .docx files and exports/manual-marks.csv`);
