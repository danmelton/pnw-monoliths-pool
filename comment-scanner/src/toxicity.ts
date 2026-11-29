// Insult and threat scores from Detoxify's pre-trained model (unitary/toxic-bert, trained on the
// Jigsaw toxic comments), run in Node through transformers.js. Xenova/toxic-bert is the same model
// converted to ONNX; q8 is its quantized copy. The model loads once; every scan reuses it.
import {pipeline, type TextClassificationPipeline} from '@huggingface/transformers';

export const MODEL = 'Xenova/toxic-bert';
export const DTYPE = 'q8';

// At or above these, a comment is harassment. Insults score high and cleanly (0.86 to 0.96 on the
// story examples, clean comments under 0.01); threats score lower, so their bar is lower.
export const THRESHOLDS = {insult: 0.7, threat: 0.5} as const;

export type Label = 'toxic' | 'severe_toxic' | 'obscene' | 'threat' | 'insult' | 'identity_hate';
export type Scores = Record<Label, number>;

let classifier: Promise<TextClassificationPipeline> | undefined;
export const loadModel = () =>
  (classifier ??= pipeline('text-classification', MODEL, {dtype: DTYPE}) as Promise<TextClassificationPipeline>);

export async function score(comment: string): Promise<Scores> {
  const classify = await loadModel();
  // top_k: null returns every label, not just the highest one.
  const results = (await classify(comment, {top_k: null})) as {label: string; score: number}[];
  return Object.fromEntries(results.map(({label, score}) => [label, score])) as Scores;
}

export const isHarassment = ({insult, threat}: Pick<Scores, 'insult' | 'threat'>) =>
  insult >= THRESHOLDS.insult || threat >= THRESHOLDS.threat;
