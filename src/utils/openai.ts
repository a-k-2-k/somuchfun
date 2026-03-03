import OpenAI from "openai";
import { env } from "../config/env";

let singletonClient: OpenAI | null = null;

export function getOpenAIClient(): OpenAI | null {
  if (!env.OPENAI_API_KEY) {
    return null;
  }

  if (!singletonClient) {
    singletonClient = new OpenAI({ apiKey: env.OPENAI_API_KEY });
  }

  return singletonClient;
}
