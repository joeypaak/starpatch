import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getTitlebarHeight } from "./api/client";
import { App } from "./App";
import { isWindows } from "./lib/platform";
import "./index.css";

async function mount() {
  document.documentElement.dataset.platform = isWindows ? "windows" : "macos";
  const height = await getTitlebarHeight().catch(() => 28);
  document.documentElement.style.setProperty("--titlebar-height", `${height}px`);
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void mount();
