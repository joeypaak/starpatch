import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getTitlebarHeight } from "./api/client";
import { App } from "./App";
import "./index.css";

async function mount() {
  const height = await getTitlebarHeight().catch(() => 28);
  document.documentElement.style.setProperty("--titlebar-height", `${height}px`);
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void mount();
