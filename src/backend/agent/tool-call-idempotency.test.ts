import { describe, expect, test } from "bun:test";
import { stableToolCallId, toolCallIdempotencyKey } from "./tool-call-idempotency";

describe("tool-call-idempotency", () => {
  test("derives identical callId for retried starbot calls regardless of argument key order", () => {
    const first = stableToolCallId("starbot", "send_message", {
      text: "hello",
      recipientAgentIds: ["agent-b"],
      expectsReply: true,
    });
    const retry = stableToolCallId("starbot", "send_message", {
      expectsReply: true,
      recipientAgentIds: ["agent-b"],
      text: "hello",
    });
    expect(first).toBe(retry);
    expect(first.startsWith("mcp:")).toBe(true);
    expect(toolCallIdempotencyKey({ threadId: "t1", turnId: "u1", callId: first })).toBe(
      toolCallIdempotencyKey({ threadId: "t1", turnId: "u1", callId: retry }),
    );
  });

  test("produces different callIds for distinct arguments or distinct turns", () => {
    const a = stableToolCallId("starbot", "send_message", { recipientAgentIds: ["agent-b"], text: "first" });
    const b = stableToolCallId("starbot", "send_message", { recipientAgentIds: ["agent-b"], text: "second" });
    expect(a).not.toBe(b);
    expect(toolCallIdempotencyKey({ threadId: "t1", turnId: "u1", callId: a })).not.toBe(
      toolCallIdempotencyKey({ threadId: "t1", turnId: "u2", callId: a }),
    );
  });

  test("prefers explicit upstream callId when supplied", () => {
    expect(stableToolCallId("browser", "click", { selector: "#go" }, " upstream-123 ")).toBe("upstream-123");
    expect(stableToolCallId("starbot", "send_message", { text: "hi" }, "call_abc")).toBe("call_abc");
  });

  test("keeps non-starbot calls unique when no upstream callId is provided", () => {
    const first = stableToolCallId("browser", "click", { selector: "#next" });
    const second = stableToolCallId("browser", "click", { selector: "#next" });
    expect(first).not.toBe(second);
  });
});
