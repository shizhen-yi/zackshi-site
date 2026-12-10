import {ImageResponse} from "next/og";
export const size = {width:180, height:180};
export const contentType = "image/png";
export default function Icon() {
  return new ImageResponse(<div style={{width:"100%",height:"100%",display:"flex",alignItems:"center",justifyContent:"center",background:"#080a0d"}}>
    <svg width="150" height="150" viewBox="0 0 128 128" fill="none" stroke="#c8b493">
      <circle cx="64" cy="64" r="43" strokeWidth="1.5"/><circle cx="64" cy="64" r="36" strokeWidth=".7"/>
      <ellipse cx="64" cy="64" rx="19" ry="36"/><ellipse cx="64" cy="64" rx="36" ry="19"/>
      <path d="M64 15v15m0 68v15M15 64h15m68 0h15M33 33l10 10m42 42 10 10M33 95l10-10m42-42 10-10"/>
      <path d="m64 36 7 28-7 28-7-28Z" strokeWidth="1.5"/><circle cx="64" cy="64" r="3" fill="#ead7b4"/>
    </svg>
  </div>, size);
}
