/** Light reaches the near shelves, crosses the saddle, then turns into the valley. */
export function skyGardenDawnStart(
  x: number, z: number, west: number, bridgeStart: number, bridgeEnd: number,
  east: number, crestZ: number, backZ: number,
) {
  const unit = (value: number) => Math.max(0, Math.min(1, value));
  const approach = unit((x - west) / (bridgeStart - west));
  const crossing = unit((x - bridgeStart) / (bridgeEnd - bridgeStart));
  const terraces = unit((x - bridgeEnd) / (east - bridgeEnd));
  const depth = crestZ - z;
  const rear = unit((depth - 3) / (crestZ - backZ - 3));
  const nearFace = unit((-depth - 2) / 20);
  return .085 + .175 * approach + .326 * crossing + .196 * terraces
    + .20 * rear * (1.65 - .65 * rear) + .016 * nearFace;
}

// These cues are evaluated at the same surface coordinates for mesh and grain.
export const SKYGARDEN_DAWN = `
  const vec3 gardenAmber=vec3(1.,.48,.12);
  const vec3 gardenCopper=vec3(1.,.22,.043);
  const vec3 gardenMint=vec3(.075,.64,.80);

  float gardenFront(float start){
    return .586+.227*start;
  }

  float gardenRockAge(float start,float ledge,float travel){
    float drop=1.-ledge;
    return travel-gardenFront(start)-.118*drop*(.24+.76*drop);
  }

  float gardenLedge(float ledge){
    return smoothstep(.64,.91,ledge);
  }

  float gardenRim(float age){
    return smoothstep(-.055,-.029,age)*(1.-smoothstep(-.017,-.005,age));
  }

  float gardenDawnCrest(float age){
    return smoothstep(-.013,.002,age)*(1.-smoothstep(.013,.037,age));
  }

  float gardenDawnWake(float age){
    return smoothstep(.017,.042,age)*(1.-smoothstep(.068,.151,age));
  }

  float gardenFallAge(float start,float height,float travel){
    float reach=1.-height;
    return travel-gardenFront(start)-.017-.119*reach*(.72+.28*reach);
  }
`;
