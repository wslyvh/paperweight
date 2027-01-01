import { markProfileAnalysisStale } from "../sync-manager";
import * as pii from "./pii";
import * as profile from "./profile";

// Keep sync-manager out of the services it reads through analysis and vendors.
function withProfileInvalidation<T>(write: (input: T) => boolean) {
  return (input: T) => {
    const changed = write(input);
    if (changed) markProfileAnalysisStale();
    return changed;
  };
}

export const saveUserProfile = withProfileInvalidation(profile.saveUserProfile);
export const updateUserProfile = withProfileInvalidation(profile.updateUserProfile);
export const confirmPiiFinding = withProfileInvalidation(pii.confirmPiiFinding);