import { requireCoach } from "@/server/auth";
import { clientQuestions } from "@/server/live/questions";
import { isEmptyTweak } from "@/domain/coaching/client-questions";
import { isEmptyHabitTweak } from "@/domain/coaching/client-habits";
import { ApplyToClients } from "./ApplyToClients";
import { HabitTweaks } from "./HabitTweaks";
import { IntakeAnswers } from "./IntakeAnswers";
import { QuestionTweaks } from "./QuestionTweaks";

/**
 * On a client's page: their check-in and habits (Rhys's tier versions, less, reworded or plus
 * some just for them), a way to copy those changes to other clients, and their Initial Q&A
 * answers. Mounted as one line on the page.
 */
export async function ClientQuestions({ clientId, name }: { clientId: string; name: string }) {
  const s = await requireCoach();
  const q = await clientQuestions(s, clientId);
  if (!q) return null;
  const first = name.split(" ")[0] ?? name;
  return (
    <>
      <section className="lv-sec qt-host" aria-label="Their check-in">
        <h2 className="d-s">Their check-in</h2>
        <QuestionTweaks clientId={clientId} name={name} which="checkin" form={q.checkin.form} initial={q.checkin.tweak}
          formName={q.checkin.tierName ? `${q.checkin.tierName}'s check-in` : "their tier's check-in"}
          emptyNote={q.checkin.tierName ? `${q.checkin.tierName} has no check-in published yet. You can still add questions just for ${first}; they'll show once it's published.` : `${first} isn't on a tier yet, so there's no check-in to change. Pick a tier in Settings first.`} />
      </section>
      <section className="lv-sec qt-host" aria-label="Their habits">
        <h2 className="d-s">Their habits</h2>
        <HabitTweaks clientId={clientId} name={name} tierName={q.checkin.tierName} list={q.habits.list} initial={q.habits.tweak} />
        <ApplyToClients clientId={clientId} name={name} others={q.others} hasChanges={!isEmptyTweak(q.checkin.tweak) || !isEmptyHabitTweak(q.habits.tweak)} />
      </section>
      <section className="lv-sec qt-host" aria-label="Initial Q&A">
        <h2 className="d-s">Initial Q&amp;A</h2>
        <IntakeAnswers clientId={clientId} name={name} intake={q.intake} />
      </section>
    </>
  );
}
