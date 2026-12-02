import { describe, it, expect } from "vitest";
import { numericValue, tidyNumberText } from "@/lib/lab-flags";

// The lab types ".4" for Bilirubin Direct; the report should read "0.4".
describe("tidyNumberText", () => {
  it.each([
    [".4", "0.4"],
    [".45", "0.45"],
    ["-.5", "-0.5"],
    ["+.2", "+0.2"],
    ["  .4  ", "0.4"],
  ])("puts a zero before the dot: %j -> %j", (typed, tidy) => {
    expect(tidyNumberText(typed)).toBe(tidy);
    expect(numericValue(tidy)).toBe(numericValue(typed));
  });

  it.each(["0.4", "12", "4.", "<0.1", ">.5", "Positive", "1.2.3", ".", ""])(
    "leaves everything else as typed: %j",
    (typed) => {
      expect(tidyNumberText(typed)).toBe(typed);
      expect(tidyNumberText(` ${typed} `)).toBe(typed);
      expect(numericValue(tidyNumberText(typed))).toBe(numericValue(typed));
    },
  );
});
