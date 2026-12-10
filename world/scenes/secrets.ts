export function createSecrets() {
  let taps: {x: number; y: number; time: number}[] = [];
  let lastAngle: number | null = null;
  let rotation = 0;
  let echoShown = false, turnShown = false;
  return {
    tap(x: number, y: number, time: number) {
      taps = taps.filter(tap => time - tap.time < 3 && Math.hypot(x-tap.x, y-tap.y) < 12);
      taps.push({x, y, time});
      if (echoShown || taps.length < 3) return false;
      const [a,b,c] = taps.slice(-3);
      const first=b.time-a.time, second=c.time-b.time;
      if (first < .22 || first > 1.2 || Math.abs(first-second) > .17) return false;
      echoShown=true;
      return true;
    },
    turn(angle: number) {
      if (lastAngle !== null) rotation += Math.atan2(Math.sin(angle-lastAngle), Math.cos(angle-lastAngle));
      lastAngle=angle;
      if(turnShown || Math.abs(rotation) < Math.PI*2) return false;
      turnShown=true;
      return true;
    },
    resetDial() {lastAngle=null;rotation=0;},
    get rotation() { return rotation; },
    get turnShown() { return turnShown; },
  };
}
