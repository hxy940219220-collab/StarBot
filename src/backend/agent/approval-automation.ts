import type { AgentApproval, ApprovalAutomationPreference } from "@starbot/contracts/ipc";
import { Effect } from "effect";

export interface ApprovalAutomationPolicy {
  autoApproves(agentId: string): boolean;
  set(input: {
    agentId: string;
    autoApprove: false;
  }): Effect.Effect<ApprovalAutomationPreference, { readonly cause: unknown }>;
}

export const NO_APPROVAL_AUTOMATION: ApprovalAutomationPolicy = {
  autoApproves: () => false,
  set: () => Effect.succeed({ defaultAutoApprove: false, autoApproveOverrides: {} }),
};

const HIGH_RISK_COMMAND_PATTERNS: readonly RegExp[] = [
  /\brm\s+(?:-[a-zA-Z]*[rf][a-zA-Z]*\b|--recursive\b|--force\b)/u,
  /\b(?:mkfs(?:\.[a-z0-9]+)?|dd\s+if=|fdisk|diskutil\s+erase|shutdown|reboot|halt|poweroff)\b/iu,
  /\bgit\s+(?:push\b[^;\n]*(?:--force\b|--force-with-lease\b|-f\b)|reset\s+--hard\b|clean\s+-[a-zA-Z]*f)/iu,
  /\b(?:drop\s+(?:table|database|schema)|truncate\s+table)\b/iu,
  /\bdelete\s+from\s+\S+\s*(?:;|$)/iu,
  /\b(?:sudo|doas)\s+/u,
  /\bchmod\s+(?:-R\s+)?0?777\b/u,
  /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sh|bash|zsh)\b/iu,
];

const SENSITIVE_PATH_PATTERN =
  /(?:^|[\s'"=])(?:\/etc\/|\/System\/|\/Library\/Launch|\/usr\/local\/bin\/|~\/\.ssh\/|\/\.ssh\/|~\/\.aws\/|~\/\.gnupg\/)/u;

export type RiskClassifiedApproval = Pick<AgentApproval, "agentId"> &
  Partial<Pick<AgentApproval, "kind" | "command" | "reason" | "grantRoot">>;

export function isHighRiskApproval(approval: RiskClassifiedApproval): boolean {
  const command = approval.command ?? "";
  const reason = approval.reason ?? "";
  const grantRoot = approval.grantRoot ?? "";
  if (command && HIGH_RISK_COMMAND_PATTERNS.some((pattern) => pattern.test(command))) return true;
  if (command && SENSITIVE_PATH_PATTERN.test(command)) return true;
  if (grantRoot && SENSITIVE_PATH_PATTERN.test(grantRoot)) return true;
  if (reason && HIGH_RISK_COMMAND_PATTERNS.some((pattern) => pattern.test(reason))) return true;
  return false;
}

export function shouldAutoApprove(policy: ApprovalAutomationPolicy, approval: RiskClassifiedApproval): boolean {
  if (isHighRiskApproval(approval)) return false;
  return policy.autoApproves(approval.agentId);
}
