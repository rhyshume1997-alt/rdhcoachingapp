# 13. What we took from other coaching apps

Prepared 5 Dec 2026. Everfit, HubFit, Trainerize, TrueCoach and 1Fit were looked at for ideas, from their public pages and from how coaching apps usually work. Feature lists change, so treat the left-hand column as "the kind of thing these apps do", not a checked comparison. Nothing was copied: no screens, words, exercise libraries or videos.

## Taken, and how it's done here

| Idea | Where it's seen | How RDH does it |
|---|---|---|
| Booking sessions in the app | Trainerize, Everfit, HubFit (often through a calendar link) | Built in (`/client/book`). Free and taken slots, Rhys greys out slots or days, limits a week, notice and cancel windows. Taken slots never say who. |
| Logging cardio done outside the plan | Most of them | `/client/cardio`. Counts toward Rhys's target, never past it. |
| Goals with a progress bar | Trainerize, Everfit | Lift goals are mapped from the client's own sets: "% there", "at your rate, about March", milestones and a chart. Weight goals aren't accepted. |
| Exercise library with videos | All of them | Rhys's own demos, one link per exercise, loaded on tap. No bought-in or scraped library. |
| Content vault / resources by programme | Everfit, HubFit, TrueCoach | Library by tier, with drafts. PDFs stay in Announcements & files. |
| Payments in the app | Everfit, HubFit, Trainerize (Stripe underneath) | Stripe payment links per tier and Stripe's own portal for card and bank changes. Ending is one step in the app and Rhys is told. |
| Referral codes | Trainerize, some studio apps | Bring a friend: 25% each, reward after the friend's first payment and 14 days. |
| Messaging | All of them | WhatsApp click-to-chat (free) for quick stuff; check-ins and photos stay in the app. |
| Integrations page | Everfit, HubFit | An honest list of what plugs in and when, with no dead "connect" buttons. |
| Buttons that feel pressed, "done" confirmations | Most consumer apps | Tactile buttons with a pressed edge, and a short note after anything's done. |
| Studio-style booking and class passes | 1Fit | Not taken: RDH is one coach, not a gym aggregator. Only the "see what's free today" idea came across. |

## Left out on purpose

- **Leaderboards and comparing clients.** They reward whoever trains most and put people off who are behind. Clients never see who else got something.
- **Streaks that reset.** Rest days never break consistency, and nothing threatens a streak.
- **Badges for volume, extra sessions or weight lost.** They push the wrong behaviour. Wins are about lifts and turning up to what's planned.
- **MyFitnessPal and food databases with user-entered numbers.** Foods come from CoFID or labels Rhys types in.
- **Calorie burn numbers for cardio.** Watches and machines are often well off, and it turns cardio into "earning" food.
- **Cancel only by messaging the coach.** See D-33.
- **WhatsApp reminders through Meta's paid API.** Push and email do it for free and keep health details off WhatsApp.
- **AI-written programmes or replies.** Rhys writes them.
