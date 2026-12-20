import { STORAGE_READ_ERROR, STORAGE_SAVE_ERROR } from "../shared/secureStorage";
import { getElectron } from "./electronRuntime";
import { existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { randomBytes } from "node:crypto";

// Upgrade cleanup only: never use these plaintext values as credentials.
export function removeLegacyPlaintextFile(path: string, kind: "credentials" | "license") {
  if (!existsSync(path)) return;
  let value;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return; // Encrypted or unrecognized files must survive, even if storage is locked.
  }
  if (!value || typeof value !== "object") return;
  const recognized = kind === "license"
    ? typeof value.key === "string"
    : (value.providerType === "imap" && typeof value.imap?.password === "string")
      || (value.providerType === "gmail" && typeof value.gmail?.accessToken === "string")
      || (value.providerType === "microsoft" && typeof value.microsoft?.accessToken === "string");
  if (recognized) unlinkSync(path);
}

export class SecureStorageError extends Error {
  constructor(action: "read" | "save") {
    super(action === "save" ? STORAGE_SAVE_ERROR : STORAGE_READ_ERROR);
    this.name = "SecureStorageError";
  }
}

async function encrypt(value: unknown) {
  const { safeStorage } = getElectron();
  if (!await safeStorage.isAsyncEncryptionAvailable()) throw new SecureStorageError("save");
  return safeStorage.encryptStringAsync(JSON.stringify(value));
}

export async function writeSecureFile(path: string, value: unknown) {
  try {
    // Encrypt before opening the file: unavailable encryption must preserve it.
    const encrypted = await encrypt(value);
    writeFileSync(path, encrypted, { mode: 0o600 });
  } catch {
    // Never expose a provider error that might include the plaintext input.
    throw new SecureStorageError("save");
  }
}

/** Storage works, but this file can't be decrypted, e.g. it was saved with a key the OS no longer provides. */
export class UnreadableSecureFileError extends SecureStorageError {
  constructor() {
    super("read");
    this.name = "UnreadableSecureFileError";
  }
}

/** Whether OS secure storage can complete an encrypt/decrypt round trip right now. */
export async function secureStorageWorks(): Promise<boolean> {
  try {
    const { safeStorage } = getElectron();
    if (!await safeStorage.isAsyncEncryptionAvailable()) return false;
    const probe = randomBytes(16).toString("hex");
    const { result } = await safeStorage.decryptStringAsync(await safeStorage.encryptStringAsync(probe));
    return result === probe;
  } catch {
    return false;
  }
}

async function decryptJson<T>(data: Buffer): Promise<{ value: T; shouldReEncrypt: boolean }> {
  const { safeStorage } = getElectron();
  const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(data);
  return { value: JSON.parse(result) as T, shouldReEncrypt };
}

export async function readSecureFile<T>(path: string): Promise<T | undefined> {
  if (!existsSync(path)) return undefined;
  try {
    const { safeStorage } = getElectron();
    if (!await safeStorage.isAsyncEncryptionAvailable()) throw new SecureStorageError("read");
    const data = readFileSync(path);
    let decrypted: { value: T; shouldReEncrypt: boolean };
    try {
      decrypted = await decryptJson<T>(data);
    } catch {
      // Only working storage proves that the file itself is the problem.
      if (!await secureStorageWorks()) throw new SecureStorageError("read");
      // Storage works now: a second attempt rules out a brief failure.
      decrypted = await decryptJson<T>(data).catch(() => { throw new UnreadableSecureFileError(); });
    }
    const { value, shouldReEncrypt } = decrypted;
    if (shouldReEncrypt) {
      const encrypted = await encrypt(value);
      // A delete or newer save may have completed while encryption was pending.
      // Keep the comparison and write synchronous, with no await between them.
      if (existsSync(path) && readFileSync(path).equals(data)) {
        writeFileSync(path, encrypted, { mode: 0o600 });
      }
    }
    return value;
  } catch (error) {
    if (error instanceof UnreadableSecureFileError) throw error;
    throw new SecureStorageError("read");
  }
}
