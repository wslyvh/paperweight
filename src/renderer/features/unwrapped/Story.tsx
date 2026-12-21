import { mascot, outfits } from "./mascot";
import { PII_LABELS } from "@shared/pii-query";
import { ArrowRight, ArrowLeft, Trophy, RotateCcw } from "lucide-react";
import type { Unwrapped } from "@shared/ipc";

import { useEffect, useRef, useState } from "react";
import { identityCard, privacy } from "./cards";
import { birthdayEra, milestoneFor, score } from "./scoring";

import { Share } from "./Share";

const visibleRelics = 10;
const memoryPrompts: Record<string, string> = {
  Neopets: "When did you last feed your Neopet?",
  Myspace: "Who made your Myspace Top 8?",
  Foursquare: "Did you ever make mayor on Foursquare?",
  Hyves: "Remember krabbels on Hyves?",
  ICQ: "Can you still hear ICQ’s “Uh-oh!”?",
  Skype: "Remember the Skype ringtone?",
  "Last.fm": "Still scrobbling?",
  GeoCities: "Is your homepage still under construction?",
};

function relationshipName(name: string) {
  return name.replace(/^.*@/, "").replace(/,? LLC$/, "");
}

const fmt = (n: number) => n.toLocaleString("en-US");
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 0,
});
const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

interface ActivityProps {
  counts: number[];
  labels: string[];
}

function Activity({ counts, labels }: ActivityProps) {
  const max = Math.max(...counts);
  const descriptions = counts.map((n, i) => `${labels[i]}: ${fmt(n)}`);
  return (
    <>
      <div className="uw-years" role="img" aria-label={descriptions.join(", ")}>
        {counts.map((n, i) => (
          <i
            key={labels[i]}
            title={descriptions[i]}
            style={{
              height: n ? `${Math.max(1, (100 * n) / max)}%` : "0%",
              opacity: n === max ? 1 : 0.4,
            }}
          />
        ))}
      </div>
      <div className="uw-axis">
        <span>{labels[0]}</span>
        <span>{labels[labels.length - 1]}</span>
      </div>
    </>
  );
}

interface TotalsProps {
  companies: number;
  accounts: number;
  lists: number;
  incidents?: number;
  annual?: boolean;
}

function Totals({ companies, accounts, lists, incidents, annual }: TotalsProps) {
  return (
    <div className="uw-ledger uw-values">
      <div>{annual ? "New companies" : "Companies"}<strong>{fmt(companies)}</strong></div>
      <div>{annual ? "New accounts" : "Accounts"}<strong>{fmt(accounts)}</strong></div>
      <div>{annual ? "New mailing lists" : "Mailing lists"}<strong>{fmt(lists)}</strong></div>
      {incidents !== undefined && (
        <div>Known breaches<strong>{fmt(incidents)}</strong></div>
      )}
    </div>
  );
}

interface StoryProps {
  data: Unwrapped;
  close: () => void;
}

export default function Story({ data: d, close }: StoryProps) {
  const [step, go] = useState(0);
  const { privateStory, ...summary } = d;
  const {
    birthday,
    years,
    firsts: milestonesByYear,
    memories,
    longest,
    singles,
    comeback,
    top,
    recap,
    breaches,
    details,
  } = privateStory;
  const history = Array.from(
    { length: 2027 - d.first },
    (_, i) =>
      years.find((x) => x.year === d.first + i) ?? {
        year: d.first + i,
        count: 0,
      },
  );
  const counts = history.map((x) => x.count);
  const monthlyActivity = d.yearMail > 0 && (
    <Activity
      counts={recap.months}
      labels={recap.months.map((_, i) => month.format(Date.UTC(2026, i)))}
    />
  );
  const identity = score(summary);
  const [outfit, wear] = useState(outfits[0]);
  const shopping = identity.name === "Shopaholic";
  const image = shopping ? outfit.image : mascot(identity.name);
  const { name, quip, level, kg } = identity;
  const phoneRow = details.find((row) => row.type === "phone");
  const phones = phoneRow?.matchedPhones ?? 0;
  const [peak, runner] = [...years].sort((a, b) => b.count - a.count);
  const milestone = milestoneFor(d.first);
  const [showAllRelics, setShowAllRelics] = useState(false);
  const mass = kg < 1 ? Math.round(kg * 1000) : Math.round(kg),
    unit = kg < 1 ? "g" : "kg";
  const volume = fmt(mass) + " " + unit;
  const art = (portrait = false) => (
    <div className="uw-art" aria-hidden>
      <i />
      <i />
      <i />
      <div
        className="uw-stone"
        style={portrait ? { backgroundImage: `url(${image})`, inset: "2%" } : undefined}
      />
    </div>
  );
  const firsts = milestonesByYear.filter((row, i, all) =>
    all.findIndex((other) => other.name === row.name) === i,
  );
  const memory = memories.slice(0, 3).map((service) => memoryPrompts[service]).find(Boolean)
    ?? (memories.length ? `Remember ${memories[0]}?` : undefined);
  const era = birthdayEra(d.first);
  const links = [
    longest && {
      label: "Never gonna give you up",
      text: <>{relationshipName(longest.name)} · Together since <em>{longest.year}</em></>,
    },
    top && {
      label: "The stalker",
      text: <>{relationshipName(top.name)} sent <em>{fmt(top.count)}</em> promotions.</>,
    },
    comeback && {
      label: "The comeback",
      text: <>{relationshipName(comeback.name)} returned after <em>{comeback.gap} years</em>.</>,
    },
    singles > 0 ? {
      label: singles === 1 ? "One-night stand" : "One-night stands",
      text: <><em>{fmt(singles)}</em> {singles === 1 ? "company" : "companies"} emailed you only once.</>,
    } : null,
  ].filter((link) => link !== null);
  const quiet = history
    .slice(1, -1)
    .reduce<(typeof history)[number] | undefined>(
      (low, x) => (!low || x.count < low.count ? x : low),
      undefined,
    );
  const scenes = [
    {
      id: "Welcome",
      accent: "var(--color-primary)",
      title: "",
      body: (
        <>
          <h1>
            Your digital life,
            <br />
            <em>unwrapped</em>
          </h1>
          <p>{privacy}</p>
        </>
      ),
      art: art(),
    },
    {
      id: "Your digital footprint",
      accent: "var(--color-accent)",
      body: (
        <>
          <h1>
            <em>{fmt(d.emails)}</em><br />
            {d.emails === 1 ? "email" : "emails"} since {d.first}
          </h1>
          <p>That’s {volume} of paper at one sheet per email.</p>
        </>
      ),
      art: (
        <div className="uw-history">
          {d.first === 2026 && monthlyActivity}
          <Totals
            companies={d.companies}
            accounts={d.accounts}
            lists={d.lists}
            incidents={privateStory.incidents}
          />
        </div>
      ),
    },
    {
      id: "Busiest year",
      title: "Your digital footprint",
      hidden: years.length < 2 || peak.count === runner?.count,
      accent: "var(--color-accent)",
      body: (
        <h1>
          <em>{peak.year}</em> was your busiest year
        </h1>
      ),
      art: (
        <div className="uw-history">
          <Activity counts={counts} labels={history.map((x) => String(x.year))} />
          <div className="uw-ledger uw-values">
            <div>
              Busiest · {peak.year}
              <strong>{fmt(peak.count)}</strong>
            </div>
            {quiet && (
              <div>
                Quietest · {quiet.year}
                <strong>{fmt(quiet.count)}</strong>
              </div>
            )}
            <div>Annual average<strong>{fmt(identity.average)}</strong></div>
          </div>
        </div>
      ),
    },
    {
      id: "2026 in numbers",
      hidden: d.first === 2026,
      title: "Your digital footprint",
      accent: "var(--color-accent)",
      body: (
        <h1>
          <em>{fmt(d.yearMail)}</em><br />
          {d.yearMail === 1 ? "email" : "emails"} in 2026
        </h1>
      ),
      art: (
        <div className="uw-history">
          {monthlyActivity}
          <Totals
            annual
            companies={recap.companies}
            accounts={recap.accounts}
            lists={recap.lists}
            incidents={recap.incidents}
          />
        </div>
      ),
    },
    {
      id: "Your internet birthday",
      accent: "var(--color-info)",
      body: (
        <>
          <h1>
            <em>
              {new Date(birthday).toLocaleDateString("en-GB", {
                day: "numeric",
                month: "long",
                timeZone: "UTC",
              })}
            </em>
            <br />{d.first}
          </h1>
          {milestone && (
            <p>Your inbox predates {milestone}.</p>
          )}
        </>
      ),
      art: (
        <div className="uw-era">
          <h2>{era.title}</h2>
          <p>{era.joke}</p>
        </div>
      ),
    },
    {
      id: "Internet firsts",
      hidden: firsts.length < 2 && !(firsts.length && memory),
      accent: "var(--color-info)",
      title: "",
      body: (
        <>
          <h1>
            Your internet <em>firsts</em>
          </h1>
          {memory && <p>{memory}</p>}
        </>
      ),
      art: (
        <div className="uw-ledger">
          {firsts.map(({ label, name, year }) => (
            <div key={label}>
              <strong>{year}</strong>
              <span>
                <small>{label}</small>
                {name}
              </span>
            </div>
          ))}
        </div>
      ),
    },
    {
      id: "Relationships",
      title: "",
      hidden: !links.length,
      accent: "var(--color-secondary)",
      body: (
        <h1>
          Your inbox <em>relationships</em>
        </h1>
      ),
      art: (
        <div className="uw-ledger">
          {links.map(({ label, text }) => (
            <div key={label}>
              <span>
                <small>{label}</small>
                {text}
              </span>
            </div>
          ))}
        </div>
      ),
    },
    {
      id: "Known breaches",
      accent: "var(--color-secondary)",
      hidden: !breaches?.count,
      body: breaches && (
        <>
          <h1>
            <em>{fmt(breaches.count)} {breaches.count === 1 ? "company" : "companies"}</em>{" "}
            {breaches.count === 1 ? "was" : "were"} breached
          </h1>
          <p>Your data travelled more than you did this year.</p>
        </>
      ),
      art: breaches && (
        <div className="uw-ledger uw-values">
          <div>
            <span><small>First breach</small>{breaches.first.name}</span>
            <strong>{breaches.first.year}</strong>
          </div>
          {(privateStory.incidents ?? 0) > 1 && (
            <div>
              <span><small>Most recent</small>{breaches.latest.name}</span>
              <strong>{breaches.latest.year}</strong>
            </div>
          )}
          <div>
            <span><small>Biggest breach</small>{breaches.biggest.name}</span>
            <strong title={`${fmt(breaches.biggest.accounts)} accounts`}>
              {compact.format(breaches.biggest.accounts)}
            </strong>
          </div>
          {breaches.critical && (
            <div><span><small>Most critical</small>{breaches.critical}</span></div>
          )}
          <cite>Source · Have I Been Pwned</cite>
        </div>
      ),
    },
    {
      id: "Personal data",
      accent: "var(--color-primary)",
      hidden: !details.length,
      body: phones ? (
        <>
          <h1>Call me, <em>maybe?</em></h1>
          <p>
            Your number appeared in emails from {fmt(phones)} {phones === 1 ? "company" : "companies"}.
          </p>
        </>
      ) : (
        <>
          <h1>Your data <em>gets around.</em></h1>
          {phoneRow && <p>Call me, maybe?</p>}
        </>
      ),
      art: (
        <div className="uw-ledger uw-values">
          <small>Companies</small>
          {details.map(({ type, companies: total, matchedPhones }) => {
            const companies = matchedPhones || total;
            return (
              <div
                key={type}
                className={matchedPhones ? "uw-phone" : undefined}
              >
                {matchedPhones
                  ? "Your phone number"
                  : type === "postal_code"
                    ? "Postal code"
                    : type === "credit_card"
                      ? "Payment card"
                      : PII_LABELS[type]}
                <strong>{fmt(companies)}</strong>
              </div>
            );
          })}
        </div>
      ),
    },
    {
      id: "Cleanup",
      accent: "var(--color-primary)",
      title: "Your digital cleanup",
      hidden: !d.unsub && !d.cleaned,
      body: <h1>Taking <em>it back</em></h1>,
      art: (
        <div className="uw-ledger uw-values">
          {d.cleaned > 0 && <div>Emails deleted<strong>{fmt(d.cleaned)}</strong></div>}
          {d.unsub > 0 && <div>Mailing lists left<strong>{fmt(d.unsub)}</strong></div>}
        </div>
      ),
    },
    {
      id: "Personality",
      accent: "var(--color-primary)",
      title: "Your internet personality",
      body: (
        <>
          <h1>
            The <em>{name}</em>
          </h1>
          <p>{quip}</p>
          {name !== "Digital Archaeologist" && (
            <div className="uw-collection">{identity.reason}</div>
          )}
          <div className="uw-generation"><Trophy size={17} />{level}</div>
          {memories.length > 0 && (
            <div className="uw-collection">
              {fmt(memories.length)} internet {memories.length === 1 ? "relic" : "relics"} collected
              <div className="uw-badges">
                {memories.slice(0, showAllRelics ? memories.length : visibleRelics).map((service) => (
                  <span key={service}>{service}</span>
                ))}
                {memories.length > visibleRelics && (
                  <button
                    aria-expanded={showAllRelics}
                    onClick={() => setShowAllRelics(!showAllRelics)}
                  >
                    {showAllRelics ? "Show less" : `+${memories.length - visibleRelics} more`}
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      ),
      art: shopping ? (
        <div className="uw-wardrobe">
          {art(true)}
          <div
            className="uw-outfits"
            role="group"
            aria-label="Choose your look"
          >
            {outfits.map((look) => (
              <button
                key={look.label}
                title={look.label}
                aria-pressed={outfit === look}
                onClick={() => wear(look)}
              >
                <img alt={look.label} src={look.image} />
              </button>
            ))}
          </div>
        </div>
      ) : (
        art(true)
      ),
    },
    {
      id: "Share",
      title: "Your Unwrapped card",
      accent: "var(--color-primary)",
      body: (
        <>
          <h1>Share your <em>personality</em></h1>
          <p>Copy or download your card, then add it to your post.</p>
        </>
      ),
      art: (
        <Share
          image={image}
          card={identityCard(summary, counts, identity, {
            months: recap.months, breached: breaches?.count, phones, singles, promotions: top?.count,
          })}
        />
      ),
    },
  ].filter((s) => !s.hidden);
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    main.current?.focus();
  }, [step]);
  const current = scenes[step];
  const { id: scene, accent } = current;
  function next() {
    go(scene === "Share" ? 0 : step + 1);
  }
  return (
    <section style={{ "--tone": accent } as React.CSSProperties}>
      <header>
        Paperweight <span>Unwrapped</span> <small>2026</small>
        <button className="uw-close" onClick={close}>
          Close
        </button>
      </header>
      <div className="uw-progress">
        {scenes.map(({ id: s }, i) => (
          <button
            title={s}
            aria-label={s}
            aria-current={i === step ? "step" : undefined}
            key={s}
            className={i <= step ? "lit" : ""}
            onClick={() => go(i)}
          />
        ))}
      </div>
      <main
        ref={main}
        tabIndex={-1}
        aria-live="polite"
        key={step}
        data-scene={scene}
      >
        <article>
          {current.title !== "" && <small>{current.title ?? scene}</small>}
          {current.body}
        </article>
        {current.art}
      </main>
      <footer>
        {step > 0 ? (
          <button onClick={() => go(step - 1)}>
            <ArrowLeft size={18} /> Back
          </button>
        ) : (
          <span />
        )}
        <button className="primary" onClick={next}>
          {scene === "Share" ? (
            <>
              <RotateCcw size={17} /> Replay
            </>
          ) : (
            <>
              {!step
                ? "Unwrap my inbox"
                : step === scenes.length - 2
                  ? "See my card"
                  : "Next"}{" "}
              <ArrowRight size={19} />
            </>
          )}
        </button>
      </footer>
    </section>
  );
}
