import {test,expect} from "vitest";
import {comparison} from "../coaching/comparison";
const readings=[7,7,7,7,8,8,8,8,2].map((v,i)=>({day:String(i),v}));
const split=(d:string)=>d==="8"?undefined:Number(d)<4;
test("missing habit logs do not enter either group",()=>{
  expect(comparison("sleep",readings,split)).toEqual({first:7,second:8,n:4,m:4,show:true});
  expect(comparison("sleep",readings.slice(1),split)).toBeNull();
});
test("skip tiny differences and body measurement associations",()=>{
  expect(comparison("sleep",readings.map(p=>({...p,v:p.v/10})),split)?.show).toBe(false);
  expect(comparison("weight",readings,split)).toBeNull();
  expect(comparison("waist",readings,split)).toBeNull();
});
