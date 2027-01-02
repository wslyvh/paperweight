import { contextBridge, ipcRenderer } from "electron";
import { IPC } from "@shared/ipc";
import type { ElectronAPI, SyncStatus, UpdateInfo } from "@shared/ipc";

export type { ElectronAPI } from "@shared/ipc";

const api: ElectronAPI = {
  platform: process.platform,
  getLastUpdateInfo: () => ipcRenderer.invoke(IPC.getLastUpdateInfo),

  getConnectionStatus: () => ipcRenderer.invoke(IPC.getConnectionStatus),
  initializeStorage: () => ipcRenderer.invoke(IPC.initializeStorage),

  startGmailAuth: (intent, openInBrowser) =>
    ipcRenderer.invoke(IPC.startGmailAuth, intent, openInBrowser),

  startMicrosoftAuth: (intent, openInBrowser) =>
    ipcRenderer.invoke(IPC.startMicrosoftAuth, intent, openInBrowser),

  saveImapConfig: (intent, config) =>
    ipcRenderer.invoke(IPC.saveImapConfig, intent, config),

  updateServerConfig: (server) =>
    ipcRenderer.invoke(IPC.updateServerConfig, server),

  getAccountInfo: () => ipcRenderer.invoke(IPC.getAccountInfo),

  startSync: () => ipcRenderer.invoke(IPC.startSync),

  getSyncStatus: () => ipcRenderer.invoke(IPC.getSyncStatus),

  getUnwrapped: (email: string) => ipcRenderer.invoke(IPC.getUnwrapped, email),
  getDashboardStats: () => ipcRenderer.invoke(IPC.getDashboardStats),

  getDashboardTrend: () => ipcRenderer.invoke(IPC.getDashboardTrend),

  queryVendors: (query) => ipcRenderer.invoke(IPC.queryVendors, query),

  getSettings: () => ipcRenderer.sendSync(IPC.getSettings),

  saveSettings: (settings) => ipcRenderer.invoke(IPC.saveSettings, settings),

  getMcpSetup: () => ipcRenderer.invoke(IPC.getMcpSetup),

  resyncData: () => ipcRenderer.invoke(IPC.resyncData),

  wipeData: () => ipcRenderer.invoke(IPC.wipeData),

  openExternal: (url) => ipcRenderer.invoke(IPC.openExternal, url),

  cancelAuth: () => ipcRenderer.invoke(IPC.cancelAuth),

  onAuthUrl: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, url: string): void => {
      callback(url);
    };
    ipcRenderer.on(IPC.authUrl, handler);
    return () => ipcRenderer.removeListener(IPC.authUrl, handler);
  },

  onSyncProgress: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      status: SyncStatus
    ): void => {
      callback(status);
    };
    ipcRenderer.on(IPC.syncProgress, handler);
    return () => ipcRenderer.removeListener(IPC.syncProgress, handler);
  },

  markListUnsubscribed: (vendorId, url) =>
    ipcRenderer.invoke(IPC.markListUnsubscribed, vendorId, url),

  markVendorReviewed: (vendorId, reviewed) =>
    ipcRenderer.invoke(IPC.markVendorReviewed, vendorId, reviewed),

  setVendorAccountEmail: (vendorId, email) =>
    ipcRenderer.invoke(IPC.setVendorAccountEmail, vendorId, email),

  addWhitelistEntry: (value) =>
    ipcRenderer.invoke(IPC.addWhitelistEntry, value),

  removeWhitelistEntry: (value) =>
    ipcRenderer.invoke(IPC.removeWhitelistEntry, value),

  getWhitelistEntries: () => ipcRenderer.invoke(IPC.getWhitelistEntries),

  getVendorMessages: (vendorId, limit) =>
    ipcRenderer.invoke(IPC.getVendorMessages, vendorId, limit),

  getMessageDetail: (messageId) =>
    ipcRenderer.invoke(IPC.getMessageDetail, messageId),

  getEmailConnection: () => ipcRenderer.invoke(IPC.getEmailConnection),

  getEmailFolders: () => ipcRenderer.invoke(IPC.getEmailFolders),

  activateLicense: (key) => ipcRenderer.invoke(IPC.activateLicense, key),

  getLicenseStatus: () => ipcRenderer.invoke(IPC.getLicenseStatus),

  deactivateLicense: () => ipcRenderer.invoke(IPC.deactivateLicense),

  getSupportInfo: () => ipcRenderer.invoke(IPC.getSupportInfo),
  getStorageBreakdown: () => ipcRenderer.invoke(IPC.getStorageBreakdown),

  readLogFile: () => ipcRenderer.invoke(IPC.readLogFile),

  getVendorDetail: (groupKey) =>
    ipcRenderer.invoke(IPC.getVendorDetail, groupKey),

  getAllUnsubscribeMethods: (vendorId) =>
    ipcRenderer.invoke(IPC.getAllUnsubscribeMethods, vendorId),

  unsubscribeVendor: (vendorId, entry) =>
    ipcRenderer.invoke(IPC.unsubscribeVendor, vendorId, entry),

  trashVendorMessages: (vendorId, types) =>
    ipcRenderer.invoke(IPC.trashVendorMessages, vendorId, types),

  reportSpamVendor: (vendorId) =>
    ipcRenderer.invoke(IPC.reportSpamVendor, vendorId),

  prepareBulkUnsubscribe: (ids, mailbox) => ipcRenderer.invoke(IPC.prepareBulkUnsubscribe, ids, mailbox),
  runBulkMail: async (ids, action, trashAlso, mailbox, targets, onProgress) => {
    const handler = (_event: Electron.IpcRendererEvent, current: number) => onProgress(current);
    ipcRenderer.on(IPC.runBulkMail, handler);
    try {
      return await ipcRenderer.invoke(IPC.runBulkMail, ids, action, trashAlso, mailbox, targets);
    } finally {
      ipcRenderer.removeListener(IPC.runBulkMail, handler);
    }
  },

  getImpactStats: () => ipcRenderer.invoke(IPC.getImpactStats),

  getActivityLog: (limit, offset) =>
    ipcRenderer.invoke(IPC.getActivityLog, limit, offset),

  listAccounts: () => ipcRenderer.sendSync(IPC.listAccounts),

  addAccount: () => ipcRenderer.invoke(IPC.addAccount),

  switchAccount: (email) => ipcRenderer.invoke(IPC.switchAccount, email),
  openUnsubscribeUrl: (url) => ipcRenderer.invoke(IPC.openUnsubscribeUrl, url),

  removeAccount: (email) => ipcRenderer.invoke(IPC.removeAccount, email),

  onAccountSwitched: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, email: string): void => {
      callback(email);
    };
    ipcRenderer.on(IPC.accountSwitched, handler);
    return () => ipcRenderer.removeListener(IPC.accountSwitched, handler);
  },

  onNoAccountsRemaining: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent): void => {
      callback();
    };
    ipcRenderer.on(IPC.noAccountsRemaining, handler);
    return () => ipcRenderer.removeListener(IPC.noAccountsRemaining, handler);
  },

  onUpdateDownloaded: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, info: UpdateInfo): void => {
      callback(info);
    };
    ipcRenderer.on(IPC.updateDownloaded, handler);
    return () => ipcRenderer.removeListener(IPC.updateDownloaded, handler);
  },

  installUpdate: () => ipcRenderer.invoke(IPC.installUpdate),

  sendEmail: (to, subject, body, inReplyTo) =>
    ipcRenderer.invoke(IPC.sendEmail, to, subject, body, inReplyTo),

  requestDefaults: (id, key, type) => ipcRenderer.invoke(IPC.requestDefaults, id, key, type),
  sendPrivacyRequest: (request, recovery) => ipcRenderer.invoke(IPC.sendPrivacyRequest, request, recovery),

  sendCaseMessage: (caseId, action, recordOnly, sentMessageId) =>
    ipcRenderer.invoke(IPC.sendCaseMessage, caseId, action, recordOnly, sentMessageId),

  createGdprCase: (input) => ipcRenderer.invoke(IPC.createGdprCase, input),

  getGdprCase: (id) => ipcRenderer.invoke(IPC.getGdprCase, id),

  queryGdprCases: (filter) => ipcRenderer.invoke(IPC.queryGdprCases, filter),

  closeGdprCase: (id, outcome) => ipcRenderer.invoke(IPC.closeGdprCase, id, outcome),

  reopenGdprCase: (id) => ipcRenderer.invoke(IPC.reopenGdprCase, id),

  escalateGdprCase: (id) => ipcRenderer.invoke(IPC.escalateGdprCase, id),

  getGdprCaseReplies: (caseId) =>
    ipcRenderer.invoke(IPC.getGdprCaseReplies, caseId),

  linkGdprCaseMessage: (caseId, messageId) =>
    ipcRenderer.invoke(IPC.linkGdprCaseMessage, caseId, messageId),

  unlinkGdprCaseMessage: (caseId, messageId) =>
    ipcRenderer.invoke(IPC.unlinkGdprCaseMessage, caseId, messageId),

  markGdprCaseViewed: (caseId) => ipcRenderer.invoke(IPC.markGdprCaseViewed, caseId),

  getUnseenCaseReplyCount: () => ipcRenderer.invoke(IPC.getUnseenCaseReplyCount),

  getVendorPiiSummary: (vendorId) =>
    ipcRenderer.invoke(IPC.getVendorPiiSummary, vendorId),

  getPiiOverview: () => ipcRenderer.invoke(IPC.getPiiOverview),

  getPiiValueCompanies: (ref, order) =>
    ipcRenderer.invoke(IPC.getPiiValueCompanies, ref, order),

  revealVendorPiiValues: (vendorId) =>
    ipcRenderer.invoke(IPC.revealVendorPiiValues, vendorId),

  revealPiiValues: () => ipcRenderer.invoke(IPC.revealPiiValues),

  confirmPiiFinding: (ref) => ipcRenderer.invoke(IPC.confirmPiiFinding, ref),

  suppressPiiFinding: (ref) => ipcRenderer.invoke(IPC.suppressPiiFinding, ref),

  getUserProfile: () => ipcRenderer.invoke(IPC.getUserProfile),

  saveUserProfile: (profile) =>
    ipcRenderer.invoke(IPC.saveUserProfile, profile),
};

contextBridge.exposeInMainWorld("api", api);
