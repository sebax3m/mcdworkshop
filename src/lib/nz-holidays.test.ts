import { describe, test } from "node:test";
import { strict as assert } from "node:assert";

import { allowHolidayBooking, holidayBookingRule, nzHolidaysForYear, nzPublicHoliday } from "./nz-holidays";

describe("New Zealand public holidays", () => {
  test("matches the official 2026 dates, including Auckland Anniversary", () => {
    assert.equal(nzPublicHoliday("2026-01-01"), "New Year's Day");
    assert.equal(nzPublicHoliday("2026-01-02"), "Day after New Year's Day");
    assert.equal(nzPublicHoliday("2026-01-26"), "Auckland Anniversary Day");
    assert.equal(nzPublicHoliday("2026-02-06"), "Waitangi Day");
    assert.equal(nzPublicHoliday("2026-04-03"), "Good Friday");
    assert.equal(nzPublicHoliday("2026-04-06"), "Easter Monday");
    assert.equal(nzPublicHoliday("2026-04-25"), "Anzac Day");
    assert.equal(nzPublicHoliday("2026-04-27"), "Anzac Day (observed)");
    assert.equal(nzPublicHoliday("2026-06-01"), "King's Birthday");
    assert.equal(nzPublicHoliday("2026-07-10"), "Matariki");
    assert.equal(nzPublicHoliday("2026-10-26"), "Labour Day");
    assert.equal(nzPublicHoliday("2026-12-25"), "Christmas Day");
    assert.equal(nzPublicHoliday("2026-12-26"), "Boxing Day");
    assert.equal(nzPublicHoliday("2026-12-28"), "Boxing Day (observed)");
  });

  test("moves weekend holidays to the observed weekday in 2027", () => {
    assert.equal(nzPublicHoliday("2027-01-04"), "Day after New Year's Day (observed)");
    assert.equal(nzPublicHoliday("2027-02-08"), "Waitangi Day (observed)");
    assert.equal(nzPublicHoliday("2027-03-26"), "Good Friday");
    assert.equal(nzPublicHoliday("2027-03-29"), "Easter Monday");
    assert.equal(nzPublicHoliday("2027-04-26"), "Anzac Day (observed)");
    assert.equal(nzPublicHoliday("2027-06-07"), "King's Birthday");
    assert.equal(nzPublicHoliday("2027-06-25"), "Matariki");
    assert.equal(nzPublicHoliday("2027-10-25"), "Labour Day");
    assert.equal(nzPublicHoliday("2027-12-27"), "Christmas Day (observed)");
    assert.equal(nzPublicHoliday("2027-12-28"), "Boxing Day (observed)");
  });

  test("leaves normal working days free", () => {
    assert.equal(nzPublicHoliday("2026-12-16"), null);
    assert.equal(nzPublicHoliday("2026-12-31"), null);
    assert.equal(nzPublicHoliday(null), null);
    assert.equal(nzHolidaysForYear(2026).size, 14);
  });

  test("blocks staff on a holiday and lets only an admin confirm the exception", () => {
    assert.equal(holidayBookingRule("2026-12-16", false), "open");
    assert.equal(holidayBookingRule("2026-12-16", true), "open");
    assert.equal(holidayBookingRule("2026-12-25", false), "blocked");
    assert.equal(holidayBookingRule("2026-12-25", true), "admin_confirm");

    const denied: string[] = [];
    let asked = 0;
    const ui = (answer: boolean) => ({
      ask: () => {
        asked += 1;
        return answer;
      },
      deny: (m: string) => {
        denied.push(m);
      },
    });
    assert.equal(allowHolidayBooking("2026-12-16", false, ui(false)), true);
    assert.equal(allowHolidayBooking("2026-12-25", false, ui(true)), false);
    assert.equal(asked, 0);
    assert.ok(denied[0]?.includes("Christmas Day"));
    assert.equal(allowHolidayBooking("2026-12-25", true, ui(false)), false);
    assert.equal(allowHolidayBooking("2026-12-25", true, ui(true)), true);
    assert.equal(asked, 2);
  });
});
