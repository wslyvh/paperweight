import { mascot, outfits } from "./mascot";
import { PII_LABELS } from "@shared/pii-query";
import { ArrowRight, ArrowLeft, Trophy, RotateCcw } from "lucide-react";
import type { Unwrapped } from "@shared/ipc";
import logo from "../../../../website/public/icon.png";

import { useEffect, useRef, useState } from "react";
import { identityCard, privacy } from "./cards";
import { birthdayEra, score } from "./scoring";

import { Share } from "./Share";
import "./story.css";
const memories: Record<string, string> = {
  "Feed Your Neopet": "When did you last feed your Neopet?",
  "Myspace Top 8": "Who made your Myspace Top 8?",
  "Foursquare: Almost Mayor": "Did you ever make mayor on Foursquare?",
  "Hyves: Krabbels": "Remember krabbels on Hyves?",
  "ICQ: Uh-oh!": "Can you still hear ICQ’s “Uh-oh!”?",
};
const fmt = (n: number) => n.toLocaleString("en-US");
export default function UnwrappedDialog({
  email,
  close,
}: {
  email: string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [result, setResult] = useState<
    Awaited<ReturnType<typeof window.api.getUnwrapped>> | "error"
  >();
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    let active = true,
      finished = false;
    async function load() {
      setResult(undefined);
      try {
        const value = await window.api.getUnwrapped(email);
        if (active) {
          finished = !!value && typeof value === "object";
          setResult(value);
        }
      } catch {
        if (active) setResult("error");
      }
    }
    const unsub = window.api.onSyncProgress((status) => {
      if (finished) return;
      if (status.running) setResult("syncing");
      else void load();
    });
    void load();
    return () => {
      active = false;
      unsub();
      el.close();
    };
  }, [email]);
  const ready = result && typeof result === "object";
  const waiting = result === "syncing";
  return (
    <dialog
      ref={dialog}
      className="unwrap"
      data-theme="dim"
      aria-label="Paperweight Unwrapped"
      onCancel={close}
    >
      {ready ? (
        <Story data={result} close={close} />
      ) : (
        <section className="uw-wait" role="status">
          <button className="uw-close" onClick={close}>
            Close
          </button>
          <img src={logo} alt="" />
          <small>Paperweight Unwrapped 2026</small>
          <h1>
            {waiting
              ? "Syncing your inbox…"
              : result === null
                ? "No mail to unwrap"
                : result === "error"
                  ? "Couldn’t open your inbox"
                  : "Unwrapping your inbox…"}
          </h1>
          <p>
            {waiting
              ? "You can close this while Paperweight finishes syncing and analyzing your mail."
              : result === undefined
                ? null
                : "Select Refresh or Reconnect in Paperweight, then try again."}
          </p>
          {(waiting || result === undefined) && (
            <progress className="progress progress-primary w-56" />
          )}
        </section>
      )}
    </dialog>
  );
}
function Story({ data: d, close }: { data: Unwrapped; close: () => void }) {
  const [step, go] = useState(0),
    [answers, guess] = useState<Record<string, number | null>>({});
  const [rotation, rotate] = useState(() => Math.floor(Math.random() * 3));

  const { privateStory, ...summary } = d;
  const {
    birthday,
    years,
    firsts: milestonesByYear,
    longest,
    singles,
    comeback,
    top,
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
  const identity = score(summary, counts);
  const [outfit, wear] = useState(outfits[0]);
  const shopping = identity.name === "Shopaholic";
  const image = shopping ? outfit.image : mascot(identity.name);
  const { name, reason, badges: milestones, rank, level, kg } = identity;
  const phones =
    details.find((row) => row.type === "phone")?.matchedPhones ?? 0;
  const [peak, runner] = [...years].sort((a, b) => b.count - a.count);
  const record =
    peak?.year === 2026 &&
    d.first < 2025 &&
    runner &&
    peak.count > runner.count;
  const badges = [
    ...(record ? ["Personal Best"] : []),
    ...milestones,
    ...privateStory.memories,
  ].slice(0, 4);
  const experience = (
    <b className="uw-level">
      <span aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <i key={i} style={{ opacity: i < rank ? 1 : 0.2 }} />
        ))}
      </span>
      LVL {rank} · {level}
    </b>
  );
  const mass = kg < 1 ? Math.round(kg * 1000) : Math.round(kg),
    unit = kg < 1 ? "g" : "kg";
  const volume = fmt(mass) + " " + unit;
  function choices(scene: string, ns: number[], suffix = "") {
    const shift = (rotation + Number(scene === "Paperweight")) % ns.length;
    return (
      <div className="uw-options">
        {ns
          .slice(shift)
          .concat(ns.slice(0, shift))
          .map((n) => (
            <button key={n} onClick={() => guess({ ...answers, [scene]: n })}>
              {suffix ? fmt(n) : n}
              {suffix}
            </button>
          ))}
      </div>
    );
  }
  const stats = (rows: [string, number][]) => (
    <div className="uw-stats">
      {rows.map(([k, n]) => (
        <div key={k}>
          <strong>{fmt(n)}</strong>
          {k}
        </div>
      ))}
    </div>
  );
  const cleanup: [string, number][] = [];
  if (d.unsub) cleanup.push(["lists unsubscribed", d.unsub]);
  if (d.cleaned) cleanup.push(["emails cleaned up", d.cleaned]);
  const height = Math.min(46, 8 + Math.sqrt(kg) * 1.25);
  const activeYear = d.first === 2026 ? "This year" : `${d.first} – 2026`;
  const art = (paper = false, portrait = false) => (
    <div className={"uw-art " + (paper ? "stack" : "")} aria-hidden>
      <i />
      <i />
      <i />
      <div
        className="uw-stone"
        style={
          portrait
            ? { backgroundImage: `url(${image})`, inset: "2%" }
            : undefined
        }
      />
      {paper && (
        <div className="uw-pages">
          {Array.from({ length: 22 }, (_, j) => (
            <div
              key={j}
              style={{ transform: `rotate(${(((j * 7) % 11) - 5) * 0.4}deg)` }}
            />
          ))}
        </div>
      )}
    </div>
  );
  const firsts = milestonesByYear.filter((row, i, all) =>
    all.findIndex((other) => other.name === row.name) === i,
  );
  const memory = privateStory.memories.map((key) => memories[key]).find(Boolean);
  const era = birthdayEra(d.first);
  const answer = answers["Time capsule"];
  const massGuess = answers.Paperweight;
  const yearGuess = answers["Busiest year"];
  const links = [
    longest && [
      "Never gonna give you up",
      `${longest.name} emailed you in ${longest.year} and again in 2026.`,
    ],
    top && [
      "Most persistent",
      `${top.name} sent ${fmt(top.count)} promotions.`,
    ],
    comeback && [
      "The comeback",
      `${comeback.name} returned after ${comeback.gap} years of silence.`,
    ],
    singles > 0 && [
      singles === 1 ? "One-night stand" : "One-night stands",
      `${fmt(singles)} ${singles === 1 ? "company" : "companies"} emailed you once. That was it.`,
    ],
  ].filter((pair): pair is string[] => !!pair);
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
      id: "Time capsule",
      accent: "var(--color-info)",
      quiz: d.first < 2026,
      title:
        d.first < 2026 && answer === undefined
          ? "Time capsule"
          : "Your internet birthday",
      body:
        d.first < 2026 && answer === undefined ? (
          <>
            <h1>
              How far back does your <em>inbox go?</em>
            </h1>
            {choices("Time capsule", [
              d.first,
              Math.min(2026, d.first + 3),
              d.first - 4,
            ])}
          </>
        ) : (
          <>
            <h1>
              <em>
                {new Date(birthday).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                  timeZone: "UTC",
                })}
              </em>
            </h1>
            <p>
              {answer == null
                ? ""
                : answer === d.first
                  ? d.relics
                    ? "w00t! "
                    : "Nailed it! "
                  : `You guessed ${answer}. `}
              <strong>{era.title}</strong>
              <br />
              {era.joke}
            </p>
            {experience}
          </>
        ),
      art: art(),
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
          <svg
            aria-hidden="true"
            viewBox="0 0 270 110"
            fill="none"
            className="uw-plane"
          >
            <path
              d="M3 95C60 121 150 56 105 49C61 42 100 130 201 46"
              stroke="currentColor"
              strokeDasharray="5 7"
              strokeWidth="2"
              strokeLinecap="round"
              opacity=".6"
            />
            <g stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
              <path
                d="M182 34L259 6L230 74L214 49L182 34Z"
                fill="currentColor"
                fillOpacity=".15"
              />
              <path
                d="M214 49L259 6L203 44L201 62L218 55"
                fill="currentColor"
                fillOpacity=".25"
              />
              <path d="M201 62L214 49" />
            </g>
          </svg>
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
      id: "Busiest year",
      hidden: years.length < 3 || peak?.count === runner?.count,
      accent: "var(--color-accent)",
      quiz: true,
      body:
        yearGuess === undefined ? (
          <>
            <h1>
              Which year was your <em>busiest?</em>
            </h1>
            {choices("Busiest year", [
              peak.year,
              ...years
                .filter((x) => x.year !== peak.year)
                .slice(-2)
                .map((x) => x.year),
            ])}
          </>
        ) : (
          <>
            <h1>
              <em>{peak.year}</em>
              <br />
              {fmt(peak.count)} emails
            </h1>
            <p>
              {yearGuess === null
                ? ""
                : yearGuess === peak.year
                  ? "Spot on! "
                  : `You guessed ${yearGuess}. `}
              {record
                ? `A new record, up ${Math.round((peak.count / runner.count - 1) * 100)}% on ${runner.year}.`
                : `What happened in ${peak.year}?`}
            </p>
          </>
        ),
      art:
        yearGuess === undefined ? (
          art()
        ) : (
          <div className="uw-history">
            <div
              className="uw-years"
              role="img"
              aria-label={history
                .map((x) => `${x.year}: ${x.count}`)
                .join(", ")}
            >
              {history.map((x) => (
                <i
                  key={x.year}
                  title={`${x.year}: ${fmt(x.count)}`}
                  style={{
                    height: x.count
                      ? `${Math.max(1, (100 * x.count) / peak.count)}%`
                      : "0%",
                    opacity: x === peak ? 1 : 0.35,
                  }}
                />
              ))}
            </div>
            <div className="uw-axis">
              <span>{d.first}</span>
              <span>2026</span>
            </div>
            <div className="uw-ledger">
              {history.length >= 4 && quiet && quiet.count < peak.count && (
                <div>
                  Quietest full year · {quiet.year}
                  <strong>{fmt(quiet.count)}</strong>
                </div>
              )}
              <div>
                Annual average
                <strong>{fmt(identity.average)}</strong>
              </div>
              {peak.year !== 2026 && (
                <div>
                  In 2026<strong>{fmt(d.yearMail)}</strong>
                </div>
              )}
            </div>
          </div>
        ),
    },
    {
      id: "Paper trail",
      title: "Your digital footprint",
      accent: "var(--color-info)",
      body: (
        <>
          <h1>
            Quite the <em>paper trail</em>
          </h1>
          {stats([
            ["emails", d.emails],
            ["companies", d.companies],
            ["accounts", d.accounts],
            ["mailing lists", d.lists],
          ])}
          {d.first < 2026 && <p>{fmt(d.yearMail)} emails in 2026.</p>}
        </>
      ),
      art: (
        <div className="dots">
          <strong>{activeYear}</strong>
          <div>
            {Array.from({ length: Math.min(d.companies, 144) }, (_, i) => (
              <i key={i} style={{ animationDelay: i * 5 + "ms" }} />
            ))}
          </div>
        </div>
      ),
    },
    {
      id: "Paperweight",
      accent: "var(--color-primary)",
      quiz: true,
      title: massGuess === undefined ? "Take a guess" : "Your internet weight",
      body:
        massGuess === undefined ? (
          <>
            <h1>
              Chat, how heavy is <em>my inbox?</em>
            </h1>
            <p>One sheet per email.</p>
            {choices(
              "Paperweight",
              [
                mass < 2 ? 3 : Math.max(1, Math.floor(mass / 4)),
                mass < 2 ? 2 : Math.round(mass * 3),
                mass,
              ],
              " " + unit,
            )}
          </>
        ) : (
          <>
            <h1 className="uw-big">
              <em>{volume}</em>
            </h1>
            <h2>
              {kg > 100
                ? "We’re going to need a bigger paperweight."
                : kg < 1
                  ? "A light read."
                  : "That’s a lot of paperwork."}
            </h2>
            <p>
              {massGuess === null
                ? ""
                : massGuess === mass
                  ? "Spot on!"
                  : `You guessed ${fmt(massGuess)} ${unit}.`}{" "}
            </p>
          </>
        ),
      art: art(massGuess !== undefined),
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
          {links.map(([label, body]) => (
            <div key={label}>
              <span>
                <small>{label}</small>
                {body}
              </span>
            </div>
          ))}
        </div>
      ),
    },
    {
      id: "Known breaches",
      title: "Your data travelled more than you did this year.",
      accent: "var(--color-secondary)",
      hidden: !breaches?.count,
      body: breaches && (
        <>
          <h1>
            <em>
              {breaches.count} {breaches.count === 1 ? "company" : "companies"}
            </em>{" "}
            in breach records
          </h1>
          <p>These companies have emailed you.</p>
        </>
      ),
      art: (
        <div className="uw-ledger">
          <small>From Have I Been Pwned</small>
          {breaches?.examples.map(({ year, name }, i) => (
            <div key={i}>
              <strong>{year}</strong>
              {name}
            </div>
          ))}
        </div>
      ),
    },
    {
      id: "Personal data",
      title: `${details.length} ${details.length === 1 ? "data type" : "data types"}`,
      accent: "var(--color-primary)",
      hidden: !details.length,
      body: (
        <>
          {phones ? (
            <>
              <h1>
                Call me, <em>maybe?</em>
              </h1>
              <p>
                Your phone number appeared in emails from {phones}{" "}
                {phones === 1 ? "company" : "companies"}.
              </p>
            </>
          ) : (
            <>
              <h1>
                <em>Personal data</em> in your inbox
              </h1>
              <p>How many companies included these details in their emails?</p>
            </>
          )}
        </>
      ),
      art: (
        <div className="uw-ledger">
          {details.map(({ type, companies: total, matchedPhones }) => {
            const companies = matchedPhones || total;
            return (
              <div
                key={type}
                className={
                  matchedPhones ? "justify-between uw-phone" : "justify-between"
                }
              >
                {matchedPhones
                  ? "Your phone number"
                  : type === "postal_code"
                    ? "Postal code"
                    : PII_LABELS[type]}
                <strong>
                  {companies} {companies === 1 ? "company" : "companies"}
                </strong>
              </div>
            );
          })}
        </div>
      ),
    },
    {
      id: "Cleanup",
      accent: "var(--color-primary)",
      hidden: !cleanup.length,
      body: (
        <>
          <h1>
            Taking <em>it back</em>
          </h1>
          {stats(cleanup)}
        </>
      ),
      art: art(),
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
          <p>{reason}</p>
          {experience}
          <div className="uw-badges">
            {badges.map((b) => (
              <span key={b}>
                <Trophy size={17} />
                {b}
              </span>
            ))}
          </div>
        </>
      ),
      art: shopping ? (
        <div className="uw-wardrobe">
          {art(false, true)}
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
        art(false, true)
      ),
    },
    {
      id: "Share",
      accent: "var(--color-primary)",
      body: (
        <Share
          image={image}
          card={identityCard(summary, counts, identity, {
            breached: breaches?.count, phones, singles, promotions: top?.count,
          })}
        />
      ),
    },
  ].filter((s) => !s.hidden);
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    main.current?.focus();
  }, [step, answers]);
  const current = scenes[step];
  const { id: scene, accent } = current;
  const asking = current.quiz && answers[scene] === undefined;
  function next() {
    if (asking) {
      guess({ ...answers, [scene]: null });
      return;
    }
    if (scene === "Share") {
      guess({});

      rotate((rotation + 1) % 3);
      go(0);
    } else go(step + 1);
  }
  return (
    <section
      style={
        { "--tone": accent, "--stack": height + "%" } as React.CSSProperties
      }
    >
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
        {scene === "Share" ? (
          current.body
        ) : (
          <>
            <article>
              <small>{current.title ?? scene}</small>
              {current.body}
            </article>
            {current.art}
          </>
        )}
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
                : asking
                  ? "Skip question"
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
