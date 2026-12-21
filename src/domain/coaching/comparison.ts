// Display filters for a short coaching summary, not clinical thresholds.
const minimumGap={sleep:0.25,steps:500,kcal:100,protein:10,carbs:15,fat:5};
type Metric=keyof typeof minimumGap|"weight"|"waist";
export function comparison(metric:Metric,points:{day:string;v:number}[],group:(day:string)=>boolean|undefined){
  if(metric==="weight"||metric==="waist")return null;
  const a:number[]=[],b:number[]=[];
  for(const p of points){
    const yes=group(p.day);
    if(yes!=null && Number.isFinite(p.v))(yes?a:b).push(p.v);
  }
  if(a.length<4 || b.length<4)return null;
  const mean=(v:number[])=>v.reduce((sum,n)=>sum+n,0)/v.length;
  const first=mean(a),second=mean(b);
  return {first,second,n:a.length,m:b.length,show:Math.abs(first-second)>=minimumGap[metric]};
}
