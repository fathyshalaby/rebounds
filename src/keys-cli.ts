import { newKeys } from "./signals.js";

// Prints fresh keys to paste into .env. Nothing is stored.
for (const [name, value] of Object.entries(newKeys())) console.log(`${name}=${value}`);
