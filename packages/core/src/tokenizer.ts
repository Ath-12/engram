import { Tiktoken } from 'js-tiktoken/lite';
import ranks from 'js-tiktoken/ranks/o200k_base';

export const tokenizerName = 'o200k_base';
const tokenizer = new Tiktoken(ranks);

export function countTokens(text: string): number {
  return tokenizer.encode(text, [], []).length;
}
