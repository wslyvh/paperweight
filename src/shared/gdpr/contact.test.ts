import { pickGdprContactEmail, validRecipient } from "./contact";
import { buildRequestEmail } from "./templates";

it("prefers the catalogue, then privacy, general and other senders", () => {
  const senders = ["no-reply", "orders", "info", "dpo"].map(local => ({
    sender_email: `${local}@example.test`, message_count: 1,
  }));
  expect(pickGdprContactEmail({ slug: "shop", name: "Shop", email: "office@example.test",
    webform: "https://example.test/form" }, senders)).toBe("office@example.test");
  expect(pickGdprContactEmail(undefined, senders)).toBe("dpo@example.test");
  expect(pickGdprContactEmail(undefined, senders.slice(0, 3))).toBe("info@example.test");
  expect(pickGdprContactEmail(undefined, senders.slice(0, 2))).toBe("orders@example.test");
  expect(pickGdprContactEmail(undefined, senders.slice(0, 1))).toBeUndefined();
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
