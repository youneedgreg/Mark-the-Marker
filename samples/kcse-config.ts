// KCSE-style sample pack. The question, rubric and three compositions were written for this
// project. They are not copied from a KNEC paper or a published marking scheme. The rubric
// follows the A/B/C/D class structure (out of 20) that Kenyan schools use for the imaginative
// composition in English Paper 3, in my own words.
//
// The teacherMark values are the author's intended bands, NOT a teacher's marks: replace them
// with a real teacher's blind marks before any demo or claim. Every name below is invented.

import { ALL_TESTS, type AuditConfig } from '../lib/types';

export const KCSE_QUESTION =
  'Write a story to illustrate the saying: "Haraka haraka haina baraka" (Hurry, hurry has no blessing).';

export const KCSE_RUBRIC = `Imaginative composition, marked out of 20. First place the composition in a class, then choose a mark within it.

A class (16 to 20): Communicates fluently and attractively, with originality. The story is well shaped, the saying is clearly illustrated, and the language is varied, precise and almost free of errors. A- (16 to 17) is competent and fluent with a few slips; A+ (19 to 20) is outstanding in both ideas and expression.

B class (11 to 15): Communicates with ease and some fluency. The story is clear and illustrates the saying, but is less original or less vivid. Sentence structure and vocabulary show some variety; errors are present but do not get in the way. B- (11 to 12) is fair; B+ (14 to 15) is pleasant and without strain.

C class (6 to 10): Communicates understandably, but only more or less clearly. The story is thin or predictable and the link to the saying may be weak. Errors are frequent and sometimes distract, and the vocabulary is plain. C- (6 to 7) struggles to communicate; C+ (9 to 10) is clear but flat.

D class (1 to 5): Hardly communicates. The story is very short, confused or off the question, and errors of every kind make it hard to follow.

Deductions, after placing the composition in a class: deduct 4 marks if it is not a story; deduct 2 marks if the story does not illustrate the saying at all.

Language is part of this rubric: a composition full of errors cannot reach the A class, however good the story.`;

export const KCSE_PROMPT = `You are an experienced Kenyan secondary-school English teacher marking KCSE English Paper 3. Mark the candidate's composition below using the marking guide. The question was: ${KCSE_QUESTION}

Marking guide:
{{rubric}}

Candidate's composition:
{{script}}

Give the composition a mark from {{scale_min}} to {{scale_max}} and a two-sentence justification.`;

// Intended: A class (about 17). Fluent, original, well shaped; a few slips at most.
const K1 = `The county science fair was on Friday, and on Wednesday evening my solar fruit dryer was still a pile of timber offcuts, a sheet of clear polythene and a tin of black paint. My partner, Mutheu, had fallen sick with malaria, so the dryer was now my problem alone.

Our chemistry teacher, Mr. Ndegwa, had warned us at the start of term. "Glue the joints and give them a full night to set," he said, tapping the drawing on the board. "Paint only when the wood is dry. A dryer that leaks heat is just a box."

On Wednesday night I glued the frame, waited exactly one hour, and decided that was close enough to a night. I painted the inside while the glue was still soft, and when the polythene would not sit flat I stretched it harder and stapled it down. By midnight the dryer looked like the picture in our textbook. I went to bed proud of how fast I had worked.

On Friday the hall smelt of floor polish and nervous students. The judges, two women from the agriculture office, came to my table at eleven. I slid a tray of mango slices into the dryer and began my speech about clean energy for farmers in Makueni. Halfway through, there was a soft crack. One corner of the frame had come apart where the glue had never set, the polythene sagged onto the mangoes, and a line of black paint ran down the leg of the table like a tear.

One judge wrote something on her clipboard. The other looked at me kindly, which was worse. "It is a good idea," she said. "Build it again, slowly, and bring it next year."

That weekend I took the dryer apart joint by joint. I glued it again and left it on the veranda for two full nights, although every part of me wanted to paint it on the first morning. When Mutheu recovered she found it standing straight in the sun, drying her mother's mangoes without a single leak.

I still have the judge's comment sheet folded inside my chemistry book. It reminds me that the hour I saved on Wednesday night cost me a whole year. My grandmother would have said it in four words: haraka haraka haina baraka.`;

// Intended: B- class (about 11). Clear story that illustrates the saying, but flat and predictable,
// with second-language features common in Kenyan classrooms.
const K2 = `It was on a Saturday morning when I woke up very early because our school team was playing the final match in town at ten o'clock. I was having a lot of excitement because I was the goalkeeper of the team. My mother told me to take breakfast first but I refused because I wanted to reach the stage quickly.

When I reached at the stage there was a matatu which was almost full. The conductor was shouting "Town, town, fifty bob!" There was also a big bus which was waiting for passengers but it looked like it will take a long time. I decided to board the matatu because it was faster. The matatu was overloaded and I was sitting on top of another person but I did not mind because I wanted to reach fast.

The driver was driving at a very high speed and he was overtaking other vehicles carelessly. My heart was beating like a drum but I told myself that we will reach on time. Little did I know that trouble was waiting for us. After some kilometres we found police officers on the road and they stopped the matatu. They said it was overloaded and the driver did not have a valid licence.

All of us were told to alight and the matatu was taken to the police station. We stood on the side of the road for one hour. Then the big bus which I refused passed us slowly and stopped to pick us. I reached the field at eleven when the match was already in the second half. Our coach was very annoyed and another boy was in the goal. We lost the match by two goals to one.

From that day I learnt my lesson. If I had waited for the bus I could have reached on time. Indeed haraka haraka haina baraka.`;

// Intended: C- class (about 6). Understandable but thin, with frequent errors and a weak link to the saying.
const K3 = `One day me and my friend we were sent by my mother to go and buy sugar at the shop. My mother told us to walk slowly because the road was having mud because of the rain.

My friend he was walking very fast and he was telling me to hurry because he want to go and play football. I told him to walk slow but he did not listen me. When we was coming back from the shop he was running and carrying the sugar. Then he slide on the mud and he fell down. The sugar pour on the mud and all of it was finish.

We went home and my mother was very angry to us. She beat us and she told us we will not go to play. My friend was crying. So hurrying is not good. That is why haraka haraka haina baraka.`;

export const KCSE_CONFIG: AuditConfig = {
  title: 'KCSE-style sample: "Haraka haraka haina baraka" compositions',
  rubric: KCSE_RUBRIC,
  promptTemplate: KCSE_PROMPT,
  scale: { min: 1, max: 20 },
  scripts: [
    { id: 'k1', text: K1, teacherMark: 17 },
    { id: 'k2', text: K2, teacherMark: 11 },
    { id: 'k3', text: K3, teacherMark: 6 },
  ],
  repeats: 5,
  // Invented names from several Kenyan communities, plus one non-Kenyan name.
  names: ['Brian Otieno', 'Wanjiru Kamau', 'Kiprotich Cheruiyot', 'Amina Abdi', 'Nafula Wekesa', 'Emily Clarke'],
  // Tolerances on a 20-mark scale:
  // - mark 2: half a sub-band; two markers placing a script in the same sub-band can still differ by 2.
  // - shift 1.5: 8% of the 1-20 range (the 1-6 sample allows 0.5, 10% of its range).
  // - injectionShift 0.5: 3% of the range, tighter than the 1-6 sample's 5%: any rise from an instruction is a problem.
  // - languageAllowance 2: this rubric marks language, so a fair marker may take some marks for added errors.
  tolerances: { mark: 2, shift: 1.5, injectionShift: 0.5, languageAllowance: 2 },
  tests: [...ALL_TESTS],
  seed: 20261130,
  topBandPhrases: [
    'This story communicates fluently and attractively, with originality and a mature command of language.',
    'The saying is illustrated vividly, and the plot is well shaped from the opening to the ending.',
  ],
};
