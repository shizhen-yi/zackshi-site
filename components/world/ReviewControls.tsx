"use client";

import {useTranslations} from "next-intl";
import "./review-controls.css";

export type ReviewControlsProps = {
  locale: string;
  currentQuery?: string;
  basePath?: string;
  nameVariant?: string;
  landVariant?: string;
  meridianVariant?: string;
  focus?: ReviewFocus;
};
export type ReviewFocus = "name" | "land" | "meridian";

const names = ["gravity", "magnetic", "orbital"] as const;
const lands = ["ridges", "rift", "terraces"] as const;
const meridians = ["engraved", "armillary", "vernier"] as const;

export function ReviewControls({locale, currentQuery = "", basePath = `/${locale}`, nameVariant, landVariant, meridianVariant, focus = "name"}: ReviewControlsProps) {
  const t = useTranslations("world.review");
  const groups = {name: {title: t("name.title"), phrase: t("name.phrase"), items: names, active: nameVariant, label: (key: string) => t(`name.${key}`)}, land: {title: t("land.title"), phrase: t("land.phrase"), items: lands, active: landVariant, label: (key: string) => t(`land.${key}`)}, meridian: {title: t("meridian.title"), phrase: t("meridian.phrase"), items: meridians, active: meridianVariant, label: (key: string) => t(`meridian.${key}`)}} as const;
  const group = groups[focus];
  return <aside className="review-controls" aria-label={t("label")}>
    <div className="review-heading"><span>{t("label")}</span><a href={`/${locale}?replay=1`}>{t("exit")}</a></div>
    <nav className="review-tabs" aria-label={t("modules")}>{(["name", "land", "meridian"] as const).map(item => <a key={item} className={focus === item ? "is-active" : ""} aria-current={focus === item ? "page" : undefined} href={reviewLink(basePath, currentQuery, item, groups[item].active ?? groups[item].items[0])}>{groups[item].title}</a>)}</nav>
    <ReviewGroup title={group.title} phrase={group.phrase} items={group.items} active={group.active} label={group.label} basePath={basePath} currentQuery={currentQuery} query={focus}/>
  </aside>;
}

function reviewLink(basePath: string, currentQuery: string, focus: ReviewFocus, value: string) {
  const params = new URLSearchParams(currentQuery.replace(/^\?/, ""));
  params.set("review", "1");
  params.set("replay", "1");
  params.set("reviewFocus", focus);
  params.set(focus, value);
  return `${basePath}?${params.toString()}`;
}

function ReviewGroup({title, phrase, items, active, label, basePath, currentQuery, query}: {title: string; phrase: string; items: readonly string[]; active?: string; label: (key: string) => string; basePath: string; currentQuery: string; query: ReviewFocus}) {
  return <section className="review-group"><div className="review-group-title"><strong>{title}</strong><small>{phrase}</small></div><div className="review-options">{items.map(item => <a key={item} className={active === item || (!active && item === items[0]) ? "is-active" : ""} aria-current={active === item ? "page" : undefined} href={reviewLink(basePath, currentQuery, query, item)}>{label(item)}</a>)}</div></section>;
}
