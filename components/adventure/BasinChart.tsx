import {BASIN_CHART_EXTENT} from "@/world/adventure/terrain";

/** A shared north-up engraving. Each instrument keeps its own world-to-dial scale. */
export function BasinChart({scale, radius, clipId}: {scale: number; radius: number; clipId: string}) {
  const size = 2 * BASIN_CHART_EXTENT * scale;
  return <g aria-hidden="true" pointerEvents="none">
    <defs>
      <clipPath id={clipId}><circle cx="50" cy="50" r={radius}/></clipPath>
      <radialGradient id={`${clipId}-wash`} cx="48%" cy="42%" r="66%">
        <stop offset="0" stopColor="#163b3c" stopOpacity=".18" />
        <stop offset=".72" stopColor="#081b21" stopOpacity=".02" />
        <stop offset="1" stopColor="#061217" stopOpacity=".54" />
      </radialGradient>
    </defs>
    <circle cx="50" cy="50" r={radius} fill="#0b262c" />
    <image href="/basin-chart.svg" x={50 - size / 2} y={50 - size / 2} width={size} height={size} clipPath={`url(#${clipId})`} className="basin-chart__relief" />
    <circle cx="50" cy="50" r={radius} fill={`url(#${clipId}-wash)`} />
    <circle cx="50" cy="50" r={radius - 1.2} fill="none" stroke="#92e6ce" strokeOpacity=".2" strokeWidth=".22" strokeDasharray=".7 1.9" />
  </g>;
}
