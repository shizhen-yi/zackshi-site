import type {Metadata} from "next";
import {hasLocale} from "next-intl";
import {routing} from "@/i18n/routing";
import {profileLink, profileTitle, projectPath, projectTitle} from "@/world/adventure/project-link";
import Image from "next/image";
import {getTranslations, setRequestLocale} from "next-intl/server";
import {AdventureRoot} from "@/components/adventure/AdventureRoot";
import {ArchiveJourney, type ArchiveJourneyItem} from "@/components/adventure/ArchiveJourney";
import {WorldPreview, type Project} from "@/components/world/WorldPreview";
import "@/components/world/field-index.css";
import {ContactLinks} from "@/components/world/ContactLinks";
import {prologueParticleCount} from "@/world/adventure/formation";
import {surveyedTrails} from "@/world/adventure/trail-chart-data";
import {landmarks} from "@/world/content";

type Query = Record<string, string | string[] | undefined>;
type Props = {params: Promise<{locale: string}>; searchParams: Promise<Query>};

function legacyView(query: Query) {
  return query.original==="1" || query.stage || query.review;
}

function profileRequest(query: Query) {
  const project=Array.isArray(query.project)?query.project[0]:query.project;
  return !legacyView(query) && query.text===undefined && query.about==="1" && !landmarks.some(item=>item.id===project);
}

function catalogue(items: (Omit<Project, "id"> & {image:string})[]) {
  return landmarks.map(landmark => ({...items.find(item => item.href === landmark.href)!, id: landmark.id}));
}

export async function generateMetadata({params, searchParams}: Props): Promise<Metadata> {
  const {locale} = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const query = await searchParams;
  const t = await getTranslations({locale, namespace:"meta"});
  const id = Array.isArray(query.project) ? query.project[0] : query.project;
  const project = id && !legacyView(query)
    ? catalogue((await getTranslations({locale, namespace:"projects"})).raw("openSource.items")).find(p=>p.id===id)
    : undefined;
  const profile = profileRequest(query);
  const url = (lang:string) => project ? projectPath(lang, project.id, query.text!==undefined) : profile ? profileLink(lang) : `/${lang}`;
  const title = project ? projectTitle(project.name) : profile ? profileTitle(locale) : t("title");
  const description = profile ? (await getTranslations({locale,namespace:"about"}))("intro") : project?.summary ?? t("description");
  const cover = project?.id ?? (profile ? "profile" : null);
  const image = cover ? `/images/projects/social/${cover}-${locale}.jpg` : `/images/og-image-${locale}.jpg?v=emerald-star-valley`;
  const alt = project ? `${title} · ${project.type}` : profile ? t("profileImageAlt") : t("socialImageAlt");
  return {
    title, description,
    alternates: {canonical:url(locale), languages:{"zh-CN":url("zh"), "en-US":url("en")}},
    openGraph: {
      type:"website", url:url(locale), siteName:"Zack Shi", title, description,
      locale:locale==="zh" ? "zh_CN" : "en_US",
      images:[{url:image, width:1200, height:630, alt}],
    },
    twitter: {card:"summary_large_image", title, description, images:[{url:image, alt}]},
  };
}

export default async function HomePage({params, searchParams}: Props) {
  const {locale} = await params;
  setRequestLocale(locale);
  const [t, about, portfolio] = await Promise.all([getTranslations("world"), getTranslations("about"), getTranslations("projects")]);
  const projects = catalogue(portfolio.raw("openSource.items"));
  const demos = locale==="en"
    ? {painbomber:"Set a 3s reminder", zhiji:"Split a note", virtualpad:"Play together"}
    : {painbomber:"试试 3 秒提醒", zhiji:"把便签拆成日程", virtualpad:"双人闯关"};
  const query=await searchParams;
  const textEdition=query.text !== undefined;
  const journey = about.raw("journey.items") as ArchiveJourneyItem[];
  function fieldIndex(showJourney = false) {
    const journal=showJourney && textEdition;
    const contact=<><h2 id="contact">{t("contact")}</h2><ContactLinks /></>;
    return (
      <section className="field-index">
        {!journal && <div className="index-heading">
          <small>{t("title")}</small>
          {!showJourney && <h1>Zack Shi</h1>}
          <p>{about("intro")}</p>
        </div>}
        {showJourney && <ArchiveJourney heading={about("journey.heading")} items={journey} />}
        <h2 id="projects">{portfolio("openSource.title")}</h2>
        <div className="field-works">{projects.map((project, i) => <article key={project.id} className="field-work">
          <span className="entry-number">0{i + 1}</span>
          <div className="field-work__body">
            <div className="field-work__head">
              {project.image && <Image className="field-work__icon" src={project.image} alt="" width={46} height={46} />}
              <div><small>{project.type}</small><h3><a href={project.href} target="_blank" rel="noreferrer" data-visit-project={project.id}>{project.name} ↗</a></h3></div>
            </div>
            <p>{project.summary}</p>
            <figure className="field-work__plate">
              <Image src={`/images/projects/${project.id}-relic.webp`} alt="" width={1280} height={720} sizes="(min-width: 801px) 720px, 100vw" />
              {showJourney && <button type="button" data-work-preview={project.id}>
                <span className="adv-sr-only">{locale==="en" ? "Try example" : "体验作品"} {project.name} · </span>
                {demos[project.id]}
              </button>}
            </figure>
          </div>
        </article>)}</div>
        {showJourney ? <footer className="field-contact">
          {journal && <Image className="field-contact__scene" src="/images/adventure/finale-beacon-awakened.webp"
            alt="" width={1280} height={720} sizes="(min-width: 1200px) 680px, 56vw" />}
          <div>{contact}</div>
          <Image className="field-contact__qr" src="/images/generated-ui/wechat-qr.png" alt={locale==="en"?"WeChat QR code":"微信二维码"} width={112} height={112} unoptimized />
        </footer> : contact}
      </section>
    );
  }
  // Send the desktop count as a number so reading an exhibit never imports Three.js.
  return legacyView(query)
    ? <WorldPreview locale={locale} projects={projects}>{fieldIndex()}</WorldPreview>
    : <AdventureRoot locale={locale} projects={projects} trails={surveyedTrails} desktopParticles={prologueParticleCount(false)} initialTextEdition={textEdition} initialProfile={profileRequest(query)} archive={fieldIndex(true)}>
        <ol className="adv-route" aria-label={about("journey.heading")}>
          {journey.map(item => item.highlight && <li key={item.organization}>
            <h3><a href={`/${locale}?text=1#${item.caseStudy ?? "journey"}`} target="_blank" rel="noopener noreferrer">
              {item.organization} <span aria-hidden="true">↗</span>
              <span className="adv-sr-only">{locale==="en"?" · Read case study in a new tab":" · 在新标签页查看项目详情"}</span>
            </a></h3>
            <p>{item.highlight}</p>
          </li>)}
        </ol>
      </AdventureRoot>;
}
