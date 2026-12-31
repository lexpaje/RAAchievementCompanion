import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow/700.css";
import "@fontsource/barlow-semi-condensed/500.css";
import "@fontsource/barlow-semi-condensed/600.css";
import "@fontsource/barlow-semi-condensed/700.css";
import "./styles.css";
import { startDevice } from "./device";

startDevice();

/** Shown instead of an empty window when a screen can't be drawn. */
class Safe extends Component<{ children: ReactNode }, { problem?: string }> {
  state: { problem?: string } = {};
  static getDerivedStateFromError = (e: unknown) => ({ problem: String(e) });
  render() {
    if (!this.state.problem) return this.props.children;
    return (
      <div className="opening">
        <h1>Something went wrong</h1>
        <p>Your games are safe. Tassei couldn't show this screen: {this.state.problem}</p>
        <button className="go lt" onClick={() => location.reload()} autoFocus>
          Start again
        </button>
      </div>
    );
  }
}

createRoot(document.getElementById("root")!).render(<Safe>
    <App />
  </Safe>,
);
