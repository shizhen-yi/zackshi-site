import Image from "next/image";
import {getTranslations, setRequestLocale} from "next-intl/server";
import {AdventureRoot} from "@/components/adventure/AdventureRoot";
import {ArchiveJourney, type ArchiveJourneyItem} from "@/components/adventure/ArchiveJourney";
import {WorldPreview, type Project} from "@/components/world/WorldPreview";
import "@/components/world/field-index.css";
import {ContactLinks} from "@/components/world/ContactLinks";
import {surveyedTrails} from "@/world/adventure/trail-chart-data";
import {landmarks} from "@/world/content";

export default async function HomePage({params, searchParams}: {params: Promise<{locale: string}>; searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const {locale} = await params;
  setRequestLocale(locale);
  const [t, about, portfolio] = await Promise.all([getTranslations("world"), getTranslations("about"), getTranslations("projects")]);
  const items = portfolio.raw("openSource.items") as (Omit<Project, "id"> & {image:string})[];
  const projects = landmarks.map(landmark => ({...items.find(item => item.href === landmark.href)!, id: landmark.id}));
  const query=await searchParams;
  function fieldIndex(showJourney = false, aboutOnly = false) {
    return (
      <section className={`field-index${aboutOnly ? " field-index--about" : ""}`}>
        <div className="index-heading">
          {!aboutOnly && <small>{t("title")}</small>}
          {showJourney || aboutOnly
            ? <p className="index-heading__archive-kicker">{about("intro")}</p>
            : <><h1>Zack Shi</h1><p>{about("intro")}</p></>}
        </div>
        {!aboutOnly && showJourney && <ArchiveJourney heading={about("journey.heading")} items={about.raw("journey.items") as ArchiveJourneyItem[]} />}
        {aboutOnly ? <><h2>{t("contact")}</h2><ContactLinks /></> : <>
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
              <Image src={`/images/projects/${project.id}-relic.webp`} alt="" width={1280} height={720} sizes="(min-width: 901px) 352px, 768px" />
              {showJourney && <button type="button" data-work-preview={project.id}>
                {locale==="en" ? "Try example" : "体验作品"}<span className="adv-sr-only"> {project.name}</span>
              </button>}
            </figure>
          </div>
        </article>)}</div>
        <h2 id="contact">{t("contact")}</h2>
        <ContactLinks />
        </>}
      </section>
    );
  }
  return query.original==="1" || query.stage || query.review
    ? <WorldPreview locale={locale} projects={projects}>{fieldIndex()}</WorldPreview>
    : <AdventureRoot locale={locale} projects={projects} trails={surveyedTrails} initialTextEdition={query.text !== undefined} archive={fieldIndex(true)}>{fieldIndex(false, true)}</AdventureRoot>;
}
