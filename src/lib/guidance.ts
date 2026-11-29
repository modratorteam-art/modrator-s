// Shared private media uploads for guidance inputs.
import type { Scope } from "./scope";
import { uploadChatMedia } from "./media";

export const uploadGuidanceMedia = (s: Scope, file: Blob) => uploadChatMedia(s.workspaceId, `guidance/${s.system}`, file);
