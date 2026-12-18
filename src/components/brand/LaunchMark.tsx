import paths from "./rdh-paths.json";

/** Keep the same outlines as the installed icon, with independent motion per glyph. */
export function LaunchMark() {
  return (
    <div className="rdh-launch" aria-hidden="true">
      <svg viewBox="0 0 512 512" width="108" height="108" focusable="false">
        <defs>
          <linearGradient id="launch-metal" x1=".24" x2=".43" y2="1">
            <stop stopColor="#fff" />
            <stop offset=".46" stopColor="#e8ebf2" />
            <stop offset=".74" stopColor="#c2cadd" />
            <stop offset="1" stopColor="#f5f6ff" />
          </linearGradient>
        </defs>
        <g transform="translate(256 256) scale(.974) skewX(-11) translate(-202.5 -60)" fillRule="evenodd">
          {paths.map((d, i) => (
            <g key={i} className="rdh-letter">
              <path d={d} fill="#080616" opacity=".45" transform="translate(0 6)" />
              <path d={d} fill="#80869e" transform="translate(0 2)" />
              <path d={d} fill="url(#launch-metal)" />
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}
