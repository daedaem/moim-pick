// 나눠 모이기: 두 날로 나눴을 때 가장 많이 참석하는 조합
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bestSplit } from "@/lib/split";

const keys = ["2026-12-01:D", "2026-12-02:D", "2026-12-03:D"];
const person = (name: string, ...off: string[]) => ({ name, unavailable: off });

describe("나눠 모이기", () => {
  it("모두가 한 번씩 참석하는 두 날을 찾는다", () => {
    const people = [
      person("가", keys[1], keys[2]), // 1일만
      person("나", keys[1], keys[2]), // 1일만
      person("다", keys[0], keys[2]), // 2일만
      person("라", keys[0]), // 2일, 3일
    ];
    const [plan] = bestSplit(people, keys);
    assert.deepEqual(plan.groups[0], { key: keys[0], names: ["가", "나"] });
    assert.deepEqual(plan.groups[1], { key: keys[1], names: ["다", "라"] });
    assert.deepEqual(plan.left, []);
  });

  it("둘 다 되는 사람은 인원이 적은 쪽에 넣는다", () => {
    const people = [
      person("가", keys[1], keys[2]),
      person("나", keys[1], keys[2]),
      person("다", keys[0], keys[2]),
      person("라", keys[2]), // 1일, 2일 둘 다 됨
    ];
    const [plan] = bestSplit(people, keys);
    assert.deepEqual(plan.groups[1].names, ["다", "라"]);
  });

  it("어느 날에도 못 오는 사람은 따로 알려 준다", () => {
    const people = [
      person("가", keys[1], keys[2]),
      person("나", keys[0], keys[2]),
      person("다", ...keys),
    ];
    const [plan] = bestSplit(people, keys);
    assert.deepEqual(plan.left, ["다"]);
  });

  it("같은 날 점심·저녁으로는 나누지 않고, 3명 미만이면 제안하지 않는다", () => {
    const sameDay = ["2026-12-01:L", "2026-12-01:D"];
    const people = [
      person("가", sameDay[1]),
      person("나", sameDay[0]),
      person("다", sameDay[0]),
    ];
    assert.deepEqual(bestSplit(people, sameDay), []);
    assert.deepEqual(bestSplit(people.slice(0, 2), keys), []);
  });
});
