// Type-only contracts for future engines. No implementations exist yet.
import type { BusinessSystem } from "@/lib/systems";

export interface EngineScope {
  workspaceId: string;
  system: BusinessSystem;
}

export type ChannelKind = "messenger" | "whatsapp";

export interface ChannelAdapter {
  kind: ChannelKind;
  sendMessage(scope: EngineScope, conversationId: string, text: string): Promise<void>;
}

export interface IntentEngine {
  evaluate(scope: EngineScope, conversationId: string): Promise<{ intent: string; confidence: number }>;
}

export interface WorkflowEngine {
  handleEvent(scope: EngineScope, event: { type: string; payload: unknown }): Promise<void>;
}

export interface ResponseEngine {
  draftReply(scope: EngineScope, conversationId: string): Promise<{ text: string; needsHuman: boolean }>;
}

export interface UsageRecorder {
  record(scope: EngineScope, metric: string, quantity: number): Promise<void>;
}
