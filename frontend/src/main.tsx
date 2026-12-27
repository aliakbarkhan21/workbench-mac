import { createRoot } from "react-dom/client";
import "./style.css";
import App from "./App";
import { goodbye } from "./lib";
createRoot(document.getElementById("root")!).render(<App />);
import "./bench.css";
addEventListener("pagehide", goodbye);
new SharedWorker(new URL("./presence.ts", import.meta.url), { type: "module" });
