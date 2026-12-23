const paths = {
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  pulse: "M2 12h5l3-8 4 16 3-8h5",
  file: "M14 2H5v20h14V7l-5-5ZM14 2v6h5M9 12h6m-6 4h5",
  pause: "M8 5v14M16 5v14",
  play: "M6 4v16l13-8z",
  refresh: "M20 5v5h-5m5-1a8.5 8.5 0 1 0-.8 8",
  repo: "M5 19V5a2 2 0 0 1 2-2h12v18H7a2 2 0 0 1 0-4h12M9 3v7l2-1.5 2 1.5V3",
  branch: "M6 3v12m0 0a3 3 0 1 0 .01 0M18 3a3 3 0 1 0 .01 0M18 9q0 8-9 9",
  commit: "M2 12h5m10 0h5M12 7a5 5 0 1 0 .01 0",
  info: "M12 3a9 9 0 1 0 .01 0M12 11v5m0-9v.2",
  clock: "M12 3a9 9 0 1 0 .01 0M12 7v5l3 2",
  check: "m5 12 4 4L19 6",
  minus: "M5 12h14",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  external: "M6 18 18 6M6 6h12v12",
  down: "m6 9 6 6 6-6",
  inspect: "M10 3a7 7 0 1 0 .01 0M15 15l6 6",
  fix: "M21 6a6 6 0 0 1-7.4 7.4l-7 7a2.1 2.1 0 1 1-3-3l7-7A6 6 0 0 1 18 3l-4 4 3 3Z",
  test: "M8 3h8m-6 0v7l-6 9q-.5 2 1.5 2h13q2 0 1.5-2l-6-9V3M8 14h8",
  shield: "M12 2 3.8 5v6q0 7 8.2 11 8.2-4 8.2-11V5zM8.7 11.7l2.3 2.4 4.9-5",
  sonar: "M3 7q11 0 14 14M6 4q12 1 14 13M11 2q8 2 11 10M4 11q7 0 9 10",
  workflow: "M4 3h6v6H4zM14 15h6v6h-6zM7 9v6q0 3 3 3h4",
  save: "M4 5 12 2l8 3v6q0 7-8 11-8-4-8-11ZM9 12l2 2 4-4",
  close: "M6 6l12 12m0-12L6 18",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  alert: "M12 3a9 9 0 1 0 .01 0M12 7v6m0 3v.2",
  moon: "M20.5 14a9 9 0 1 1-10.5-10.5A8.5 8.5 0 0 0 20.5 14Z",
};
export type SymbolName = keyof typeof paths;
export function Icon({ name, size = 17 }: { name: SymbolName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "pause" ? 3 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
