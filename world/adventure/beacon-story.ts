import {SPAWN, type PlaceId, type Point} from './terrain';

export type BeaconStory = {
  id: Exclude<PlaceId, 'beacon'>;
  zh: {call: string; clue: string};
  en: {call: string; clue: string};
};

/** The three stations recorded consecutive lines of one call, in this fixed order. */
export const BEACON_STORIES: readonly BeaconStory[] = [
  {
    id:'painbomber',
    zh:{call:'我把声音留在石环里。等灯塔再听见这句话，它就知道是谁回来了。',clue:'残呼 01 / 回声之环 · 声音'},
    en:{call:'I left my voice in the stone ring. When the beacon hears it again, it’ll know who’s come back.',clue:'FRAGMENT 01 / ECHO CHAMBER · VOICE'},
  },
  {
    id:'zhiji',
    zh:{call:'灯塔熄灭前，我记下了它的位置。北岸的坐标就在这份档案里。',clue:'残呼 02 / 记忆档案馆 · 坐标'},
    en:{call:'I marked the beacon before it went dark. The coordinates for the north shore are in this archive.',clue:'FRAGMENT 02 / MEMORY ARCHIVE · COORDINATES'},
  },
  {
    id:'virtualpad',
    zh:{call:'频率在控制台。把声音、坐标和频率带去北岸，把灯重新点亮。',clue:'残呼 03 / 双界控制台 · 频率'},
    en:{call:'The console holds the frequency. Take the voice, coordinates and frequency north to relight the beacon.',clue:'FRAGMENT 03 / DUALITY STATION · FREQUENCY'},
  },
];

export const BEACON_RELAY_TIMES = [.65, 2.10, 3.80] as const;
export const BEACON_CONDUIT_ARRIVAL = .55;
export const BEACON_BROADCAST_TIME = BEACON_RELAY_TIMES[BEACON_RELAY_TIMES.length - 1] + BEACON_CONDUIT_ARRIVAL;

const FIELD_CALL = {
  zh: {
    incoming: 'Zack？北岸的灯灭了。到谷底，回我一声。',
    lostBeacon: '北岸的归途灯塔熄了。',
    reply: '听见了。回家的路线分存在三座信标。金色指针指向最近的一座。',
    ending: '灯塔认出了你的声音。入谷时那声「Zack」，是上一次来这里的你留给自己的。',
  },
  en: {
    incoming: 'Zack? The light on the north shore is out. Call back when you land.',
    lostBeacon: 'The return beacon on the north shore has gone dark.',
    reply: 'I hear you. The way home is in three recordings. The gold arrow points to the nearest one.',
    ending: 'The beacon knew your voice. The “Zack” you heard coming in was a call you left on your last expedition.',
  },
} as const;

export function fieldCall(locale: string) {
  return FIELD_CALL[locale === 'en' ? 'en' : 'zh'];
}

export function beaconStory(id: string, locale: string): BeaconStory['zh'] | BeaconStory['en'] | undefined {
  const story = BEACON_STORIES.find(item => item.id === id);
  return story?.[locale === 'en' ? 'en' : 'zh'];
}

export function storyMission(target: {id: PlaceId; label: string; en: string}, locale: string): string {
  if (target.id === 'beacon') return locale === 'en' ? 'Three recordings recovered · reach THE RETURN BEACON.' : '三段记录已集齐 · 前往归途灯塔。';
  return locale === 'en' ? `Head to ${target.en}` : `前往${target.label}`;
}

/** The trailhead's listening range leaves guidance available while the player walks on. */
export function inFirstSignalRange(point: Point): boolean {
  return Math.hypot(point.x - SPAWN.x, point.z - SPAWN.z) < 20;
}

export function reassembledBeaconCall(locale: string): string {
  const language = locale === 'en' ? 'en' : 'zh';
  return BEACON_STORIES.map(story => story[language].call).join(language === 'en' ? ' ' : '');
}

export function completeBeaconCall(locale: string): string {
  return locale === 'en' ? 'Zack, I hear you. The line is open. Follow this light the next time you come through the rainforest.' : 'Zack，我听见你了。线路已经接通。下次再进雨林，循着这盏灯回来。';
}
