// Vercel's entry for the GitHub App's routes; vercel.json routes /github/* here. Without the App's
// settings (previews), every route answers that the App is not set up.
import { configFromEnv, createGithubHandler, notSetUp } from '../server/github.ts';

const config = configFromEnv(process.env, (line) => console.log(`[github] ${line}`));
const handle = config ? createGithubHandler(config) : async () => notSetUp();

export const GET = handle;
export const POST = handle;
