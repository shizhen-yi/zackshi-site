import {useEffect, useRef, useState} from "react";
import {StarwingMark} from "./AdventureIcons";
import type {AdventureControls} from "@/world/adventure/types";

type Preview = {en:boolean; onSample?:AdventureControls["previewInstrument"]};

// These previews do not request notifications, use an AI service or pair devices.
function Reminder({en,onSample}: Preview) {
  const [task, setTask] = useState("");
  const [seconds, setSeconds] = useState<number | null>(null);
  const running = !!seconds;
  useEffect(() => {
    if (!running) return;
    const beats = [2,1,0].map(n=>window.setTimeout(()=>setSeconds(n),(3-n)*1000));
    return () => beats.forEach(id=>window.clearTimeout(id));
  }, [running]);
  useEffect(()=>onSample?.({id:"painbomber",seconds}),[onSample,seconds]);
  const due = seconds === 0;
  const example = en ? "Send my weekly report" : "发出这周的周报";
  const message = task.trim();
  const reminder = message
    ? (en ? `“${message}” is due. Give it one minute now.` : `「${message}」到时间了。现在就给它一分钟。`)
    : (en ? "The report is still waiting. Start with one win from this week." : "周报还没发。先写下这周做成的一件事。");
  return <>
    <div className="adv-countdown" data-running={running || undefined} data-due={due || undefined} role="timer" aria-hidden={due || undefined}>
      <svg viewBox="0 0 88 88" fill="none" stroke="currentColor">
        <circle cx="44" cy="44" r="41" pathLength="60" strokeDasharray=".22 .78" strokeWidth="4" />
        <circle cx="44" cy="44" r="34" pathLength="1" strokeWidth="2" />
      </svg>
      {due ? "!" : `0:0${seconds ?? 3}`}
    </div>
    <form className="adv-task" onSubmit={e=>{
      e.preventDefault();
      e.currentTarget.querySelector("button")?.focus({preventScroll:true});
      setSeconds(seconds===null?3:null);
    }}>
      {seconds===null && <input aria-label={en?"Your task":"写下待办"} placeholder={example} maxLength={64}
        autoComplete="off" value={task} onChange={e=>setTask(e.target.value)}/>}
      <p role="status">{due ? reminder : running && (message || example)}</p>
      <button type="submit">{seconds === null ? (en ? "Start 3s timer" : "开始 3 秒倒计时")
        : due ? (en ? "Back to work" : "我去干活了") : (en ? "Cancel" : "取消")}</button>
    </form>
  </>;
}

function Note({en,onSample}: Preview) {
  const [selected, select] = useState<9 | 15 | null>(null);
  useEffect(()=>onSample?.({id:"zhiji",hour:selected}),[onSample,selected]);
  const split = selected !== null;
  const entries = [[9, en?"Team meeting":"晨会"], [15, en?"Pick up parcel":"取快递"]] as const;
  return <>
    <p className="adv-note">
      <mark data-active={selected===9}>{en ? <>Team meeting <em>tomorrow at 9</em></> : <><em>明早九点</em>开晨会</>}</mark>{en?", ":"，"}
      <mark data-active={selected===15}>{en ? <>pick up a parcel at <em>3 pm</em></> : <><em>下午三点</em>取快递</>}</mark>{en?".":"。"}
    </p>
    <button type="button" className="adv-split" aria-expanded={split} onClick={()=>select(split?null:9)}>{split
      ? (en ? "Hide schedule" : "收起日程") : (en ? "Make a schedule" : "拆成日程")}</button>
    {split && <div role="status" className="adv-schedule">
      {entries.map(([hour,title])=><button key={hour} type="button" aria-pressed={selected===hour} onClick={()=>select(hour)}>
        <time>{hour===9?"09:00":"15:00"}</time> {title}
      </button>)}
    </div>}
  </>;
}

const keys = ["a","d","ArrowLeft","ArrowRight"];
function Controller({en,onSample}: Preview) {
  const pad = useRef<HTMLDivElement>(null);
  const [dragon, moveDragon] = useState(2);
  const [ray, moveRay] = useState(0);
  const [gate, setGate] = useState(3);
  useEffect(()=>onSample?.({id:"virtualpad",ray,dragon,gate}),[onSample,ray,dragon,gate]);
  const linked = dragon===gate && ray===gate;
  function steer(key:number) {
    const move = key<2 ? moveRay : moveDragon;
    move(x=>(x+(key%2?1:4))%5);
  }
  useEffect(()=>{
    const board=pad.current!;
    const dialog=board.closest("dialog");
    if(!dialog)return;
    // Outside the controls, the live exhibit keeps its orbit keys.
    const drive=(e:KeyboardEvent)=>{
      if(e.altKey||e.metaKey||e.ctrlKey||e.isComposing) return;
      if(dialog.classList.contains("adv-dialog--inspection")&&!board.contains(e.target as Node))return;
      const key=keys.indexOf(e.key.length===1?e.key.toLowerCase():e.key);
      if(key<0)return;
      e.preventDefault();
      if(e.repeat)return;
      if(e.target instanceof HTMLButtonElement && e.target.closest(".adv-pair-goal"))board.focus({preventScroll:true});
      steer(key);
    };
    dialog.addEventListener("keydown",drive);
    return ()=>dialog.removeEventListener("keydown",drive);
  },[]);
  const labels=en?["Ray left","Ray right","Move left","Move right"]:["风鳐左移","风鳐右移","向左移动","向右移动"];
  return <div className="adv-duet" ref={pad} tabIndex={-1} data-linked={linked}>
    <div className="adv-sample-track" role="img" aria-live="polite" aria-label={en
      ? `Starwing at position ${dragon+1} of 5, sky ray at ${ray+1}, gate at ${gate+1}`
      : `星翎位于第 ${dragon+1} 格，风鳐在第 ${ray+1} 格，光柱在第 ${gate+1} 格，共 5 格`}>
      <i style={{left:gate*20+10+"%"}}/>
      <span style={{left:ray*20+10+"%"}}><svg viewBox="0 0 48 28" fill="currentColor" aria-hidden="true">
        <path d="M1 12Q12 9 21 3l1 3 2-4 2 4 1-3q9 6 20 9-9 0-15 6l-5-3-3 12-3-12-5 3Q10 12 1 12M9 11l9 3 3-7zm30 0-9 3-3-7z" fillRule="evenodd"/>
      </svg></span>
      <span style={{left:dragon*20+10+"%"}}><StarwingMark/></span>
    </div>
    <div className="adv-sample-pad">
      {keys.map((key,i)=><button key={key} type="button" aria-label={labels[i]} aria-keyshortcuts={key} onClick={()=>steer(i)}>
        {["A","D","←","→"][i]}
      </button>)}
    </div>
    <div className="adv-pair-goal" role="status">{linked
      ? <button type="button" onClick={()=>{pad.current?.focus({preventScroll:true});setGate((gate+3)%5);}}>{en?"Linked · Next gate":"双界共鸣 · 下一道光柱"}</button>
      : (en?"Fly both into the light":"一起飞进光柱")}</div>
  </div>;
}

export function ProjectSample({id, locale, onSample}: {id: string; locale: string; onSample?:Preview["onSample"]}) {
  const en = locale === "en";
  const Example = id === "painbomber" ? Reminder : id === "zhiji" ? Note : Controller;
  const hint = id==="painbomber" ? (en?"Edit the task":"可以改写待办")
    : id==="virtualpad" ? (en?"Two players":"双人同屏") : (en?"Sample note":"示例便签");
  return <section className="adv-sample">
    <small>{en ? "Local demo" : "本地演示"}　/　{hint}</small>
    <Example en={en} onSample={onSample}/>
  </section>;
}
