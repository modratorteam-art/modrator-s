// Shared private media uploads for merge-information inputs.
import type { Scope } from "./scope";
import { uploadChatMedia } from "./media";

export const uploadGuidanceMedia = (s: Scope, file: Blob) => uploadChatMedia(s.workspaceId, `guidance/${s.system}`, file);
