import { app, pool } from "./server.js";
import { mulaiJadwalPortal } from "./portal_sync.js";
import { mulaiJadwalIntank } from "./intank.js";
const port = process.env.PORT || 3100;
app.listen(port, "0.0.0.0", () => console.log(`fuelcenter-api on :${port}`));
mulaiJadwalPortal(pool);
mulaiJadwalIntank(pool);
