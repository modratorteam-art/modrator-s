import { describe, expect, it } from "vitest";
import { healMessenger, healWhatsApp, isPlaceholderName, messengerPlaceholder, newCustomerIdentity, whatsappDisplayName, whatsappPhone } from "./identity";

describe("WhatsApp identity", () => {
  it("stores the phone in international format with a leading +", () => {
    expect(whatsappPhone("201012345678")).toBe("+201012345678");
  });
  it("puts the phone first, then the profile name", () => {
    expect(newCustomerIdentity("whatsapp", "201012345678", "أحمد علي")).toEqual({ name: "+201012345678 - أحمد علي", phone: "+201012345678" });
  });
  it("uses the phone alone when there is no profile name (never a generated label)", () => {
    expect(newCustomerIdentity("whatsapp", "201012345678", null)).toEqual({ name: "+201012345678", phone: "+201012345678" });
    expect(whatsappDisplayName("+201012345678", "  ")).toBe("+201012345678");
  });
  it("heals an old generated name", () => {
    expect(healWhatsApp({ name: "عميل WhatsApp 5678", phone: "+201012345678" }, "201012345678", "منى")).toEqual({ name: "+201012345678 - منى" });
  });
  it("heals an empty phone field", () => {
    expect(healWhatsApp({ name: "+201012345678 - منى", phone: null }, "201012345678", "منى")).toEqual({ phone: "+201012345678" });
  });
  it("puts the number in front of a name that does not start with it, keeping the name", () => {
    expect(healWhatsApp({ name: "منى VIP", phone: "+201012345678" }, "201012345678", "Mona")).toEqual({ name: "+201012345678 - منى VIP" });
  });
  it("leaves a correct record alone", () => {
    expect(healWhatsApp({ name: "+201012345678 - منى", phone: "+201012345678" }, "201012345678", "منى")).toBeNull();
  });
  it("adds the profile name once it appears for a phone-only customer", () => {
    expect(healWhatsApp({ name: "+201012345678", phone: "+201012345678" }, "201012345678", "منى")).toEqual({ name: "+201012345678 - منى" });
  });
});

describe("Messenger identity", () => {
  it("uses Meta's real name when fetched", () => {
    expect(newCustomerIdentity("messenger", "998877665544", null, "Sara Ali").name).toBe("Sara Ali");
  });
  it("falls back to a temporary label with the last 4 digits", () => {
    expect(newCustomerIdentity("messenger", "998877665544", null, null).name).toBe("عميل Messenger 5544");
    expect(messengerPlaceholder("998877665544")).toBe("عميل Messenger 5544");
  });
  it("replaces only placeholder names with a fetched name", () => {
    expect(healMessenger("عميل Messenger 5544", "Sara Ali")).toBe("Sara Ali");
    expect(healMessenger("سارة", "Sara Ali")).toBeNull();
    expect(healMessenger("عميل Messenger 5544", null)).toBeNull();
    expect(isPlaceholderName("عميل WhatsApp 1234")).toBe(true);
  });
});
