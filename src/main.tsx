import { isTauri } from "@tauri-apps/api/core";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import "./ui/styles.css";

// The web view's own menu (Back, Reload and so on) does not belong in an app.
if (isTauri()) {
  window.addEventListener("contextmenu", (e) => {
    if (!(e.target as Element).closest("input, textarea")) e.preventDefault();
  });
}

createRoot(document.getElementById("root")!).render(<App />);
