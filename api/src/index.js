import { app } from "./server.js";
const port = process.env.PORT || 3100;
app.listen(port, "0.0.0.0", () => console.log(`fuelcenter-api on :${port}`));
