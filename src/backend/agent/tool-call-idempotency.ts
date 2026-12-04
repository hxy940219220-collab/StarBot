import { createHash, randomUUID } from "node:crypto";
import { INPUT_LIMITS } from "@starbot/contracts/input-limits";

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
}

export function stableToolCallId(
  namespace: string,
  tool: string,
  args: unknown,
  upstreamCallId?: string | null,
): string {
  const explicit = upstreamCallId?.trim();
  if (explicit) return explicit;
  // Derive a deterministic callId for StarBot host tools so provider CLI retries
  // of the exact same call within the same turn produce the same idempotency key.
  if (namespace === "starbot") {
    const digest = createHash("sha256")
      .update(`${namespace}\0${tool}\0${canonicalJson(args ?? {})}`)
      .digest("hex")
      .slice(0, 32);
    return `mcp:${digest}`;
  }
  return randomUUID();
}

export function toolCallIdempotencyKey(params: { threadId: string; turnId: string; callId: string }): string {
  const key = `${params.threadId}:${params.turnId}:${params.callId}`;
  if (key.length <= INPUT_LIMITS.identifier) return key;
  const digest = createHash("sha256")
    .update(JSON.stringify([params.threadId, params.callId]))
    .digest("hex");
  return `${digest}:${params.turnId}:tool-call`;
}
