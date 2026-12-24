import { describe, expect, it } from "vitest";
import { fmtAt, fromZoneInput, isTimeZone, toZoneInput, zoneAbbr } from "../dates";

const at = new Date("2026-12-23T22:04:00Z"); // 3:34 am IST on 24 Dec, 3:04 pm in Phoenix on 23 Dec

describe("times in a chosen zone", () => {
  it("shows India time by default", () => {
    expect(fmtAt(at)).toBe("24 Dec 2026, 3:34 am IST");
  });
  it("shows a person's own zone when they chose it", () => {
    expect(fmtAt(at, "America/Phoenix")).toBe("23 Dec 2026, 3:04 pm MST");
    expect(zoneAbbr("Asia/Kolkata")).toBe("IST");
  });
  it("round-trips a date-time box in the zone", () => {
    expect(toZoneInput(at, "Asia/Kolkata")).toBe("2026-12-24T03:34");
    expect(toZoneInput(at, "America/Phoenix")).toBe("2026-12-23T15:04");
    expect(fromZoneInput("2026-12-24T03:34", "Asia/Kolkata").toISOString()).toBe(at.toISOString());
    expect(fromZoneInput("2026-12-23T15:04", "America/Phoenix").toISOString()).toBe(at.toISOString());
    // a zone with summer time
    expect(fromZoneInput("2026-07-01T09:00", "America/New_York").toISOString()).toBe("2026-07-01T13:00:00.000Z");
  });
  it("rejects made-up zones", () => {
    expect(isTimeZone("Mars/Base")).toBe(false);
    expect(isTimeZone("America/Phoenix")).toBe(true);
  });
});
