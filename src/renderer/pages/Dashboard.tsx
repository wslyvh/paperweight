import { UnwrapButton } from "../features/unwrapped/UnwrapButton";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import type {
  AccountInfo,
  ChartTrend,
  DashboardStats,
  GdprCaseSummary,
} from "@shared/types";
import { useLicense, useOpenProUpgrade } from "../context/LicenseContext";
import TrendChartCard from "../components/TrendChartCard";
import ImpactBlock from "../components/ImpactBlock";
import { AlertTriangle, ArrowRight, ChevronRight, Contact, FolderClosed, Inbox, Mail } from "lucide-react";

export default function Dashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState<DashboardStats>({
    totalMessages: 0,
    uniqueVendors: 0,
    mailingListCount: 0,
    breachedCount: 0,
    mailingListsActioned: 0,
    activeSubscriptions: 0,
    reviewedVendors: 0,
    highRiskUnreviewed: 0,
  });
  const [trend, setTrend] = useState<ChartTrend>({
    labels: [],
    series: [],
    markers: [],
  });
  const license = useLicense();
  const openProUpgrade = useOpenProUpgrade();
  const [loading, setLoading] = useState(true);
  const [impactKey] = useState(0);
  const [account, setAccount] = useState<AccountInfo>();
  const [dueCases, setDueCases] = useState<GdprCaseSummary[]>([]);
  const [activeCasesCount, setActiveCasesCount] = useState(0);

  const fetchData = async (silent = false): Promise<void> => {
    if (!silent) setLoading(true);
    const [statsData, trendData, accountData, activeCases] = await Promise.all([
      window.api.getDashboardStats(),
      window.api.getDashboardTrend(),
      window.api.getAccountInfo(),
      window.api.queryGdprCases({ status: "active" }),
    ]);
    setStats(statsData);
    setTrend(trendData);
    setAccount(accountData);
    setActiveCasesCount(activeCases.length);
    setDueCases(activeCases.filter((c) => c.nextAction || c.deliveryFailed));
    setLoading(false);
  };

  useEffect(() => {
    fetchData();
  }, []);

  const needsSmtpSetup =
    account?.providerType === "imap" && account.server && !account.server.smtp;


  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <span className="loading loading-spinner loading-lg"></span>
      </div>
    );
  }

  const hasActionItems =
    stats.breachedCount > 0 ||
    stats.activeSubscriptions > 0 ||
    stats.highRiskUnreviewed > 0 ||
    dueCases.length > 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        {account?.email && <UnwrapButton email={account.email} />}
      </div>

      {!license.active && (
        <div
          className="flex items-center justify-between p-4 bg-primary/10 border border-primary/20 rounded-box cursor-pointer hover:bg-primary/15 transition-colors"
          onClick={openProUpgrade}
        >
          <div>
            <p className="font-semibold text-base-content">
              Upgrade to Pro
            </p>
            <p className="text-sm text-base-content/60">
              Clean up what you've found. Unsubscribe, remove unwanted mail, send privacy requests, use multiple accounts, and connect MCP agents.
            </p>
          </div>
          <ArrowRight
            className="w-5 h-5 text-primary shrink-0"
            aria-hidden="true"
          />
        </div>
      )}

      {needsSmtpSetup && (
        <div
          className="flex items-center justify-between p-4 bg-warning/10 border border-warning/20 rounded-box cursor-pointer hover:bg-warning/15 transition-colors"
          onClick={() =>
            navigate("/settings", { state: { openServerSettings: true } })
          }
        >
          <div className="flex items-center gap-3 min-w-0">
            <AlertTriangle
              className="w-5 h-5 text-warning shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="font-semibold text-base-content">
                Finish setting up your account
              </p>
              <p className="text-sm text-base-content/60">
                Add your outgoing (SMTP) server to enable sending from this account.
              </p>
            </div>
          </div>
          <ArrowRight
            className="w-5 h-5 text-warning shrink-0"
            aria-hidden="true"
          />
        </div>
      )}

      {/* Stat tiles — 2×2 at min window (800), 4 across from lg */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          className="stat border-none bg-base-200 rounded-box cursor-pointer hover:bg-base-300 transition-colors flex flex-col justify-between"
          onClick={() => navigate("/dashboard")}
        >
          <div className="flex items-center justify-between mb-1">
            <div className="font-semibold text-base text-base-content">
              Emails
            </div>
            <Inbox className="w-5 h-5 text-info" aria-hidden="true" />
          </div>
          <div className="stat-value text-info">
            {stats.totalMessages.toLocaleString()}
          </div>
          <p className="text-base-content/50 text-xs mt-1">&nbsp;</p>
        </div>

        <div
          className="stat border-none bg-base-200 rounded-box cursor-pointer hover:bg-base-300 transition-colors flex flex-col justify-between"
          onClick={() => navigate("/mail")}
        >
          <div className="flex items-center justify-between mb-1">
            <div className="font-semibold text-base text-base-content">
              Lists
            </div>
            <Mail className="w-5 h-5 text-primary" aria-hidden="true" />
          </div>
          <div className="stat-value text-primary">
            {stats.mailingListCount.toLocaleString()}
          </div>
          <p className="text-base-content/50 text-xs mt-1">
            {stats.mailingListsActioned.toLocaleString()} actioned · {stats.activeSubscriptions.toLocaleString()} priorities
          </p>
        </div>

        <div
          className="stat border-none bg-base-200 rounded-box cursor-pointer hover:bg-base-300 transition-colors flex flex-col justify-between"
          onClick={() => navigate("/accounts")}
        >
          <div className="flex items-center justify-between mb-1">
            <div className="font-semibold text-base text-base-content">
              Accounts
            </div>
            <Contact className="w-5 h-5 text-secondary" aria-hidden="true" />
          </div>
          <div className="stat-value text-secondary">
            {stats.uniqueVendors.toLocaleString()}
          </div>
          <p className="text-base-content/50 text-xs mt-1">
            {stats.reviewedVendors.toLocaleString()} reviewed · {stats.highRiskUnreviewed.toLocaleString()} high risk
          </p>
        </div>

        <div
          className="stat border-none bg-base-200 rounded-box cursor-pointer hover:bg-base-300 transition-colors flex flex-col justify-between"
          onClick={() => navigate("/cases")}
        >
          <div className="flex items-center justify-between mb-1">
            <div className="font-semibold text-base text-base-content">
              Cases
            </div>
            <FolderClosed className="w-5 h-5 text-case" aria-hidden="true" />
          </div>
          <div className="stat-value text-case">
            {activeCasesCount.toLocaleString()}
          </div>
          <p className="text-base-content/50 text-xs mt-1">
            {dueCases.length > 0
              ? `${dueCases.length.toLocaleString()} need${dueCases.length !== 1 ? "" : "s"} attention`
              : " "}
          </p>
        </div>
      </div>

      <ImpactBlock refreshKey={impactKey} />

      {/* Action Items */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Actions</h2>
          <button
            className="text-sm text-base-content/50 hover:text-base-content/80 transition-colors"
            onClick={() => navigate("/activity")}
          >
            View activity log →
          </button>
        </div>

        {hasActionItems ? (
          <div className="space-y-2">
            {dueCases.length > 0 && (
              <div
                className="flex items-center justify-between p-3 bg-base-200 rounded-lg border-l-4 border-case cursor-pointer hover:bg-base-300 transition-colors"
                onClick={() => navigate("/cases", { state: { filter: "needs_attention" } })}
              >
                <span>
                  {dueCases.length} data {dueCases.length !== 1 ? "requests need" : "request needs"} your attention
                </span>
                <ChevronRight className="w-5 h-5 text-base-content/50" aria-hidden="true" />
              </div>
            )}

            {stats.breachedCount > 0 && (
              <div
                className="flex items-center justify-between p-3 bg-base-200 rounded-lg border-l-4 border-error cursor-pointer hover:bg-base-300 transition-colors"
                onClick={() =>
                  navigate("/accounts", { state: { preset: "breached" } })
                }
              >
                <span>
                  {stats.breachedCount} account
                  {stats.breachedCount !== 1 ? "s are" : " is"} on a known data breach list
                </span>
                <ChevronRight
                  className="w-5 h-5 text-base-content/50"
                  aria-hidden="true"
                />
              </div>
            )}

            {stats.activeSubscriptions > 0 && (
              <div
                className="flex items-center justify-between p-3 bg-base-200 rounded-lg border-l-4 border-primary cursor-pointer hover:bg-base-300 transition-colors"
                onClick={() => navigate("/mail", { state: { preset: "priorities" } })}
              >
                <span>
                  {stats.activeSubscriptions} active mailing list
                  {stats.activeSubscriptions !== 1 ? "s" : ""} to unsubscribe
                </span>
                <ChevronRight
                  className="w-5 h-5 text-base-content/50"
                  aria-hidden="true"
                />
              </div>
            )}

            {stats.highRiskUnreviewed > 0 && (
              <div
                className="flex items-center justify-between p-3 bg-base-200 rounded-lg border-l-4 border-secondary cursor-pointer hover:bg-base-300 transition-colors"
                onClick={() =>
                  navigate("/accounts", { state: { preset: "highrisk" } })
                }
              >
                <span>
                  {stats.highRiskUnreviewed} high risk account
                  {stats.highRiskUnreviewed !== 1 ? "s" : ""} to review
                </span>
                <ChevronRight
                  className="w-5 h-5 text-base-content/50"
                  aria-hidden="true"
                />
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 bg-base-200 rounded-lg text-center text-base-content/60">
            You're all caught up
          </div>
        )}
      </div>

      {/* Trend chart */}
      <TrendChartCard
        trend={trend}
        title="Daily emails"
        description="Total emails received over time"
        trendDirection="down"
      />
    </div>
  );
}
