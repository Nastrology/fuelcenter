// Vercel entry: the whole Express app as one Vercel Function (vercel.json sends every path here).
// Project setting "Root Directory" = api. On the VPS nothing changes: src/index.js still listens on PORT.
export { app as default } from "../src/server.js";
