import {expect,test} from "vitest";
import {compareTraining,type LiftRow} from "../coaching/review-training";
import {pbMessage} from "../engagement/motivation";
const row=(loadKg:number,reps=8,type="working",exerciseId="a"):LiftRow=>({
  exerciseId,loadKg,reps,type,name:"Press",id:"set",session:"session",title:"Upper",day:"2026-12-20"
});
test("compares matching best sets and keeps decreases distinct from missing data",()=>{
  const older=[row(80),row(65),row(90,8,"working","b")];
  expect(compareTraining([row(75),row(100,8,"warmup")],older).map(x=>x.change)).toEqual([-6.2]);
  expect(compareTraining([row(80,9)],older)[0]?.change).toBeGreaterThan(0);
  expect(compareTraining([row(100,13),row(100,5,"cluster"),row(0)],older)).toEqual([]);
  expect(compareTraining([row(0,10)],[row(0,8)])[0]?.change).toBe(25);
});
test("PB copy keeps fractional weights and the previous rep count",()=>{
  const line=pbMessage("Press",{kind:"reps_at_load",exerciseId:"a",setId:"b",loadKg:41.25,reps:9,previous:7,value:9},1);
  expect(line).toContain("41.25 kg for 9 reps");
  expect(line).toContain("7 reps");
});
