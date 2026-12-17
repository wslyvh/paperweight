import explorer from "./explorer.png";
import french from "./french.png";
import shades from "./shades.png";
import monocle from "./monocle.png";
import board from "./board.png";
import hearts from "./hearts.png";
import couture from "./couture.png";
import bag from "./bag.png";
import eraser from "./eraser.png";
import logo from "../../../../website/public/icon.png";
export const outfits = [
  { label: "Heart sunglasses", image: hearts },
  { label: "Couture hat", image: couture },
  { label: "Shopping bag", image: bag },
];
export function mascot(name: string) {
  switch (name) {
    case "Digital Archaeologist":
      return explorer;
    case "Eraser":
      return eraser;
    case "Newsletter Connoisseur":
      return french;
    case "Digital Hoarder":
      return board;
    case "Social Butterfly":
      return shades;
    case "Account Collector":
      return monocle;
    default:
      return logo;
  }
}
