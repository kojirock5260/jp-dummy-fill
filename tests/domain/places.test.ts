import { describe, expect, it } from "vitest";
import { CENTERS, findAddress, ISLANDS } from "../../src/domain/data/addresses";
import { PLACE_GROUPS } from "../../src/domain/places";

describe("PLACE_GROUPS", () => {
  const region = PLACE_GROUPS.find((g) => g.id === "region");
  const island = PLACE_GROUPS.find((g) => g.id === "island");

  it("lists Hokkaido, Kyushu and Okinawa main island as the regions with their own rate", () => {
    expect(region?.items.map((p) => p.label)).toEqual([
      "北海道（札幌市中央区）",
      "九州（福岡県福岡市博多区）",
      "沖縄本島（沖縄県那覇市）",
    ]);
    for (const p of region?.items ?? []) {
      expect(
        CENTERS.some((c) => c.zip === p.zip),
        p.zip,
      ).toBe(true);
    }
  });

  it("lists every island under its common name", () => {
    expect(island?.items).toHaveLength(ISLANDS.length);
    expect(island?.items.map((p) => p.zip)).toEqual(ISLANDS.map((a) => a.zip));
    expect(island?.items.find((p) => p.zip === "952-1209")?.label).toBe("佐渡島（新潟県佐渡市）");
    expect(island?.items.find((p) => p.zip === "998-0281")?.label).toBe("飛島（山形県酒田市）");
  });

  it("can be filtered by the common reading and by the city reading", () => {
    const sado = island?.items.find((p) => p.zip === "952-1209");
    expect(sado?.aliases).toContain("サドガシマ");
    expect(sado?.aliases).toContain("サドシ");
    const kyushu = region?.items.find((p) => p.zip === "812-0045");
    expect(kyushu?.aliases).toContain("キュウシュウ");
    expect(kyushu?.aliases).toContain("フクオカケン");
  });

  it("can be filtered in Latin letters, with the long vowel spelled out or not", () => {
    const sado = island?.items.find((p) => p.zip === "952-1209");
    expect(sado?.aliases).toContain("sadogashima");
    expect(sado?.aliases).toContain("niigataken");
    const kyushu = region?.items.find((p) => p.zip === "812-0045");
    // ローマ字入力の癖で打つ人は kyuushuu、英字の綴りで打つ人は kyushu。
    expect(kyushu?.aliases).toContain("kyuushuu");
    expect(kyushu?.aliases).toContain("kyushu");
    const hokkaido = region?.items[0];
    expect(hokkaido?.aliases).toContain("hokkaidou");
    expect(hokkaido?.aliases).toContain("hokkaido");
  });

  it("keeps every reading it had before, ahead of the Latin ones", () => {
    const sado = island?.items.find((p) => p.zip === "952-1209");
    expect(sado?.aliases.slice(0, 4)).toEqual(["サドガシマ", "ニイガタケン", "サドシ", "チグサ"]);
  });

  it("carries the common name in Latin letters, capitalized and without long vowels", () => {
    expect(region?.items.map((p) => p.reading)).toEqual(["Hokkaido", "Kyushu", "Okinawahonto"]);
    expect(island?.items.find((p) => p.zip === "952-1209")?.reading).toBe("Sadogashima");
    for (const p of PLACE_GROUPS.flatMap((g) => g.items)) {
      expect(p.reading, p.label).toMatch(/^[A-Z][a-z]+$/);
    }
  });

  it("writes every reading in plain ASCII letters and digits", () => {
    for (const p of PLACE_GROUPS.flatMap((g) => g.items)) {
      const latin = p.aliases.filter((a) => /^[\x20-\x7e]+$/.test(a));
      // カナ 1 つにつき英字が少なくとも 1 つある。
      expect(latin.length, p.label).toBeGreaterThanOrEqual(3);
      for (const a of latin) {
        expect(a, p.label).toMatch(/^[a-z0-9]+$/);
      }
      for (const a of p.aliases.filter((x) => !latin.includes(x))) {
        expect(a, p.label).toMatch(/^[ァ-ヶー0-9]+$/);
      }
    }
  });

  it("points every row at a real address and never repeats one", () => {
    const zips = PLACE_GROUPS.flatMap((g) => g.items.map((p) => p.zip));
    expect(new Set(zips).size).toBe(zips.length);
    for (const zip of zips) {
      expect(findAddress(zip), zip).toBeDefined();
    }
  });
});
