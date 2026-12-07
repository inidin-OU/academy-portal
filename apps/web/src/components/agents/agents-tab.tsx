"use client";

import type { AccountInfo } from "@academy/contracts";
import { AccessTokens, ConnectedAgents } from "@/components/access-tokens";
import { AgentSkills } from "@/components/agents/agent-skills";
import { AgentRuleNotice, useMyAgentRule } from "@/components/agents/agent-rule";

/**
 * My account → My AI agents: connected agents, the skills for one's assistant, access tokens, and a notice
 * when the person's organisation lets agents only read or switched them off (ADR 0503).
 */
export function AgentsTab({ token, account }: { token: string; account: AccountInfo | null }) {
  const rule = useMyAgentRule();
  return (
    <div className="space-y-6">
      <AgentRuleNotice rule={rule} where="account" />
      <ConnectedAgents token={token} agentsOff={rule?.rule === "off"} />
      <AgentSkills token={token} />
      <AccessTokens
        token={token}
        account={account}
        agentsOff={rule?.rule === "off" ? rule.organisation : null}
        agentsReadOnly={rule?.rule === "read_only" ? rule.organisation : null}
      />
    </div>
  );
}
