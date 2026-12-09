import createAlive from "../alive/creature.js";
import { withGlow } from "./glow.mjs";

// The alive creature, unchanged, with the light of its body spilling into the dark around it.
// The glow follows loudness, dims in sleep and dulls under mud, as TRAITS.md in this folder sets out.
export default withGlow(createAlive);
