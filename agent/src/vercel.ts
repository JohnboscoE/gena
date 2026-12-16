// Started by the schedule in vercel.json. It has no public address: only
// Vercel's scheduler can run it. Vercel's Node does not let older packages
// require newer ones, which the wallet libraries do, so the build bundles this
// file into one (npm run bundle) and api/agent.js serves that.

import { handleSchedule } from "@vercel/schedules";

// Asking the model and sending a move can take a while, and Vercel stops a run at 5 minutes.
export const POST = handleSchedule(async () => {
  const { oneRound } = await import("./hosted.js");
  await oneRound(140_000);
});
