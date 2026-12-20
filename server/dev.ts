// The MCP server on this machine: `bun run mcp`. Vercel serves the same handler from api/mcp.ts.
import { configFromEnv, createMcpHandler } from './mcp.ts';

const port = Number(process.env.MCP_PORT ?? 8787);
const handle = createMcpHandler(configFromEnv(process.env, (line) => console.log(`[mcp] ${line}`)));
Bun.serve({ hostname: '127.0.0.1', port, fetch: handle });
console.log(`[mcp] http://127.0.0.1:${port}/mcp`);
