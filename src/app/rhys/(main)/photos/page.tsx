import { PageHead, DAILY } from "@/components/live/PageHead";
import { PhotosRhys } from "@/components/live/PhotosRhys";
import { requireCoach } from "@/server/auth";
import { listPhotos } from "@/server/live/brand-photos";

export const metadata = { title: "Photos" };

/** Rhys's own photos. They stay on the server (never in git) and only his clients see the ones he puts on a screen. */
export default async function Page() {
  const s = await requireCoach();
  const photos = await listPhotos(s);
  return (
    <>
      <PageHead eyebrow={DAILY} title="Photos" sub="Your own photos for the app. Each one is cleaned of where it was taken. Only photos with a screen to go on are shown to clients. If other people are in it, tick that they've all said yes." />
      <PhotosRhys photos={photos} />
    </>
  );
}
