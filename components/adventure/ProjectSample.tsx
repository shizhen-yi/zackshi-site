import {useEffect, useState} from "react";
import {StarwingMark} from "./AdventureIcons";

// Small, local examples. No notification permission, model call or pairing.
function Reminder({en}: {en: boolean}) {
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    if (!seconds) return;
    const id = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => window.clearTimeout(id);
  }, [seconds]);
  const due = seconds === 0;
  return <>
    <div className="adv-countdown" data-running={!!seconds || undefined} data-due={due || undefined} role="timer" aria-hidden={due || undefined}>
      <svg viewBox="0 0 88 88" fill="none" stroke="currentColor">
        <circle cx="44" cy="44" r="41" pathLength="60" strokeDasharray=".22 .78" strokeWidth="4" />
        <circle cx="44" cy="44" r="34" pathLength="1" strokeWidth="2" />
      </svg>
      {due ? "!" : `0:0${seconds ?? 3}`}
    </div>
    <p role="status">{due
      ? (en ? "The report is still waiting. Start with one win from this week." : "周报还没发。先写下这周做成的一件事。")
      : (en ? "Send my weekly report" : "发出这周的周报")}</p>
    <button type="button" onClick={()=>setSeconds(seconds === null ? 3 : null)}>
      {seconds === null ? (en ? "Start 3s timer" : "开始 3 秒倒计时")
        : due ? (en ? "Back to work" : "我去干活了") : (en ? "Cancel" : "取消")}
    </button>
  </>;
}

function Note({en}: {en: boolean}) {
  const [parsed, setParsed] = useState(false);
  return <>
    <p role="status" className="adv-schedule">{parsed
      ? <><span><time>09:00</time> {en ? "Team meeting" : "晨会"}</span>
          <span><time>15:00</time> {en ? "Pick up parcel" : "取快递"}</span></>
      : en ? <>Meeting <em>tomorrow at 9</em>, pick up a parcel at <em>3 pm</em>.</>
        : <><em>明早九点</em>开晨会，<em>下午三点</em>取快递。</>}</p>
    <button type="button" onClick={()=>setParsed(!parsed)}>{parsed
      ? (en ? "View original note" : "回看原文") : (en ? "Make a schedule" : "拆成日程")}</button>
  </>;
}

function Controller({en}: {en: boolean}) {
  const [position, setPosition] = useState(2);
  const steer = (by: number) => setPosition(previous => (previous + by + 5) % 5);
  return <>
    <div className="adv-sample-track" role="img" aria-label={en ? `Starwing at position ${position+1} of 5` : `星翎位于第 ${position+1} 格，共 5 格`}>
      <span style={{left: (position*20+10)+"%"}}><StarwingMark/></span>
    </div>
    <div className="adv-sample-pad" onKeyDown={event=>{
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.stopPropagation();
      event.preventDefault();
      steer(event.key === "ArrowLeft" ? -1 : 1);
    }}>
      <button type="button" aria-label={en?"Move left":"向左移动"} onClick={()=>steer(-1)}>←</button>
      <button type="button" aria-label={en?"Move right":"向右移动"} onClick={()=>steer(1)}>→</button>
      {en ? "Steer Starwing" : "操控星翎"}
    </div>
  </>;
}

export function ProjectSample({id, locale}: {id: string; locale: string}) {
  const en = locale === "en";
  const Example = id === "painbomber" ? Reminder : id === "zhiji" ? Note : Controller;
  return <section className="adv-sample">
    <small>{en ? "Local demo" : "本地演示"}</small>
    <Example en={en}/>
  </section>;
}
