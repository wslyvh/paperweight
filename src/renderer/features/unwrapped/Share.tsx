import { useEffect, useRef, useState } from "react";
import { Copy, Download, Mail } from "lucide-react";
import { drafts, link, type identityCard } from "./cards";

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
  const ctx = canvas.getContext("2d")!,
    green = "#9fe88d",
    ink = "#e1edf1",
    soft = "#b2ccd6";
  const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
  bg.addColorStop(0, "#1a1f27");
  bg.addColorStop(1, "#303949");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.fillStyle = "#bac7d224";
  for (let x = 510; x < 1080; x += 22)
    for (let y = 0; y < 540; y += 22) ctx.fillRect(x, y, 2, 2);
  for (let r = 125; r < 340; r += 65) {
    ctx.beginPath();
    ctx.arc(815, 324, r, 0, Math.PI * 2);
    ctx.strokeStyle = green + "50";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.drawImage(img, 610, 119, 410, 410);
  function text(
    s: string,
    y: number,
    size: number,
    color = ink,
    x = 64,
    width = 950,
    mono = false,
  ) {
    ctx.fillStyle = color;
    ctx.font = `${size}px ${mono ? "UWmono" : "UW"}`;
    ctx.fillText(s, x, y, width);
  }
  const { accent, activity, badges } = card;
  text("Paperweight Unwrapped", 92, 42);
  text("2026", 92, 36, green, 928, 90, true);
  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = i < card.rank ? green : green + "33";
    ctx.fillRect(64 + i * 23, 179, 18, 14);
  }
  text(`LVL ${card.rank} · ${card.level.toUpperCase()}`, 235, 28, green, 64, 560, true);
  const title = "The " + card.name;
  const split = title.lastIndexOf(" ");
  if (title.length > 14) {
    text(title.slice(0, split), 322, 74, accent, 64, 566);
    text(title.slice(split + 1), 401, 74, accent, 64, 566);
  } else {
    text(title, 362, title.length > 10 ? 78 : 106, accent, 64, 566);
  }
  const quote = `“${card.quip}”`;
  const sentence = quote.indexOf(". ");
  const cut = sentence > 0 ? sentence + 1 : quote.length > 33 ? quote.lastIndexOf(" ", Math.ceil(quote.length / 2) + 2) : -1;
  if (cut > 0) {
    const y = title.length > 14 ? 464 : 434;
    text(quote.slice(0, cut), y, 38, ink, 64, 564);
    text(quote.slice(cut + 1), y + 46, 38, ink, 64, 564);
  } else {
    text(quote, title.length > 14 ? 473 : 438, 42, ink, 64, 564);
  }
  ctx.textAlign = "center";
  const step = Math.min(140, 952 / activity.length);
  const width = step * 0.7;
  ctx.fillStyle = accent;
  activity.forEach((value, i) => {
    if (!value) return;
    const x = 540 + (i - (activity.length - 1) / 2) * step;
    const h = Math.max(5, value * 1.68);
    ctx.beginPath();
    ctx.roundRect(x - width / 2, 730 - h, width, h, 5);
    ctx.fill();
  });
  const span = (activity.length - 1) * step / 2;
  if (activity.length > 1) {
    text(String(2027 - activity.length), 777, 28, soft, 540 - Math.min(440, span), 90, true);
    text("2026", 777, 28, soft, 540 + Math.min(440, span), 90, true);
  }
  const label = activity.length === 1 ? "INBOX ACTIVITY · 2026" : "INBOX ACTIVITY";
  text(label, span < 200 ? 818 : 777, 28, soft, 540, 800, true);
  const y = (span < 200 ? 906 : 878) + (badges.length ? 0 : 25);
  [card.emails, card.weight, card.accounts].forEach((value, i) => {
    const x = 210 + 330 * i;
    text(value, y, 58, ink, x, 300);
    text(["EMAILS", "ON PAPER", "ACCOUNTS"][i], y + 47, 29, soft, x, 300, true);
  });
  text(card.fact, badges.length ? 1038 : 1080, 47, accent, 540);
  const pills = badges.map(b => `🏆 ${b}`);
  ctx.font = "28px UW";
  const widths = pills.map(p => ctx.measureText(p).width + 44);
  const total = widths.reduce((sum, w) => sum + w + 16, -16);
  ctx.save();
  ctx.translate(540, 1140);
  ctx.scale(Math.min(1, 960 / Math.max(1, total)), 1);
  let x = -total / 2;
  pills.forEach((pill, i) => {
    const w = widths[i];
    ctx.beginPath();
    ctx.roundRect(x, -37, w, 74, 37);
    ctx.fillStyle = "#303a49";
    ctx.strokeStyle = "#627183";
    ctx.fill();
    ctx.stroke();
    text(pill, 9, 28, ink, x + w / 2);
    x += w + 16;
  });
  ctx.restore();
  text(link, 1295, 30, soft, 540);
}
export function Share({ card, image }: { card: Card; image: string }) {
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
          `Level ${card.rank}: ${card.level}`,
          card.quip,
          card.emails + " emails",
          card.weight + " on paper",
          card.accounts + " accounts",
          card.fact,
          ...card.badges,
          link,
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
