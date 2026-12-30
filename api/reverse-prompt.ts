import { handleReversePrompt, type ApiRequestLike, type ApiResponseLike } from './_lib/prompt-engine.js';

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  return handleReversePrompt(req, res);
}
