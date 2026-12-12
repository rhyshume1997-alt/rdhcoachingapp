/**
 * The gym-floor photo behind the sign-in pages (live /signin, /setup, /invite and the email link;
 * the demo's /login and /join). Only those pages: nowhere else in the app loads it. A CSS
 * background so only the current theme's photo is fetched, at the width the screen needs
 * (onboarding.css): a short band under the logo on a phone, the whole page behind the form's solid
 * card on a laptop. Decoration only.
 */
export function AuthPhoto() {
  return <div className="auth-photo" aria-hidden="true" />;
}
