import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { accountUpdateEffect, coexistenceErrorHint, outsideWindowPlan, parseTemplateSetting, signupOutcome, templateBody, typingBody } from "./whatsapp";
import { parseWhatsAppPayload, verifyMetaSignature, parseMessengerPayload } from "../channels";
import { waIntegrationStatus } from "./meta-privacy";

describe("Typing indicator", () => {
  it("uses Meta's read + typing body for the inbound message", () =>
    expect(typingBody("wamid.1")).toEqual({ messaging_product: "whatsapp", status: "read", message_id: "wamid.1", typing_indicator: { type: "text" } }));
});

describe("Account update events", () => {
  it("disconnects on removal/deletion/disable/ban", () => {
    for (const e of ["PARTNER_REMOVED", "ACCOUNT_DELETED", "DISABLED_UPDATE", "ACCOUNT_BANNED"]) expect(accountUpdateEffect(e)?.kind).toBe("disconnect");
  });
  it("restricts on violation/restriction, info on name update, null for unknown", () => {
    expect(accountUpdateEffect("ACCOUNT_RESTRICTION")?.kind).toBe("restrict");
    expect(accountUpdateEffect("PHONE_NUMBER_NAME_UPDATE")?.kind).toBe("info");
    expect(accountUpdateEffect("SOMETHING_NEW")).toBeNull();
  });
});

describe("24h window + templates", () => {
  it("inside window sends text", () => expect(outsideWindowPlan(true, null).action).toBe("send_text"));
  it("outside window without template fails", () => expect(outsideWindowPlan(false, null).action).toBe("fail"));
  it("outside window with valid template sends the template", () =>
    expect(outsideWindowPlan(false, { name: "follow_up", language: "ar" })).toEqual({ action: "send_template", name: "follow_up", language: "ar" }));
  it("invalid template name is rejected", () => expect(outsideWindowPlan(false, { name: "Bad Name", language: "ar" }).action).toBe("fail"));
  it("parses setting and builds body", () => {
    expect(parseTemplateSetting("follow_up:en_US")).toEqual({ name: "follow_up", language: "en_US" });
    expect(parseTemplateSetting("nope")).toBeNull();
    expect(templateBody("+20 100", "x", "ar")).toMatchObject({ to: "20100", type: "template", template: { name: "x", language: { code: "ar" } } });
  });
});

describe("Embedded Signup outcome", () => {
  it("success (cloud api) and coexistence", () => {
    expect(signupOutcome("c", { event: "FINISH", phone_number_id: "1", waba_id: "2" })).toEqual({ ok: true, coexistence: false });
    expect(signupOutcome("c", { event: "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING", phone_number_id: "1", waba_id: "2" })).toEqual({ ok: true, coexistence: true });
  });
  it("cancel / error / missing code / missing number", () => {
    expect(signupOutcome(null, { event: "CANCEL", current_step: "PHONE_NUMBER_SETUP" })).toMatchObject({ ok: false });
    expect(signupOutcome("c", { event: "ERROR", error_message: "denied" })).toEqual({ ok: false, message: "رفضت Meta الربط: denied" });
    expect(signupOutcome(null, {}).ok).toBe(false);
    expect(signupOutcome("c", { event: "FINISH" }).ok).toBe(false);
  });
  it("ineligible coexistence gives the official alternative", () => expect(coexistenceErrorHint("(#2388103) not eligible")).toContain("Cloud API"));
});

describe("Webhook security + dedupe (WhatsApp)", () => {
  const raw = JSON.stringify({ entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "9" }, messages: [{ from: "201", id: "w1", type: "text", text: { body: "hi" } }] } }] }] });
  const sig = "sha256=" + createHmac("sha256", "app-secret").update(raw).digest("hex");
  it("accepts Meta signature, rejects forged", async () => {
    expect(await verifyMetaSignature(raw, sig, "app-secret")).toBe(true);
    expect(await verifyMetaSignature(raw, "sha256=" + "0".repeat(64), "app-secret")).toBe(false);
  });
  it("same event parsed twice yields same message id (dedupe key)", () => {
    expect(parseWhatsAppPayload(JSON.parse(raw)).messages[0]!.externalId).toBe(parseWhatsAppPayload(JSON.parse(raw)).messages[0]!.externalId);
  });
  it("routes by the receiving phone_number_id (per-business isolation)", () =>
    expect(parseWhatsAppPayload(JSON.parse(raw)).messages[0]!.accountId).toBe("9"));
  it("Messenger parsing unaffected", () => expect(parseMessengerPayload({ object: "page", entry: [{ id: "P", messaging: [{ sender: { id: "U" }, recipient: { id: "P" }, message: { mid: "m", text: "x" } }] }] }).messages).toHaveLength(1));
});

describe("Integration status honesty", () => {
  const ok = { appId: true, appSecret: true, verifyToken: true, configId: true, baseUrl: true, encReady: true, selfTestOk: true, recentRealEvent: true, activeConnections: 1 };
  it("working only with real events", () => {
    expect(waIntegrationStatus(ok).state).toBe("working");
    expect(waIntegrationStatus({ ...ok, recentRealEvent: false }).state).toBe("ready_to_test");
    expect(waIntegrationStatus({ ...ok, selfTestOk: false }).state).toBe("needs_external");
    expect(waIntegrationStatus({ ...ok, configId: false }).state).toBe("incomplete");
  });
});
