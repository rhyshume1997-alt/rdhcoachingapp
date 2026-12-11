import { bars, type Eaten, type Nutrient } from "@/domain/nutrition/food-left";
import "./food-bars.css";

const LABEL: Record<Nutrient, string> = { kcal: "Calories", protein: "Protein", carbs: "Carbs", fat: "Fat" };

/**
 * Today's targets as bars that drain as the client logs food, like a health bar. Full at the
 * target, empty at it ("On target"), and past it the bar stays empty with a calm warm edge and
 * "Over by …". Only transform moves (scaleX), timed by --ui-drain.
 */
export function FoodBars({ target, eaten, only, compact }: { target: { proteinG: number; carbsG: number; fatG: number }; eaten: Eaten; only?: Nutrient[]; compact?: boolean }) {
  const list = bars(target, eaten).filter((b) => !only || only.includes(b.nutrient));
  return (
    <ul className={`fb${compact ? " fb-compact" : ""}`}>
      {list.map((b) => (
        <li key={b.nutrient} className={`fb-row fb-${b.tone}`} data-nutrient={b.nutrient}>
          <div className="fb-top">
            <span className="fb-k">{LABEL[b.nutrient]}</span>
            <span className="fb-v num" aria-live="polite">{b.text}</span>
          </div>
          <div className="fb-track" role="meter" aria-label={`${LABEL[b.nutrient]} left`} aria-valuemin={0} aria-valuemax={b.target} aria-valuenow={b.left} aria-valuetext={b.text}>
            <i style={{ transform: `scaleX(${b.fill})` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
