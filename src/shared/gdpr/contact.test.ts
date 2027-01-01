import { matchesVendorDomain, pickGdprContactEmail, validRecipient } from "./contact";
import { buildRequestEmail } from "./templates";

it("compares recipients using the same account identity as incoming mail", () => {
  expect(matchesVendorDomain("privacy@mail.example.com", "example.com")).toBe(true);
  expect(matchesVendorDomain("writer@substack.com", "writer.substack.com")).toBe(true);
  expect(matchesVendorDomain("other@substack.com", "writer.substack.com")).toBe(false);
  expect(matchesVendorDomain("help@other.shop.zendesk.com", "shop.zendesk.com")).toBe(false);
});

it.each(["co.id", "github.io"])("does not trust an old %s group even with a catalogue match", domain => {
  const email = `privacy@beta.${domain}`;
  expect(matchesVendorDomain(email, domain)).toBe(false);
  expect(matchesVendorDomain(`privacy@${domain}`, domain)).toBe(false);
  expect(pickGdprContactEmail({ slug: "beta", name: "Beta", email }, domain, [])).toBeUndefined();
  expect(matchesVendorDomain(email, `beta.${domain}`)).toBe(true);
});

it("prefers the catalogue, then matching privacy or general contacts without guessing", () => {
  const senders = ["no-reply", "orders", "info", "dpo"].map(local => ({
    sender_email: `${local}@example.test`, message_count: 1,
  }));
  expect(pickGdprContactEmail({ slug: "shop", name: "Shop", email: "office@example.test",
    webform: "https://example.test/form" }, "example.test", senders)).toBe("office@example.test");
  expect(pickGdprContactEmail(undefined, "different.test", senders)).toBeUndefined();
  expect(pickGdprContactEmail(undefined, "example.test", senders)).toBe("dpo@example.test");
  expect(pickGdprContactEmail(undefined, "example.test", senders.slice(0, 3))).toBe("info@example.test");
  expect(pickGdprContactEmail(undefined, "example.test", senders.slice(0, 2))).toBeUndefined();
  expect(pickGdprContactEmail(undefined, "example.test", senders.slice(0, 1))).toBeUndefined();
});

it.each(["", "bad@", "a@b", "do-not-reply@example.test", "a,b@example.test", "a@b.test\nBcc: other@c.test"])(
  "rejects an invalid recipient %s", value => expect(validRecipient(value)).toBe(false),
);

it.each(["access", "deletion"] as const)("includes only available identifiers for %s", requestType => {
  const request = {
    requestType, vendorId: 1, companyKey: "shop.test", recipient: "privacy@shop.test",
    requester: "me@example.test", language: "en", userName: "",
  };
  expect(buildRequestEmail({ ...request, reference: "C123", phoneSuffix: "012" }).body)
    .toContain("me@example.test\n- Account reference: C123\n- Phone number ending in: 012");
  expect(buildRequestEmail({ ...request, language: "nl", phoneSuffix: "123" }).body)
    .toContain("me@example.test\n- Telefoonnummer eindigend op: 123");
  expect(buildRequestEmail(request).body).not.toMatch(/Account reference|Phone number|%ACCOUNT_REF%/);
});
