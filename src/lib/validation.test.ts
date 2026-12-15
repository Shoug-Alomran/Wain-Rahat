import { describe, expect, it } from "vitest";
import { detectBank } from "@/lib/sms/banks";
import { accountInput } from "./validation";

const bank = (value: unknown) =>
  accountInput.safeParse({ name: "A", bank: value, type: "wallet", last4: "", color: "#10b981", balance: "0" }).data?.bank;

describe("account bank", () => {
  it("accepts known ids, typed names and none", () => {
    expect(bank("barq")).toBe("barq");
    expect(bank("  Tiqmo ")).toBe("Tiqmo");
    expect(bank("")).toBeNull();
    expect(bank(null)).toBeNull();
  });

  it("maps a typed known name to its id", () => {
    expect(bank("Barq")).toBe("barq");
    expect(bank("مصرف الراجحي")).toBe("alrajhi");
  });

  it("rejects names that are too long", () => {
    expect(bank("x".repeat(61))).toBeUndefined();
  });

  it("does not take a top-up from another bank for a barq message", () => {
    expect(detectBank("Al Rajhi: Purchase SAR 100 at BARQ")?.id).toBe("alrajhi");
    expect(detectBank("barq: Purchase SAR 10 at UBER")?.id).toBe("barq");
  });
});
