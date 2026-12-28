import { describe, expect, it } from "vitest";
import { analyzeMessage, parseDeliveryReport, detectReferences } from "../src";

describe("company references", () => {
  it("extracts labelled references from subject and body during message analysis", async () => {
    const message = await analyzeMessage({
      headers: { subject: "Order number: A98765" }, text: "Klantnummer: C1234",
    });
    expect(message.references).toEqual({ account: "C1234", transaction: "A98765" });
  });

  it.each(["Klantnummer", "Relatienr.", "Customer ID", "Membership number", "Kundennummer"])(
    "recognises %s separately from transactions", label => {
      expect(detectReferences(`${label}: A-9341\nOrder number: 12345`))
        .toEqual({ account: "A-9341", transaction: "12345" });
    },
  );

  it("ignores unlabelled codes and unrelated secrets", () => {
    expect(detectReferences("Account ID: C-123").account).toBe("C-123");
    expect(detectReferences("Savings account number: 12345678")).toEqual({});
    expect(detectReferences("Account number: 4111-1111-1111-1111")).toEqual({});
    expect(detectReferences("Customer number: 4111-1111-1111-1111")).toEqual({});
    expect(detectReferences("Bank account number: 12345678. Transaction code: 123456")).toEqual({});
    expect(detectReferences("Klantnr.:A12345").account).toBe("A12345");
    expect(detectReferences("Verification code: 445566. Customer number is missing.")).toEqual({});
  });
});

describe("delivery reports", () => {
  const report = [
    "Content-Type: multipart/report; report-type=delivery-status; boundary=example",
    "", "--example", "Content-Type: text/plain", "", "Delivery failed.",
    "--example", "Content-Type: message/delivery-status", "", "Reporting-MTA: dns; mail.example",
    "", "Final-Recipient: rfc822; privacy@shop.example", "Action: failed", "Status: 5.1.1",
    "", "--example", "Content-Type: message/rfc822", "", "Message-ID: <request@mail.example>",
    "", "Original body", "--example--",
  ].join("\r\n");

  it("reads the failed recipient and returned request ID", () => {
    expect(parseDeliveryReport(report)).toEqual({
      recipient: "privacy@shop.example", originalId: "<request@mail.example>",
    });
  });
  it("ignores delays and uncorrelated reports", () => {
    expect(parseDeliveryReport(report.replace("Action: failed", "Action: delayed"))).toBeUndefined();
    expect(parseDeliveryReport(report.replace("5.1.1", "4.1.1"))).toBeUndefined();
    expect(parseDeliveryReport(report.replace("Message-ID:", "Other:"))).toBeUndefined();
  });
});
