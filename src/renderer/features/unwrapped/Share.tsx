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
  const bg = ctx.createLinearGradient(0, 0, 1080, 1080);
  bg.addColorStop(0, "#1a1f27");
  bg.addColorStop(1, "#303949");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1080);
  ctx.fillStyle = "#bac7d224";
  for (let x = 510; x < 1080; x += 22)
    for (let y = 0; y < 780; y += 22) ctx.fillRect(x, y, 2, 2);
  for (let r = 125; r < 340; r += 65) {
    ctx.beginPath();
    ctx.arc(846, 393, r, 0, Math.PI * 2);
    ctx.strokeStyle = green + "50";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.drawImage(img, 626, 173, 440, 440);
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
  text("Paperweight Unwrapped", 96, 43);
  text("2026", 96, 35, green, 922, 100, true);
  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = i < card.rank ? green : green + "33";
    ctx.fillRect(64 + i * 23, 211, 18, 14);
  }
  text(
    `LVL ${card.rank} · ${card.level.toUpperCase()}`,
    270,
    28,
    green,
    64,
    575,
    true,
  );
  const title = ("The " + card.name).split(" ");
  const last = title.pop()!;
  text(title.join(" "), 390, 88, ink, 64, 580);
  text(last, 490, 88, green, 64, 576);
  let line = "",
    y = 630;
  ctx.font = "43px UW";
  for (const word of card.quip.split(" ")) {
    if (line.endsWith(".") || ctx.measureText(line + " " + word).width > 925) {
      text(line, y, 43);
      line = "";
      y += 55;
    }
    line += (line ? " " : "") + word;
  }
  text(line, y, 43);
  ctx.fillStyle = "#ffffff30";
  ctx.fillRect(64, 759, 950, 2);
  text(card.emails, 851, 51, green);
  text("EMAILS", 898, 24, soft, 64, 280, true);
  text(card.weight, 851, 51, green, 390);
  text("ON PAPER", 898, 24, soft, 390, 265, true);
  if (card.badge) {
    text(card.badge, 851, 38, green, 681, 330);
    text("ACHIEVEMENT", 898, 24, soft, 681, 330, true);
  }
  text(link, 1014, 31, soft, 64, 950, true);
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
        height="1080"
        ref={canvas}
        aria-label={[
          "Paperweight Unwrapped 2026",
          card.name,
          `Level ${card.rank}: ${card.level}`,
          card.quip,
          card.emails + " emails",
          card.weight + " on paper",
          card.badge,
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
