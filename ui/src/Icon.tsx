import { useState } from "react";
import { picture } from "./api";
import { Cartridge } from "./Pixels";

/** The game's RetroAchievements icon, or a blank cartridge when there is none. */
export function Icon({ path }: { path: string | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className="tile">
      {path && path !== failed ? (
        <img src={picture(path)} alt="" width={48} height={48} onError={() => setFailed(path)} />
      ) : (
        <Cartridge />
      )}
    </span>
  );
}
