import Image from "next/image";

type ShrineFrameProps = {
  variant?: "tablet" | "wing" | "finale";
  vine?: "bl" | "tr" | "none";
};

/** A sibling of the scrollport so the fittings never move with the page. */
export function ShrineFrame({variant = "tablet", vine = "none"}: ShrineFrameProps) {
  return (
    <div className={`adv-shrine-frame adv-shrine-frame--${variant}`} aria-hidden="true">
      <span className="adv-shrine-frame__rim" />
      {vine !== "none" && <span className={`adv-shrine-vine adv-shrine-vine--${vine}`} />}
      <span className="adv-shrine-corner adv-shrine-corner--tl" />
      <span className="adv-shrine-corner adv-shrine-corner--bl" />
      {variant !== "wing" && <>
        <span className="adv-shrine-corner adv-shrine-corner--tr" />
        <span className="adv-shrine-corner adv-shrine-corner--br" />
      </>}
    </div>
  );
}

export function ShrineDivider() {
  return (
    <Image className="adv-shrine-divider" src="/images/adventure/ui-shrine-divider.webp"
      alt="" aria-hidden="true" width={1024} height={114} unoptimized draggable={false} />
  );
}
