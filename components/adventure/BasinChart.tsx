import {BASIN_CHART_EXTENT} from "@/world/adventure/terrain";

/** A shared north-up engraving. Each instrument keeps its own world-to-dial scale. */
export function BasinChart({scale, radius, clipId}: {scale: number; radius: number; clipId: string}) {
  const size = 2 * BASIN_CHART_EXTENT * scale;
  return <g aria-hidden="true" pointerEvents="none">
    <defs><clipPath id={clipId}><circle cx="50" cy="50" r={radius}/></clipPath></defs>
    <image href="/basin-chart.svg" x={50 - size / 2} y={50 - size / 2} width={size} height={size} clipPath={`url(#${clipId})`}/>
  </g>;
}
