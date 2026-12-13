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

export function profileLink(locale:string) {
  return `/${locale}?about=1`;
}

export function profileTitle(locale:string) {
  return locale==="zh" ? "师贞祎 · AI 产品经理 · Zack Shi" : "Zack Shi · AI Product Manager";
}
