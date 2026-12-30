import { expect, test } from "vitest";
import { addRecent, MAX_RECENT, parseRecent, type RecentComplex } from "../src/recent";

const complex = (aptSeq: string, area = 84): RecentComplex => ({ aptSeq, area, name: `단지${aptSeq}`, place: "강남구 가상동" });

test("최근 본 단지: 새로 본 곳을 앞에 두고, 같은 단지는 마지막 면적 하나만 남긴다", () => {
  const list = addRecent(addRecent(addRecent([], complex("A")), complex("B")), complex("A", 59));
  expect(list).toEqual([complex("A", 59), complex("B")]);
  const many = Array.from({ length: 10 }, (_, i) => complex(String(i))).reduce(addRecent, []);
  expect(many.map((r) => r.aptSeq)).toEqual(["9", "8", "7", "6", "5", "4"]);
  expect(many).toHaveLength(MAX_RECENT);
});

test("최근 본 단지: 손상된 저장값에서 올바른 항목만 읽는다", () => {
  expect(parseRecent(JSON.stringify([null, 1, { aptSeq: "A" }, { ...complex("B"), area: -1 }, { ...complex("C"), extra: 1 }]))).toEqual([complex("C")]);
  expect(["{", "null", "{}", null].map(parseRecent)).toEqual([[], [], [], []]);
});
