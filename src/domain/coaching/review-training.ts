import {countsForLifts,type ReviewSet} from "./checkin-insights";
import {estimateOneRepMax} from "../training/records";

export type LiftRow=ReviewSet & {session:string;title:string;id:string};
export function compareTraining(now:LiftRow[],before:LiftRow[]){
  function best(rows:LiftRow[]){
    const map=new Map<string,{set:LiftRow;score:number}>();
    for(const set of rows){
      const {loadKg:kg,reps}=set;
      if(!countsForLifts(set.type)||kg==null||kg<0||!reps||reps<1||reps>12)continue;
      const score=kg===0?reps:estimateOneRepMax(kg,reps);
      if(score>(map.get(set.exerciseId)?.score??0))map.set(set.exerciseId,{set,score});
    }
    return map;
  }
  const previous=best(before);
  return [...best(now)].flatMap(([id,current])=>{
    const old=previous.get(id);
    if(!old || (old.set.loadKg===0)!==(current.set.loadKg===0))return [];
    return [{now:current.set,was:old.set,change:Math.round((current.score/old.score-1)*1000)/10}];
  });
}
