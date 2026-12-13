export type ArchiveJourneyItem = {
  period: string;
  project?: boolean;
  title: string;
  organization: string;
  summary: string;
  highlight?: string;
  caseStudy?: string;
  anchor?: string;
};

export type ArchiveJourneyProps = {
  heading: string;
  items: ArchiveJourneyItem[];
};

export function ArchiveJourney({heading, items}: ArchiveJourneyProps) {
  return (
    <section id="journey" className="adv-journey" aria-label={heading}>
      <h2 className="adv-journey__title">{heading}</h2>
      <ol className="adv-journey__list">
        {items.map((item) => (
          <li className="adv-journey__item" key={`${item.period}-${item.title}`}>
            {item.project ? <details>
              <summary>
                <span><span className="adv-sr-only">{item.period} · </span>{item.title}</span>
                <small>{item.organization}</small>
              </summary>
              <p id={item.anchor} className="adv-journey__summary">{item.summary}</p>
            </details> : <>
              <span className="adv-journey__date">{item.period}</span>
              <div className="adv-journey__body">
                <h3 className="adv-journey__role">{item.title}</h3>
                <p className="adv-journey__org">{item.organization}</p>
                <p className="adv-journey__summary">{item.summary}</p>
              </div>
            </>}
          </li>
        ))}
      </ol>
    </section>
  );
}
