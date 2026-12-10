import type {ReactElement, SVGProps} from "react";

export type AdventureIconName = "sound-on" | "sound-off" | "pause" | "scan" | "jump" | "run" | "beacon" | "close" | "external";

/** Small, shared line language for the adventure controls. */
export function AdventureIcon({name, ...props}: SVGProps<SVGSVGElement> & {name: AdventureIconName}) {
  const paths: Record<AdventureIconName, ReactElement> = {
    "sound-on": <><path d="M2.5 6h3L9 3v10l-3.5-3h-3z"/><path d="M11 6.2a3 3 0 0 1 0 3.6M12.7 4.5a5.5 5.5 0 0 1 0 7"/></>,
    "sound-off": <><path d="M2.5 6h3L9 3v10l-3.5-3h-3z"/><path d="m11 6 3 4M14 6l-3 4"/></>,
    pause: <><path d="M5.5 4v8M10.5 4v8"/></>,
    scan: <><circle cx="8" cy="8" r="2.1"/><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2"/></>,
    jump: <><path d="M8 13V3M4.5 6.5 8 3l3.5 3.5"/></>,
    run: <><circle cx="9.5" cy="3.5" r="1.3"/><path d="m8.5 5.2-1 3.1 2.7 1.5M7.5 8.3l-3-1.2M8.8 9.8 6 13M10.1 10l2.4 2.7"/></>,
    beacon: <><path d="M8 2.2 10 6l3.8.5-2.8 2.7.7 3.8L8 11.2l-3.7 1.8.7-3.8-2.8-2.7L6 6z"/><circle cx="8" cy="7.4" r="1.1"/></>,
    close: <><path d="m4 4 8 8M12 4l-8 8"/></>,
    external: <><path d="M5 11 11.5 4.5M8 4.5h3.5V8"/><path d="M11 9.5v2H4.5V5h2"/></>,
  };
  return <svg {...props} className={`adv-icon ${props.className??""}`} viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">{paths[name]}</svg>;
}
