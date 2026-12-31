import { useState } from "react";
import { picture } from "./api";

/** The game's RetroAchievements icon, or its first letter when there is none. */
export function Icon({ path, title }: { path: string | null; title: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  return path && path !== failed ? (
    <img className="icon-tile" src={picture(path)} alt="" width={40} height={40} onError={() => setFailed(path)} />
  ) : (
    <span className="icon-tile" aria-hidden>
      {[...title][0]?.toUpperCase()}
    </span>
  );
}
