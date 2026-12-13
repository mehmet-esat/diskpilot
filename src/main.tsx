import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

// Sistem tema tercihini ilk boyamadan önce uygula (yanıp sönme olmasın)
try {
  const raw = localStorage.getItem("diskpilot.settings.v1");
  const t = raw ? (JSON.parse(raw).theme as string) : "system";
  const dark = t === "dark" || (t !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
} catch {
  /* yok say */
}

// Sağ tık menüsü (Geri, Yenile, İncele) masaüstü uygulamasında gösterilmez
window.addEventListener("contextmenu", (e) => {
  const t = e.target as HTMLElement;
  if (!t.closest(".selectable, input, textarea")) e.preventDefault();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
