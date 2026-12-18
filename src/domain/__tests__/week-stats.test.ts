import { expect, test } from "vitest";
import { weekStats } from "../coaching/week-stats";

const end = "2026-12-18";
const lift = { id:"a", name:"Press", day:"2026-12-11", kg:80, reps:6 };
test("compares best working sets on matching movements and loads or reps", () => {
  const r = weekStats(end, [], [lift, {...lift, reps:7}, {...lift,day:end,kg:75,reps:10},
    {...lift,day:end,reps:8}, {...lift,day:end,id:"b",kg:100}, {...lift,day:end,kg:82.5}]);
  expect(r.gains).toHaveLength(1);
  expect(r.gains[0]?.before.reps).toBe(7);
  expect(r.gains[0]?.after.reps).toBe(8);
  expect(weekStats(end, [], [lift, {...lift,day:end,kg:82.5}]).gains[0]?.after.kg).toBe(82.5);
});
test("counts actual sessions and nights across rolling week boundaries", () => {
  const r = weekStats(end, [
    {day:"2026-12-04",sessions:6,sleep:1}, {day:"2026-12-05",sessions:1,sleep:null},
    {day:"2026-12-11",sessions:1,sleep:null}, {day:"2026-12-12",sessions:2,sleep:7.5},
    {day:"2026-12-17",sessions:0,sleep:null}, {day:end,sessions:1,sleep:8},
  ], []);
  expect(r.now).toEqual({sessions:3,nights:2,sleep:465});
  expect(r.prior).toEqual({sessions:2,nights:0,sleep:null});
  expect(r.gains).toEqual([]);
});
