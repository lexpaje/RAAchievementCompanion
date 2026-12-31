import { createRoot } from "react-dom/client";
import { App } from "./App";
import "@fontsource/press-start-2p/400.css";
import "@fontsource/jersey-10/400.css";
import "./styles.css";
import { startDevice } from "./device";

startDevice();

createRoot(document.getElementById("root")!).render(<App />);
