import type {Ref} from "react";
import {BEACON_STORIES, beaconStory, fieldCall} from "@/world/adventure/beacon-story";
import {PLACES, type PlaceId} from "@/world/adventure/terrain";
import "./beacon-story.css";

type Props = {id: string; locale: string};

export function BeaconFieldTransmission({record, destination, locale}: {
  record: Exclude<PlaceId, "beacon"> | null;
  destination: (typeof PLACES)[number];
  locale: string;
}) {
  const en = locale === "en";
  const station = PLACES.find(place => place.id === record);
  const fragment = station && beaconStory(station.id, locale);
  return <div className="adv-field-transmission" role="status" aria-atomic="true">
    {station && fragment &&
      <div className="adv-field-transmission__card" key={station.id} data-record={station.id} data-destination={destination.id}>
        <span className="adv-field-transmission__source">{en ? station.en : station.label}</span>
        <p>{fragment.call}</p>
        <small>{destination.id === "beacon"
          ? (en ? "All three received. Relight the north-shore beacon." : "三段都接到了。去北岸点亮归途灯塔。")
          : (en ? `Follow the compass · ${destination.en}` : `循罗盘前往${destination.label}`)}</small>
      </div>}
  </div>;
}

export function BeaconContactStrip({connected}: {connected: readonly string[]}) {
  return <span className="adv-call-contacts" aria-hidden="true">
    {BEACON_STORIES.map(({id}, index) => <span key={id} data-contact={id}
      data-connected={connected.includes(id)}>{index + 1}</span>)}
  </span>;
}

export function BeaconCallLog({found, callReceived, replyReceived, locale, logRef}: {
  found: readonly string[]; callReceived: boolean; replyReceived: boolean; locale: string; logRef: Ref<HTMLDetailsElement>;
}) {
  const language = locale === "en" ? "en" : "zh";
  const en = language === "en";
  const call = fieldCall(locale);
  return <details className="adv-call-log" ref={logRef}>
    <summary>
      <span>{en ? "Beacon call log" : "灯塔通联记录"}</span>
      <span>{found.length} / {BEACON_STORIES.length}</span>
    </summary>
    <dl>
      {callReceived && <div data-record="arrival">
        <dt>{en ? "Incoming call" : "入谷呼叫"}</dt>
        <dd>{call.incoming}</dd>
      </div>}
      {replyReceived && <div data-record="reply">
        <dt>{en ? "Wayfinder reply" : "首次扫描回信"}</dt>
        <dd>{call.reply}</dd>
      </div>}
      {BEACON_STORIES.map((story, index) => {
        const station = PLACES.find(place => place.id === story.id)!;
        const received = found.includes(story.id);
        return <div key={story.id} data-record={story.id} data-recovered={received}>
          <dt><span aria-hidden="true">0{index + 1}</span>{en ? station.en : station.label}</dt>
          <dd>{received ? story[language].call : en ? "No signal yet" : "尚未收到信号"}</dd>
        </div>;
      })}
    </dl>
  </details>;
}

export function BeaconRelay({connected, locale}: {connected: number; locale: string}) {
  const language = locale === "en" ? "en" : "zh";
  const received = BEACON_STORIES.slice(0, connected);
  const complete = received.length === BEACON_STORIES.length;
  const status = complete
    ? (language === "en" ? "Transmitting from the beacon…" : "灯塔正在回传……")
    : (language === "en" ? "Connecting the recordings…" : "正在接入三段记录……");

  return <div className="adv-beacon-relay" data-connected={connected}>
    <BeaconContactStrip connected={received.map(({id}) => id)}/>
    <span className="adv-beacon-relay__status" role="status">{status}</span>
    {received.length > 0 && <ol className="adv-beacon-relay__transcript" role="list"
      aria-label={language === "en" ? "Beacon recordings" : "灯塔接入的记录"}>
      {received.map(story => <li key={story.id} data-relay-line={story.id}>{story[language].call}</li>)}
    </ol>}
  </div>;
}

/** A compact, rereadable call fragment that sits beside the existing case file. */
export function BeaconStoryFragment({id, locale}: Props) {
  const fragment = beaconStory(id, locale);
  if (!fragment) return null;
  const isZh = locale !== "en";
  return <section className="adv-story-fragment" aria-label={isZh ? "灯塔残呼" : "Beacon call fragment"}>
    <span className="adv-story-fragment__label">{fragment.clue}</span>
    <p>{fragment.call}</p>
    <small>{isZh ? "已收入个人档案 · 可随时重读" : "Filed in the personal archive · reread any time"}</small>
  </section>;
}
