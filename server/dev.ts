// The MCP server and the GitHub App's routes on this machine: `bun run mcp`. Vercel serves the same
// handlers from api/mcp.ts and api/github.ts; Vite's dev server forwards /github here.
import { configFromEnv as githubConfig, createGithubHandler, notSetUp } from './github.ts';
import { configFromEnv, createMcpHandler } from './mcp.ts';

const port = Number(process.env.MCP_PORT ?? 8787);
const mcp = createMcpHandler(configFromEnv(process.env, (line) => console.log(`[mcp] ${line}`)));
const github = githubConfig(process.env, (line) => console.log(`[github] ${line}`));
const githubRoutes = github ? createGithubHandler(github) : async () => notSetUp();
Bun.serve({
  hostname: '127.0.0.1',
  port,
  fetch: (req) => (new URL(req.url).pathname.startsWith('/github/') ? githubRoutes(req) : mcp(req)),
});
console.log(`[mcp] http://127.0.0.1:${port}/mcp${github ? `, GitHub App routes on /github/` : ''}`);
