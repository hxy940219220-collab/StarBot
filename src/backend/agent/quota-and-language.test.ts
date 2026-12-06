import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentDefaults, AgentSummary } from "@starbot/contracts/ipc";
import { Effect } from "effect";
import { hasValidAntigravityAccessToken } from "../antigravity-usage";
import {
  developerInstructions,
  isTurnContextBlock,
  SIMPLIFIED_CHINESE_TURN_REMINDER,
  withoutTurnContext,
} from "./developer-instructions";
import { TurnContext } from "./turn-context";

const SAMPLE_AGENT: AgentSummary = {
  id: "agent-test",
  name: "Grok",
  title: "",
  description: "General-purpose assistant",
  notifications: true,
  model: "grok-4.6",
  reasoningEffort: "high",
  threadId: "thread-test",
  workspacePath: "/tmp/starbot-test-agent",
  preview: "",
  updatedAt: "2026-12-06T00:00:00.000Z",
  avatarSeed: "test",
  avatarHue: null,
  avatarUrl: null,
  provider: "grok",
  access: "full",
  computerUse: true,
};

const SAMPLE_DEFAULTS: AgentDefaults = {
  approvalPolicy: "on-request",
  sandbox: "workspace-write",
};

describe("hasValidAntigravityAccessToken", () => {
  test("returns true for non-expired access token and false for expired or missing token", async () => {
    const dir = mkdtempSync(join(tmpdir(), "starbot-agy-token-"));
    try {
      const validFile = join(dir, "valid-token");
      const expiredFile = join(dir, "expired-token");
      writeFileSync(
        validFile,
        JSON.stringify({
          token: {
            access_token: "ya29.valid-test-token",
            expiry: new Date(Date.now() + 10 * 60_000).toISOString(),
          },
        }),
      );
      writeFileSync(
        expiredFile,
        JSON.stringify({
          token: {
            access_token: "ya29.expired-test-token",
            expiry: new Date(Date.now() - 60_000).toISOString(),
          },
        }),
      );

      expect(await Effect.runPromise(hasValidAntigravityAccessToken(validFile))).toBe(true);
      expect(await Effect.runPromise(hasValidAntigravityAccessToken(expiredFile))).toBe(false);
      expect(await Effect.runPromise(hasValidAntigravityAccessToken(join(dir, "missing")))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Simplified Chinese enforcement", () => {
  test("developerInstructions includes Simplified Chinese default rule", () => {
    const prompt = developerInstructions(SAMPLE_AGENT, "/tmp/shared", [], "/tmp/auto", SAMPLE_DEFAULTS);
    expect(prompt).toContain("Simplified Chinese (简体中文)");
    expect(prompt).toContain("Traditional Chinese");
  });

  test("TurnContext delivers one-shot Simplified Chinese reminder on resumed thread and strips cleanly", () => {
    const ctx = new TurnContext();
    ctx.set("thread-1", {}, true);

    const firstBlocks = ctx.take("thread-1");
    expect(firstBlocks).toContain(SIMPLIFIED_CHINESE_TURN_REMINDER);
    expect(isTurnContextBlock(SIMPLIFIED_CHINESE_TURN_REMINDER)).toBe(true);

    const stripped = withoutTurnContext(`${SIMPLIFIED_CHINESE_TURN_REMINDER}\n你好`);
    expect(stripped).toBe("你好");

    const secondBlocks = ctx.take("thread-1");
    expect(secondBlocks).not.toContain(SIMPLIFIED_CHINESE_TURN_REMINDER);
  });

  test("TurnContext skips resumed reminder on fresh thread", () => {
    const ctx = new TurnContext();
    ctx.set("thread-fresh", {}, false);
    expect(ctx.take("thread-fresh")).not.toContain(SIMPLIFIED_CHINESE_TURN_REMINDER);
  });
});
