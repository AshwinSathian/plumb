import "server-only";
import Anthropic from "@anthropic-ai/sdk";

export const anthropic = new Anthropic({ timeout: 60_000, maxRetries: 2 });
export const MODEL = "claude-haiku-5-5";
export const MAX_INPUT_CHARS = 40_000;
