// 한 날에 다 못 모일 때: 두 번으로 나눠 모이는 가장 좋은 조합을 찾는다.

export type SplitGroup = { key: string; names: string[] };
export type SplitPlan = {
  groups: [SplitGroup, SplitGroup];
  /** 두 날 어디에도 못 오는 사람 */
  left: string[];
};

type Person = { name: string; unavailable: string[] };

/**
 * 열려 있는 시간대(openKeys, "날짜:시간대") 중 서로 다른 날짜 두 개를 골라
 * 가장 많은 사람이 한 번씩 참석할 수 있는 조합을 돌려준다.
 * 우선순위: 참석 인원이 많은 순 → 두 모임 인원이 고른 순 → 빠른 날.
 * 둘 다 되는 사람은 인원이 적은 쪽에 넣는다.
 */
export function bestSplit(
  people: Person[],
  openKeys: string[],
  limit = 2,
): SplitPlan[] {
  if (people.length < 3 || openKeys.length < 2) return [];
  const keys = [...openKeys].sort();
  const can = keys.map((key) =>
    people.map((p) => !p.unavailable.includes(key)),
  );

  type Scored = { a: number; b: number; covered: number; gap: number };
  const scored: Scored[] = [];
  for (let a = 0; a < keys.length; a++) {
    for (let b = a + 1; b < keys.length; b++) {
      if (keys[a].slice(0, 10) === keys[b].slice(0, 10)) continue; // 같은 날 점심·저녁은 제외
      let onlyA = 0;
      let onlyB = 0;
      let both = 0;
      for (let i = 0; i < people.length; i++) {
        if (can[a][i] && can[b][i]) both++;
        else if (can[a][i]) onlyA++;
        else if (can[b][i]) onlyB++;
      }
      // 한쪽이 비는 조합은 "나눠 모이기"가 아니다
      if (onlyA + both === 0 || onlyB + both === 0) continue;
      const covered = onlyA + onlyB + both;
      // 둘 다 되는 사람을 적은 쪽으로 보냈을 때 남는 인원 차이
      const diff = Math.abs(onlyA - onlyB);
      const gap = diff > both ? diff - both : (both - diff) % 2;
      scored.push({ a, b, covered, gap });
    }
  }
  scored.sort(
    (x, y) => y.covered - x.covered || x.gap - y.gap || x.a - y.a || x.b - y.b,
  );

  return scored.slice(0, limit).map(({ a, b }) => {
    const groupA: string[] = [];
    const groupB: string[] = [];
    const flexible: string[] = [];
    const left: string[] = [];
    people.forEach((p, i) => {
      if (can[a][i] && can[b][i]) flexible.push(p.name);
      else if (can[a][i]) groupA.push(p.name);
      else if (can[b][i]) groupB.push(p.name);
      else left.push(p.name);
    });
    for (const name of flexible)
      (groupA.length <= groupB.length ? groupA : groupB).push(name);
    return {
      groups: [
        { key: keys[a], names: groupA },
        { key: keys[b], names: groupB },
      ],
      left,
    };
  });
}
