// The scanner. Harassment: insult and threat scores from Detoxify's pre-trained model
// (src/toxicity.ts). Profanity: the obscenity package's English word list and transformers, which
// catch symbol swaps ($h1t, @$$), repeated letters and look-alike characters, and whose whitelist
// keeps clean words with a blocked word inside them (Scunthorpe, classic) allowed.
import {englishDataset, englishRecommendedTransformers, RegExpMatcher} from 'obscenity';
import {isHarassment, score} from './toxicity.ts';

export const MAX_COMMENT_LENGTH = 2000;

export type Reason = 'profanity' | 'harassment';
export type Verdict = {allowed: true; reason: null} | {allowed: false; reason: Reason};

const profanity = new RegExpMatcher({...englishDataset.build(), ...englishRecommendedTransformers});

// "i.d.i.o.t", "f u c k": neither obscenity nor the model joins letters split by spaces or
// punctuation, so runs of three or more single characters are joined up first. Real words are
// never joined.
const SEPARATORS = String.raw`[\s.\-_,*~+/\\|]+`;
const SPLIT = new RegExp(String.raw`(?<![\p{L}\p{N}@$!])(?:[\p{L}\p{N}@$!]${SEPARATORS}){2,}[\p{L}\p{N}@$!](?![\p{L}\p{N}@$!])`, 'gu');
export const joinSplitLetters = (text: string) => text.replace(SPLIT, (run) => run.replace(new RegExp(SEPARATORS, 'g'), ''));

export async function scan(comment: string): Promise<Verdict> {
  const joined = joinSplitLetters(comment);
  // Harassment is checked first: it's the more serious reason when a comment has both. The model
  // reads the joined-up text, so "i.d.i.o.t" scores like "idiot".
  if (isHarassment(await score(joined))) return {allowed: false, reason: 'harassment'};
  if (profanity.hasMatch(comment) || profanity.hasMatch(joined)) return {allowed: false, reason: 'profanity'};
  return {allowed: true, reason: null};
}

// Checked input, or the message for a 400.
export function parseComment(body: unknown): {comment: string} | {error: string} {
  const comment = (body as {comment?: unknown} | null)?.comment;
  if (comment === undefined || comment === null || comment === '') return {error: 'comment is required'};
  if (typeof comment !== 'string') return {error: 'comment must be a string'};
  if ([...comment].length > MAX_COMMENT_LENGTH) return {error: `comment exceeds ${MAX_COMMENT_LENGTH} characters`};
  return {comment};
}
