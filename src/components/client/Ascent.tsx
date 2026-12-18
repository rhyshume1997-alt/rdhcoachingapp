import Image from "next/image";

// A soft backdrop behind the Journey. Cap the download even on high-density phones.
export function Ascent() {
  return (
    <div className="ascent-photo" aria-hidden="true">
      <Image src="/look/ascent.webp" alt="" fill sizes="(max-width: 480px) 320px, 480px"
        loading="lazy" style={{ objectFit: "cover", objectPosition: "center 58%" }} />
    </div>
  );
}
