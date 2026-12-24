# Who did what, automatic messages, published focus and recording

Built December 2026 on `feat/who-did-what`, from `ab042e9`. Every name and number here is made up.

## What goes out, case by case

Taken from the test run with a fake push service (`src/server/__tests__/coach-alerts.db.test.ts`; set `ALERT_LOG=<file>` to print it again). Every automatic push to a client says "From Rhys (automatic)" and "There's a message for you in the app." The message itself is only in the app.

| Case | Alert to Rhys | Message to the client |
| --- | --- | --- |
| Two clients complete habits close together | "Sam completed all their habits for today." and "Alex completed all their habits for today." Both stay on the lock screen. Body: "4 of 4 ticked." | None |
| Part, then all | "Lee logged their daily habits." with "2 of 4 ticked so far.", then "Lee completed all their habits for today." | None |
| Weigh-in, then yesterday's habits | "Morgan logged a measurement." then "Morgan completed all their habits for yesterday." | None |
| Workout, no PB | "Jamie completed a workout." with "Lower A." | None |
| Workout with two PBs | "Sam completed a workout." and "Sam hit 2 new PBs." with "Barbell Back Squat and 1 more." | "Barbell Back Squat PB, Sam. 32.5 kg for 8 reps. That's up from 30 kg. Two PBs in that workout." |
| Finished offline yesterday, synced today | "Alex completed a workout." with "Lower A. Finished yesterday.", and "Alex hit a new PB." | One PB message |
| The same sync sent twice | Nothing extra | Nothing extra |
| Week's sessions done | "Jamie completed a workout." | "That's all three sessions in this week, Jamie. Which one felt best?" |
| PB and the week together | Workout and PB alerts | "Barbell Back Squat PB, Jamie. 45 kg for 8 reps. That's up from 40 kg. That's all three sessions in for the week too." |
| First workout | "Lee completed a workout." | "That's your first workout logged, Lee. How did Lower A feel?" |
| Habit milestone | "Lee completed all their habits for today." | "Three days this week with every habit ticked, Lee. What's made it easier?" |
| PB with a pain note | Workout and PB alerts, and an in-app note only | None |
| Check-in that mentions pain | "Morgan submitted a check-in." with "Due Sunday 27 December.", and an in-app note: "Morgan may have mentioned pain or a setback." | None |
| Three foods in one sitting | "Lee logged food." once | None |
| Quiet hours | No push, still in Activity | In the app only |
| Paused client | No push | None |
| Private previews on | "RDH Coaching" with "Something new from a client. Open the app to see it." | Unchanged |

## Before and after

Old and new builds, same fictional clients.

| Task | Before | After |
| --- | --- | --- |
| Find out who an alert is about | Open the app; the push said "New client activity. Open RDH to review." | Read the lock screen, no taps |
| See what was agreed last week and whether it happened | Analysis for the note, another section for the logs, then count the days | At the top of the check-in, no taps |
| Client gets from the reply to the workout it's about | No link; Today only links the next workout in order | 1 tap |
| Put the agreed action in the reply and in Rhys's own note | Typed twice | Typed once, 1 tap to copy |
| Come back to a half-written reply after opening another client | Lost | Kept, also after a reload |
| Keep recording after a reload | Recording view switched itself off | Stays on |
| Navigation, counts and private "Last time" note on camera | Showing | Hidden |
| Open a check-in link that no longer exists | Opened a different client | Says it isn't here |
| Change the words of a PB message | Needed a code change | On Reminders, with a preview |

## Gemini's review

Gemini was given a short description of the flows with fictional examples, before seeing any recommendation. No code, screenshots or client information.

| Gemini said | Decision |
| --- | --- |
| Keep Recording view on and hide the coach-only parts | Done. Progress photos are also hidden until "Show photos on camera". |
| An explicit choice to put the agreed focus in the reply | Done as the published focus. Nothing private is copied unless Rhys taps it. |
| Push only for submitted check-ins | Not done: Rhys asked for named alerts. Food is grouped, each kind has a switch, and previews can be private. |
| Turn Recording view back on after "Send & next" | Left as an idea. |
| "PB from your coach (automatic)" pulls two ways | Done: "From Rhys (automatic)". |
| Leave alone: workout logging, WhatsApp only, Today's layout | Agreed. |

## Top three by benefit and effort

1. Named alerts: high benefit, small effort.
2. Published focus beside the video, back at the next review: high benefit, medium effort.
3. Recording protection and kept drafts: high benefit, small effort.

Ideas only: turn Recording view back on after "Send & next"; note when a drop in best sets falls in a planned lighter week.

## Other apps

From their documentation unless it says otherwise. Nothing behind a login was tried. "Extract" means only a search extract was read.

| App | What it makes easier | RDH already | Clutter for RDH |
| --- | --- | --- | --- |
| Kahunas | [Compare with any earlier check-in, mark reviewed on send](https://help.kahunas.app/raw/en/check-ins-and-progress/reviewing-check-ins.md); [alerts per event](https://help.kahunas.app/raw/en/check-ins-and-progress/get-check-in-notifications-by-email.md) | Week comparison, Send & next | Several review queues |
| Everfit | [Answers side by side](https://help.everfit.io/en/articles/14120947-how-to-compare-form-responses); [an alert opens that workout](https://help.everfit.io/en/articles/4346734-comments-for-completed-workouts) | Side by side; alerts now open the workout too | [Scheduled message sequences](https://help.everfit.io/en/articles/4852302-autoflow-schedule-in-app-auto-messages) |
| TrueCoach | [Voice notes](https://truecoach.co/blog/introducing-voice-notes-for-personal-trainers-in-truecoach/); [digest alerts](https://help.truecoach.co/en/articles/2403627-coach-s-notification-settings) (2023) | Voice notes, morning list | Milestone badges |
| Hevy (extract) | [Last time's numbers beside each set](https://help.hevyapp.com/hc/en-us/articles/36011896355479); [PBs named by type](https://help.hevyapp.com/hc/en-us/articles/35649367857175), [with an off switch](https://www.hevyapp.com/features/workout-settings/) | Last sets, one PB label | A banner for every kind of record |
| WHOOP (extract) | [Needs 5 yes and 5 no answers before showing a link, worded as an association](https://www.whoop.com/us/en/thelocker/the-whoop-journal/) | Patterns now need enough days on both sides | Daily scores |

Loom's [embed guide](https://support.atlassian.com/loom/docs/make-embedded-videos-autoplay-or-play-at-a-specific-time/) covers starting at a time; tried in a browser, it started from 1:20. Couldn't confirm for Kahunas, Everfit or TrueCoach: an agreed action carried into the next check-in, or messages set off by a PB.

## Putting it live

1. Take a backup (`deploy/homelab/README.md`).
2. Deploy as usual. 0051, 0052 and 0053 run on start. They add three tables, one index and new switch names, and change no existing rows.
3. On Reminders, read the PB words, then switch on any other milestones. Add a WhatsApp number in Bookings, Settings, or messages have no reply link.

## Rolling back

Put the previous build back. It was tested on the upgraded database, so the tables can stay. To remove them too, after the old build is running. This deletes published focuses, message wording and the record of what was sent:

```sql
begin;
drop table published_focus;
drop table auto_message_sent;
drop table auto_message_rule;
drop index notification_coach_kind;
delete from schema_migration where id in ('0051_coach_alerts','0052_auto_messages','0053_published_focus');
commit;
```

Tested on a copy, then upgraded again without errors.

## Limits

- Not checked in WebKit, on a real iPhone or with a real push service.
- Recording view can't stop the computer's own notifications. Use Do Not Disturb.
- Voice notes aren't kept in drafts. Drafts stay in that browser tab.
- The focus is added on the Check-ins page, not from the client's page.
- Pain and setbacks are found by a word list, so some will be missed and some flagged wrongly.
- `e2e/live.spec.ts` is out of date on `main`. It stops at "Publish targets", so 36 tests don't run. With that bypassed in a temporary copy, the same 22 tests failed on the old and new builds.
