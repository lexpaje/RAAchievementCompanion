import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "@fontsource/press-start-2p/400.css";
import "@fontsource/jersey-10/400.css";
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
      <div className="page">
        <h1>Something went wrong</h1>
        <p>Your games are safe. The app couldn't show this screen: {this.state.problem}</p>
        <button className="main" onClick={() => location.reload()} autoFocus>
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
