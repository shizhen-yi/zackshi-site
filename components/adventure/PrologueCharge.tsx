import type {CSSProperties} from "react";

export function PrologueCharge({amount}: {amount: number}) {
  const progress = Math.max(0, Math.min(1, amount));
  return <span className="adv-gravity__charge" aria-hidden="true">
    <span style={{"--phase-charge":progress} as CSSProperties}/>
  </span>;
}
