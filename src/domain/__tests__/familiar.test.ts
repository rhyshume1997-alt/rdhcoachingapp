import { expect, test } from "vitest";
import { familiarChoices } from "../nutrition/familiar";
import type { FoodEntry } from "../nutrition/food-left";
import type { SavedMeal } from "../nutrition/saved-meals";
import { pastFoods } from "../nutrition/food-search";

const target = {proteinG:160,carbsG:220,fatG:70,daysPerWeek:4};
const logged: FoodEntry = {id:"1",kind:"macros",proteinG:130,carbsG:180,fatG:55,kcal:1735,at:"16:00"};
const past = pastFoods([{source:"off",ref:"12345678",name:"Yogurt",unit:"g",amount:200,at:"2026-01-01",proteinG:20,carbsG:15,fatG:6}]);
const meals: SavedMeal[] = [
  {id:"a",name:"Breakfast",items:[{kind:"macros",proteinG:25,carbsG:40,fatG:12}]},
  {id:"b",name:"Lunch",items:[{kind:"macros",proteinG:25,carbsG:42,fatG:12}]},
  {id:"c",name:"Snack",items:[{kind:"kcal",kcal:140}]},
];
test("only whole familiar servings that fit all four balances, ranked closest first",()=>{
  const options = familiarChoices(target,[logged],meals,past,[]);
  expect(options.map(i=>i.name)).toEqual(["Breakfast","Yogurt"]);
  expect(options[1]?.kcal).toBe(194);
});
test("no guesses on missing macros or early, full, and already logged days",()=>{
  for(const entries of [[],[{...logged,proteinG:null}],[{...logged,kcal:100}],[{...logged,kcal:2150}]])
    expect(familiarChoices(target,entries,meals,past,[])).toEqual([]);
  expect(familiarChoices(target,[{...logged,source:"off",code:"12345678"}],[],past,[])).toEqual([]);
});
test("packaged items need a known portion for every part of a saved meal",()=>{
  const meal: SavedMeal = {id:"test",name:"Pot",items:[{source:"off",name:"Yogurt",unit:"g",amount:180,ref:"12345678"}]};
  expect(familiarChoices(target,[logged],[meal],past,[]).map(i=>i.name)).toEqual(["Yogurt"]);
});
