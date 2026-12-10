export const visitEventPath = "/api/visit/v1/";
export const maxVisitEvents = 24;
export const maxVisibleTenths = 24 * 60 * 60 * 10;

const projects = ["painbomber", "zhiji", "virtualpad"] as const;
type Project = (typeof projects)[number];
type ProjectAction = `project-${"open" | "link" | "discover"}-${Project}`;

const actions = [
  "enter-sound", "enter-muted", "continue-exploring", "skip-opening", "replay-opening",
  "opening-start", "opening-complete", "rainforest-ready", "map-open", "about-open",
  "journal-open", "archive-open", "text-edition-open", "finale-reached",
] as const;
export type VisitAction = (typeof actions)[number] | ProjectAction;

const validActions = new Set<string>(actions);
for (const id of projects) {
  validActions.add(`project-open-${id}`);
  validActions.add(`project-link-${id}`);
  validActions.add(`project-discover-${id}`);
}

export function visitProjectAction(kind: "open" | "link" | "discover", id: string): ProjectAction | undefined {
  const project = projects.find(project => project === id);
  return project && `project-${kind}-${project}`;
}

export interface VisitSnapshot {
  id: string;
  revision: number;
  locale: "zh" | "en";
  edition: "3d" | "text";
  visibleTenths: number;
  actions: {name: VisitAction; at: number}[];
}

export function visitSnapshotPath(snapshot: VisitSnapshot) {
  const {id, revision, locale, edition, visibleTenths, actions} = snapshot;
  const sequence = actions.map(action => `${action.at.toString(36)}_${action.name}`).join("~");
  return `${visitEventPath}${id}-${revision.toString(36)}/${locale}-${edition}-${visibleTenths.toString(36)}/${sequence || "none"}`;
}

export function readVisitSnapshot(pathname: string): VisitSnapshot | null {
  if (!pathname.startsWith(visitEventPath) || pathname.length > 1000) return null;
  const [identity, view, sequence, extra] = pathname.slice(visitEventPath.length).split("/");
  const visit = /^([a-f0-9]{16})-([0-9a-z]{1,3})$/.exec(identity);
  const reading = /^(zh|en)-(3d|text)-([0-9a-z]{1,5})$/.exec(view);
  if (!visit || !reading || !sequence || extra !== undefined) return null;
  const revision = Number.parseInt(visit[2], 36);
  const visibleTenths = Number.parseInt(reading[3], 36);
  if (revision < 1 || visibleTenths > maxVisibleTenths) return null;
  const entries = sequence === "none" ? [] : sequence.split("~");
  if (entries.length > maxVisitEvents) return null;
  const actions: VisitSnapshot["actions"] = [];
  let last = 0;
  for (const entry of entries) {
    const action = /^([0-9a-z]{1,5})_([a-z-]+)$/.exec(entry);
    if (!action || !validActions.has(action[2])) return null;
    const at = Number.parseInt(action[1], 36);
    if (at < last || at > visibleTenths) return null;
    last = at;
    actions.push({at, name: action[2] as VisitAction});
  }
  return {id:visit[1], revision, locale:reading[1] as VisitSnapshot["locale"],
    edition:reading[2] as VisitSnapshot["edition"], visibleTenths, actions};
}
