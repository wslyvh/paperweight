import { getSyncState } from "../services/sync";
import { getSyncStatus, isAnalysisQueued } from "../sync-manager";
import { getActiveEmail } from "../credentials";
import { unwrapped } from "../services/unwrapped";
import { handle } from "./access";
import { IPC } from "@shared/ipc";
import { getDashboardStats, getDashboardTrend, getImpactStats, getRiskCounts, getActivityLog } from "../services/stats";

export function registerStatsHandlers(): void {
  handle(IPC.getUnwrapped, (_event, email: string) => {
    if (!email || email !== getActiveEmail()) return null;
    const status = getSyncStatus(email);
    if (status.running && status.phase === "historical") return "syncing";
    if (!getSyncState().historical_done) {
      if (status.running && !status.error) return "syncing";
      throw new Error("First sync required");
    }
    if (status.analysisPending) {
      if (status.running || isAnalysisQueued(email)) return "syncing";
      throw new Error("Analysis required");
    }
    return unwrapped();
  });
  handle(IPC.getDashboardStats, () => getDashboardStats());

  handle(IPC.getDashboardTrend, () => getDashboardTrend(90));

  handle(IPC.getImpactStats, () => getImpactStats());

  handle(IPC.getRiskCounts, () => getRiskCounts());

  handle(IPC.getActivityLog, (_e, limit: number, offset: number) =>
    getActivityLog(limit, offset)
  );
}
