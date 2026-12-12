/**
 * Put on a page that must stay plain from the first byte (the workout logging screen). It's in the
 * server-rendered HTML, so globals.css switches the paper grain off before anything paints and its
 * tile is never fetched there.
 */
export function PlainPage() {
  return <span data-plain-page="" hidden />;
}
