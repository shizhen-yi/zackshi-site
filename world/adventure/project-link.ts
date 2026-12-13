// Share the exhibit, never this tab's camera, trial input or debug flags.
export function projectPath(locale: string, id: string, text: boolean) {
  return `/${locale}?${text ? "text=1&" : ""}project=${id}`;
}

export function projectLink(locale: string, id: string, text: boolean) {
  return projectPath(locale,id,text)+(text?"#projects":"");
}

export function projectTitle(name: string) {
  return `${name} · Zack Shi`;
}
