import { useEffect, useRef, useState } from "react";
import { Copy, Download, Mail } from "lucide-react";
import { drafts, link, privacy, type identityCard } from "./cards";

const closing = "Keep the memories. Delete the clutter.";

type Card = ReturnType<typeof identityCard>;
const icons: Record<string, string> = {
  X: "M18.9 2H22l-7.5 8.6L23 22h-6.7l-5.2-6.9L5 22H2l7.7-8.8L1.5 2h6.9l4.7 6.3L18.9 2ZM17.4 20h1.9L7.3 4H5.4Z",
  Bluesky:
    "M12 11C10 7 5 2 2 2 0 2 0 4 1 10c.4 2 2 3 6 3-7 1-3 6 0 8 2 1 4-2 5-5 1 3 3 6 5 5 3-2 7-7 0-8 4 0 5.6-1 6-3 1-6 1-8-1-8-3 0-8 5-10 9Z",
  Telegram:
    "M2 11 21 3q2-1 1 3l-3 15q-.3 1-2 .2l-7-5 8-9-11 7-5-1.6q-2-.7 0-1.4",
  WhatsApp:
    "M12 1a11 11 0 1 1-5.3 20.6L1 23l1.5-5.5A11 11 0 0 1 12 1Zm0 2a9 9 0 0 0-7.4 14l-.8 3.2 3.3-.8A9 9 0 1 0 12 3ZM8 6.8q1-.5 1.5.5l1 2.4-1.2 1.6q1.4 2.6 4 3.5l1.5-1.7 3 1.5q0 3-3.1 3-4-.7-7.5-5.8Q5 8.5 8 6.8Z",
};

async function draw(canvas: HTMLCanvasElement, card: Card, image: string) {
  const img = new Image();
  img.src = image;
  await Promise.all([
    img.decode(),
    document.fonts.load("36px UW"),
    document.fonts.load("26px UWmono"),
  ]);
  if (!canvas.isConnected) return;
  const ctx = canvas.getContext("2d")!;
  const { accent, activity, facts, monthly } = card;
  ctx.textAlign = "left";
  const ink = "#eef5f7";
  const soft = "#bdd0db";
  const muted = "#9eb4c2";
  const green = "#a3e891";
  const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
  bg.addColorStop(0, "#1a1f27");
  bg.addColorStop(1, "#2c3543");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1350);

  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    width = 952,
    mono = false,
  ) {
    const family = mono ? "UWmono" : "UW";
    ctx.font = `${size}px ${family}`;
    const measured = ctx.measureText(value).width;
    if (measured > width) ctx.font = `${size * width / measured}px ${family}`;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
    return ctx.measureText(value).width;
  }

  // Keep the orbit behind the mascot, clear of the headline and activity chart.
  const orbit = ctx.createRadialGradient(813, 345, 70, 813, 345, 320);
  orbit.addColorStop(0, accent + "32");
  orbit.addColorStop(1, accent + "00");
  ctx.fillStyle = orbit;
  ctx.fillRect(0, 0, 1080, 680);
  for (const [radius, angle] of [[145, 1], [190, -0.75], [235, 3.9]]) {
    ctx.beginPath();
    ctx.arc(813, 345, radius, 0, 2 * Math.PI);
    ctx.strokeStyle = accent + "42";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(813 + radius * Math.cos(angle), 345 + radius * Math.sin(angle), 6, 0, 2 * Math.PI);
    ctx.fillStyle = accent;
    ctx.fill();
  }
  ctx.drawImage(img, 573, 105, 480, 480);

  const brand = text("Paperweight ", 64, 82, 37);
  text("Unwrapped", 64 + brand, 82, 37, green);
  text("2026", 936, 82, 32, green, 80, true);

  const title = "The " + card.name;
  const split = title.lastIndexOf(" ");
  const lines = [title.slice(0, split), title.slice(split + 1)];
  ctx.font = "96px UW";
  const widest = Math.max(...lines.map(line => ctx.measureText(line).width));
  const size = 96 * Math.min(1, 490 / widest);
  text(card.level.toUpperCase(), 64, 202, 28, accent, 510, true);
  text(lines[0], 64, 307, size);
  text(lines[1], 64, 307 + size, size, accent);

  ctx.font = "38px UW";
  const quote: string[] = [];
  for (const word of card.quip.split(" ")) {
    const last = quote.length - 1;
    const next = last < 0 ? word : `${quote[last]} ${word}`;
    if (last < 0 || quote[last].endsWith(".") || ctx.measureText(next).width > 540) quote.push(word);
    else quote[last] = next;
  }
  quote.forEach((line, i) => text(line, 64, 467 + i * 47, 38, soft, 540));

  ctx.textAlign = "center";
  // Move the entire activity block down when there are fewer facts.
  const baseline = 737 + (3 - facts.length) * 32;
  const step = 952 / activity.length;
  const width = Math.min(step * 0.72, 90);
  const edge = Math.max(monthly ? 64 : 39, step / 2);
  text(monthly ? "JAN 2026" : String(2027 - activity.length), 64 + edge, baseline - 99, 25, muted, 128, true);
  text(monthly ? "DEC 2026" : "2026", 1016 - edge, baseline - 99, 25, muted, 128, true);
  activity.forEach((value, i) => {
    if (!value) return;
    const x = 64 + (i + 0.5) * step;
    const h = Math.max(5, value * 0.75);
    ctx.beginPath();
    ctx.roundRect(x - width / 2, baseline - h, width, h, [5, 5, 0, 0]);
    ctx.fillStyle = value === 100 ? accent : accent + "63";
    ctx.fill();
  });

  const tint = ctx.createLinearGradient(0, baseline, 0, baseline + 155);
  tint.addColorStop(0, accent + "18");
  tint.addColorStop(1, accent + "00");
  ctx.fillStyle = tint;
  ctx.fillRect(64, baseline, 952, 155);
  [card.emails, card.accounts, card.lists].forEach((value, i) => {
    const x = 540 + (i - 1) * 317;
    text(value, x, baseline + 71, 54, ink, 295);
    text(["EMAILS", "ACCOUNTS", "MAILING LISTS"][i], x, baseline + 112, 25, soft, 294, true);
  });

  ctx.textAlign = "left";
  facts.forEach(([lead, detail, tail], i) => {
    const y = 1016 + (3 - facts.length) * 16 + (i - (facts.length - 1) / 2) * 55;
    ctx.font = "37px UW";
    const line = [lead, detail, tail].filter(Boolean).join(" ");
    const left = 540 - ctx.measureText(line).width / 2;
    const start = left + text(lead ? lead + " " : "", left, y, 37, soft);
    const end = start + text(detail, start, y, 37, accent);
    if (tail) text(" " + tail, end, y, 37, soft);
  });

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff28";
  ctx.fillRect(64, 1128, 952, 2);
  text(closing, 540, 1203, 43);
  text(link, 540, 1258, 33, green, 952, true);
  text(privacy, 540, 1306, 29, soft);
}

interface ShareProps {
  card: Card;
  image: string;
}

export function Share({ card, image }: ShareProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState("");
  useEffect(() => {
    let active = true;
    draw(canvas.current!, card, image).then(
      () => {
        if (active) setReady(true);
      },
      () => {
        if (active) setNote("Could not render your card");
      },
    );
    return () => {
      active = false;
    };
  }, [card, image]);
  async function exportImage(copy: boolean) {
    const source = canvas.current;
    if (!source || busy || !ready) return;
    setBusy(true);
    setNote("");
    try {
      const blob = await new Promise<Blob>((resolve, reject) =>
        source.toBlob((b) => (b ? resolve(b) : reject()), "image/png"),
      );
      if (!source.isConnected) return;
      if (copy) {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": blob }),
        ]);
        setNote("Copied");
        return;
      }
      const a = document.createElement("a");
      a.download = "Paperweight-Unwrapped-2026.png";
      a.href = URL.createObjectURL(blob);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } catch {
      setNote(copy ? "Try downloading instead" : "Could not download");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="uw-share">
      <canvas
        width="1080"
        height="1350"
        ref={canvas}
        aria-label={[
          "Paperweight Unwrapped 2026",
          card.name,
          card.level,
          card.quip,
          card.emails + " emails",
          card.accounts + " accounts",
          card.lists + " mailing lists",
          ...card.facts.map((parts) => parts.filter(Boolean).join(" ")),
          closing,
          link,
          privacy,
        ]
          .filter(Boolean)
          .join(" · ")}
      />
      <div>
        <button
          className="primary"
          disabled={!ready || busy}
          onClick={() => exportImage(true)}
        >
          <Copy size={18} />
          <span aria-live="polite">
            {note === "Copied" ? note : "Copy image"}
          </span>
        </button>
        <button
          title="Download PNG"
          aria-label="Download PNG"
          disabled={!ready || busy}
          onClick={() => exportImage(false)}
        >
          <Download size={19} />
        </button>
        <div className="uw-social">
          {Object.entries(drafts(card.name)).map(([target, url]) => (
            <button
              key={target}
              title={`Open ${target} draft`}
              aria-label={`Open ${target} draft`}
              onClick={() => window.api.openExternal(url)}
            >
              {target === "Email" ? (
                <Mail size={21} />
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="currentColor"
                  fillRule="evenodd"
                  aria-hidden
                >
                  <path d={icons[target]} />
                </svg>
              )}
            </button>
          ))}
        </div>
      </div>
      {note && note !== "Copied" && <span role="alert">{note}</span>}
    </div>
  );
}
