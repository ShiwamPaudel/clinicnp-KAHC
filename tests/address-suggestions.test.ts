import { describe, it, expect } from "vitest";
import { matchAddresses, PLACES } from "@/lib/places";

describe("the Address box", () => {
  it("offers the places that begin with what was typed", () => {
    expect(matchAddresses("Ita", [])).toEqual(["Itahara", "Itahari", "Itahari Chowk"]);
    expect(matchAddresses("  belb", [])).toEqual(["Belbari"]);
    expect(matchAddresses("dhar", [])).toEqual(["Dharan"]);
    expect(matchAddresses("", [])).toEqual([]);
    expect(matchAddresses("Zzz", [])).toEqual([]);
  });

  it("finds a place by its second word", () => {
    expect(matchAddresses("kushaha", [])).toEqual(["Paschim Kushaha", "Purba Kushaha"]);
    expect(matchAddresses("milan ch", [])).toEqual(["Milan Chowk"]);
  });

  it("offers an address typed before, the clinic's own first, each once", () => {
    // as KAHC's staff have typed them: capitals or not, one Itahari is offered
    expect(matchAddresses("ita", ["ITAHARI", "itahari "])).toEqual(["Itahari", "Itahara", "Itahari Chowk"]);
    expect(matchAddresses("hal", ["HALGADA"])).toEqual(["Halgada"]);
    expect(matchAddresses("bel", ["Belaka Tole"])).toEqual(["Belaka Tole", "Belbari", "Ramganj Belgachhi"]);
  });

  it("keeps to capitals for somebody typing in capitals", () => {
    expect(matchAddresses("ITA", [])).toEqual(["ITAHARA", "ITAHARI", "ITAHARI CHOWK"]);
    expect(matchAddresses("B", ["Belbari"])[0]).toBe("Belbari");
  });

  it("puts an address typed in full first, and goes quiet when there is nothing more to offer", () => {
    expect(matchAddresses("itahari", [])).toEqual(["Itahari", "Itahari Chowk"]);
    expect(matchAddresses("Belbari", [])).toEqual([]);
  });

  it("completes only the part after the last comma", () => {
    expect(matchAddresses("Ward 4, belb", [])).toEqual(["Ward 4, Belbari"]);
    expect(matchAddresses("Ward 4,", [])).toEqual([]);
  });

  it("knows the addresses KAHC's patients already have, in and around Itahari", () => {
    for (const p of ["Itahari", "Belbari", "Kanepokhari", "Halgada", "Dharan", "Inaruwa", "Biratnagar"]) expect(PLACES).toContain(p);
    for (const p of ["Kathmandu", "Lalitpur", "Bhaktapur"]) expect(PLACES).not.toContain(p);
  });

  it("lists every place once", () => {
    expect(new Set(PLACES.map((p) => p.toLowerCase())).size).toBe(PLACES.length);
  });
});
