import type { StorageState } from "./secureStorage";
import type {
  AccountAuthIntent,
  AccountInfo,
  AccountSummary,
  ActionType,
  ActivityEntry,
  CreateGdprCaseInput,
  GdprCase,
  GdprCaseDetail,
  GdprCaseEventInput,
  GdprCaseStatus,
  GdprCaseSummary,
  GdprCaseReplies,
  GdprRequestType,
  DashboardStats,
  ChartTrend,
  EmailConnection,
  ImapConfig,
  ImpactStats,
  LicenseStatus,
  PrivacyRequestResult,
  CaseMessageResult,
  Message,
  MessageDetail,
  MessageType,
  McpSetup,
  PiiCompanyOrder,
  PiiOverview,
  PiiRevealedValue,
  PiiValueCompany,
  RiskCounts,
  ServerConfig,
  Settings,
  SettingsUpdate,
  StorageBreakdown,
  SupportInfo,
  SyncStatus,
  UnsubscribeEntry,
  UserProfile,
  Vendor,
  VendorDetail,
  VendorPiiSummary,
  VendorQuery,
  WhitelistEntry,
} from "./types";

export const IPC = {
  getLastUpdateInfo: "get-last-update-info",
  getConnectionStatus: "get-connection-status",
  initializeStorage: "initialize-storage",
  startGmailAuth: "start-gmail-auth",
  startMicrosoftAuth: "start-microsoft-auth",
  saveImapConfig: "save-imap-config",
  updateServerConfig: "update-server-config",
  getAccountInfo: "get-account-info",
  startSync: "start-sync",
  getSyncStatus: "get-sync-status",
  getUnwrapped: "get-unwrapped",
  getDashboardStats: "get-dashboard-stats",
  getDashboardTrend: "get-dashboard-trend",
  queryVendors: "query-vendors",
  getSettings: "get-settings",
  saveSettings: "save-settings",
  getMcpSetup: "get-mcp-setup",
  resyncData: "resync-data",
  wipeData: "wipe-data",
  noAccountsRemaining: "no-accounts-remaining",
  openExternal: "open-external",
  authUrl: "auth-url",
  cancelAuth: "cancel-auth",
  syncProgress: "sync-progress",
  markVendorUnsubscribed: "mark-vendor-unsubscribed",
  markListUnsubscribed: "mark-list-unsubscribed",
  markVendorReviewed: "mark-vendor-reviewed",
  setVendorAccountEmail: "set-vendor-account-email",
  addWhitelistEntry: "add-whitelist-entry",
  removeWhitelistEntry: "remove-whitelist-entry",
  getWhitelistEntries: "get-whitelist-entries",
  getVendorMessages: "get-vendor-messages",
  getMessageDetail: "get-message-detail",
  trashMessage: "trash-message",
  markMessageAsSpam: "mark-message-as-spam",
  markMessageAsRead: "mark-message-as-read",
  getEmailConnection: "get-email-connection",
  activateLicense: "activate-license",
  getLicenseStatus: "get-license-status",
  deactivateLicense: "deactivate-license",
  getSupportInfo: "get-support-info",
  getStorageBreakdown: "get-storage-breakdown",
  readLogFile: "read-log-file",
  getVendorDetail: "get-vendor-detail",
  getAllUnsubscribeMethods: "get-all-unsubscribe-methods",
  executeRfc8058: "execute-rfc8058",
  trashVendorMessages: "trash-vendor-messages",
  reportSpamVendor: "report-spam-vendor",
  getImpactStats: "get-impact-stats",
  getRiskCounts: "get-risk-counts",
  getActivityLog: "get-activity-log",
  listAccounts: "list-accounts",
  addAccount: "add-account",
  switchAccount: "switch-account",
  openUnsubscribeUrl: "open-unsubscribe-url",
  removeAccount: "remove-account",
  accountSwitched: "account-switched",
  updateDownloaded: "update-downloaded",
  installUpdate: "install-update",
  sendEmail: "send-email",
  sendPrivacyRequest: "send-privacy-request",
  sendCaseMessage: "send-case-message",
  createGdprCase: "create-gdpr-case",
  getGdprCase: "get-gdpr-case",
  queryGdprCases: "query-gdpr-cases",
  closeGdprCase: "close-gdpr-case",
  reopenGdprCase: "reopen-gdpr-case",
  escalateGdprCase: "escalate-gdpr-case",
  addGdprCaseEvent: "add-gdpr-case-event",
  getGdprCaseReplies: "get-gdpr-case-replies",
  linkGdprCaseMessage: "link-gdpr-case-message",
  unlinkGdprCaseMessage: "unlink-gdpr-case-message",
  markGdprCaseViewed: "mark-gdpr-case-viewed",
  getUnseenCaseReplyCount: "get-unseen-case-reply-count",
  getVendorPiiSummary: "get-vendor-pii-summary",
  getPiiOverview: "get-pii-overview",
  getPiiValueCompanies: "get-pii-value-companies",
  revealVendorPiiValues: "reveal-vendor-pii-values",
  revealPiiValues: "reveal-pii-values",
  confirmPiiFinding: "confirm-pii-finding",
  suppressPiiFinding: "suppress-pii-finding",
  getUserProfile: "get-user-profile",
  saveUserProfile: "save-user-profile",
} as const;

export interface UpdateInfo {
  latest: string;
  current: string;
  isMajor: boolean;
}

export interface ElectronAPI {
  readonly platform: string;
  getLastUpdateInfo: () => Promise<UpdateInfo | null>;
  getConnectionStatus: () => Promise<boolean>;
  initializeStorage: () => Promise<StorageState>;
  startGmailAuth: (
    intent: AccountAuthIntent,
    openInBrowser?: boolean,
  ) => Promise<{ success: boolean; error?: string }>;
  startMicrosoftAuth: (
    intent: AccountAuthIntent,
    openInBrowser?: boolean,
  ) => Promise<{ success: boolean; error?: string }>;
  saveImapConfig: (
    intent: AccountAuthIntent,
    config: ImapConfig,
  ) => Promise<{ success: boolean; error?: string }>;
  updateServerConfig: (
    server: ServerConfig & { smtp: NonNullable<ServerConfig["smtp"]> },
  ) => Promise<{ success: boolean; error?: string }>;
  getAccountInfo: () => Promise<AccountInfo>;
  startSync: () => Promise<void>;
  getSyncStatus: () => Promise<SyncStatus>;
  getUnwrapped: (email: string) => Promise<Unwrapped | "syncing" | null>;
  getDashboardStats: () => Promise<DashboardStats>;
  getDashboardTrend: () => Promise<ChartTrend>;
  queryVendors: (query: VendorQuery) => Promise<{ vendors: Vendor[]; total: number }>;
  getSettings: () => Settings;
  saveSettings: (settings: SettingsUpdate) => Promise<void>;
  getMcpSetup: () => Promise<McpSetup>;
  resyncData: () => Promise<void>;
  wipeData: () => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  cancelAuth: () => Promise<boolean>;
  onAuthUrl: (callback: (url: string) => void) => () => void;
  onSyncProgress: (callback: (status: SyncStatus) => void) => () => void;
  markVendorUnsubscribed: (vendorId: number) => Promise<void>;
  markListUnsubscribed: (vendorId: number, url: string) => Promise<void>;
  markVendorReviewed: (vendorId: number, reviewed?: boolean) => Promise<void>;
  setVendorAccountEmail: (vendorId: number, email: string) => Promise<void>;
  addWhitelistEntry: (value: string) => Promise<void>;
  removeWhitelistEntry: (value: string) => Promise<void>;
  getWhitelistEntries: () => Promise<WhitelistEntry[]>;
  getVendorMessages: (vendorId: number, limit: number) => Promise<Message[]>;
  getMessageDetail: (messageId: string) => Promise<MessageDetail | undefined>;
  trashMessage: (messageId: string) => Promise<void>;
  markMessageAsSpam: (messageId: string) => Promise<void>;
  markMessageAsRead: (messageId: string, isRead: boolean) => Promise<void>;
  getEmailConnection: () => Promise<EmailConnection | null>;
  activateLicense: (key: string) => Promise<LicenseStatus>;
  getLicenseStatus: () => Promise<LicenseStatus>;
  deactivateLicense: () => Promise<void>;
  getSupportInfo: () => Promise<SupportInfo>;
  getStorageBreakdown: () => Promise<StorageBreakdown>;
  readLogFile: () => Promise<string>;
  getVendorDetail: (groupKey: string) => Promise<VendorDetail>;
  getAllUnsubscribeMethods: (vendorId: number) => Promise<UnsubscribeEntry[]>;
  executeRfc8058: (url: string) => Promise<{ success: boolean; error?: string }>;
  trashVendorMessages: (vendorId: number, types?: MessageType[]) => Promise<{ success: boolean; error?: string }>;
  reportSpamVendor: (vendorId: number) => Promise<{ success: boolean; error?: string }>;
  getImpactStats: () => Promise<ImpactStats>;
  getRiskCounts: () => Promise<RiskCounts>;
  getActivityLog: (limit: number, offset: number) => Promise<{ entries: ActivityEntry[]; total: number }>;
  listAccounts: () => AccountSummary[];
  addAccount: () => Promise<{ blocked: true; reason: "license_required" } | null>;
  switchAccount: (email: string) => Promise<void>;
  openUnsubscribeUrl: (url: string) => Promise<void>;
  removeAccount: (email: string) => Promise<void>;
  onAccountSwitched: (callback: (email: string) => void) => () => void;
  onNoAccountsRemaining: (callback: () => void) => () => void;
  onUpdateDownloaded: (callback: (info: UpdateInfo) => void) => () => void;
  installUpdate: () => Promise<void>;
  sendEmail: (
    to: string,
    subject: string,
    body: string,
    inReplyTo?: string,
  ) => Promise<{ success: boolean; error?: string; messageId?: string }>;
  sendPrivacyRequest: (
    vendorId: number,
    companyKey: string,
    requestType: GdprRequestType,
    recipientOverride?: string,
    accountIdentifier?: string,
    languageOverride?: string,
    sentMessageId?: string,
    recordOnly?: boolean,
  ) => Promise<PrivacyRequestResult>;
  sendCaseMessage: (
    caseId: number,
    action: "reminder" | "followup",
    recordOnly?: boolean,
    sentMessageId?: string,
  ) => Promise<CaseMessageResult>;
  createGdprCase: (input: CreateGdprCaseInput) => Promise<GdprCase>;
  getGdprCase: (id: number) => Promise<GdprCaseDetail | undefined>;
  queryGdprCases: (filter?: { status?: GdprCaseStatus; vendorId?: number }) => Promise<GdprCaseSummary[]>;
  closeGdprCase: (id: number) => Promise<void>;
  reopenGdprCase: (id: number) => Promise<void>;
  escalateGdprCase: (id: number) => Promise<void>;
  addGdprCaseEvent: (caseId: number, actionType: ActionType, details?: GdprCaseEventInput) => Promise<void>;
  getGdprCaseReplies: (caseId: number) => Promise<GdprCaseReplies>;
  linkGdprCaseMessage: (caseId: number, messageId: string) => Promise<void>;
  unlinkGdprCaseMessage: (caseId: number, messageId: string) => Promise<void>;
  markGdprCaseViewed: (caseId: number) => Promise<void>;
  getUnseenCaseReplyCount: () => Promise<number>;
  getVendorPiiSummary: (vendorId: number) => Promise<VendorPiiSummary>;
  /** Every active and `Not mine` value found across all companies, partitioned
   *  after one mailbox-wide scan. */
  getPiiOverview: () => Promise<PiiOverview>;
  /** The companies holding one value (top 5), ordered by their last contact.
   *  Takes the row's opaque ref and returns company names and dates only. */
  getPiiValueCompanies: (
    ref: number,
    order?: PiiCompanyOrder,
  ) => Promise<PiiValueCompany[]>;
  /** The two channels that carry full values, and only on an explicit reveal:
   *  a masked row can't be judged "mine or not". Keyed by the same opaque refs
   *  the list handed out. The renderer keeps the result in memory only. */
  revealVendorPiiValues: (vendorId: number) => Promise<PiiRevealedValue[]>;
  revealPiiValues: () => Promise<PiiRevealedValue[]>;
  /** `It's mine`. Resolves the opaque ref, adds the normalized value to the
   *  global profile, clears a conflicting suppression, and returns nothing. */
  confirmPiiFinding: (ref: number) => Promise<void>;
  /** `Not mine`. `ref` is the opaque handle from a PiiValue — the main
   *  process resolves it to the value it hides and returns nothing. */
  suppressPiiFinding: (ref: number) => Promise<void>;
  getUserProfile: () => Promise<UserProfile>;
  /** Persists a whole profile snapshot. The mutation returns no personal data. */
  saveUserProfile: (profile: UserProfile) => Promise<void>;
}

export type { SyncStatus };

export interface Unwrapped {
  privateStory: {
    incidents?: number;
    recap: {
      companies: number;
      accounts: number;
      lists: number;
      months: number[];
      incidents?: number;
    };
    breaches: {
      count: number;
      first: { name: string; year: number };
      latest: { name: string; year: number };
      biggest: { name: string; accounts: number };
      critical?: string;
    } | null;
    details: {type:import('./types').PiiType;companies:number;matchedPhones:number}[];
    memories: string[];
    birthday: number;
    firsts: {name:string;year:number;label:string}[];
    years: {year:number;count:number}[];
    longest: {name:string;year:number}|null;
    singles:number;
    comeback:{name:string;gap:number}|null;
    top: {name:string;count:number}|null;
  };
  first: number;
  emails: number;
  companies: number;
  accounts: number;
  lists: number;
  yearMail: number;
  cleaned: number;
  unsub: number;
  relics: number;
  purchase: number;
  social: number;
}
