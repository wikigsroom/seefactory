import { settleDueAgentCommissions } from "../services/agent.service.js";

const AGENT_COMMISSION_SETTLEMENT_INTERVAL_MS = 60 * 60 * 1000;

export function startAgentCommissionSettlementWorker() {
  const run = () => {
    settleDueAgentCommissions().catch((error) => {
      console.error("[agent-commission-settlement-worker]", error);
    });
  };
  run();
  const timer = setInterval(run, AGENT_COMMISSION_SETTLEMENT_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
