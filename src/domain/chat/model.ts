/**
 * Claude Haiku 5.5: about 40x cheaper than Opus 5.5 per token ($0.10 / $0.50 per MTok up to 100K
 * prompt tokens), and strong at tool use, which is most of what this chat does. The context
 * snapshot (context.ts) saves the extra lookup rounds a small model would otherwise make.
 *
 * Its own module so About can show it without loading the chat engine and the SDK.
 */
export const CHAT_MODEL = "claude-haiku-5-5";
