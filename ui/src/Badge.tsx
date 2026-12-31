import { picture, type Achievement } from "./api";

export const Badge = ({ of: a, size = 48 }: { of: Pick<Achievement, "badge">; size?: number }) => (
  <img className="badge" src={picture(`/Badge/${a.badge}.png`)} alt="" width={size} height={size} loading="lazy" />
);
