// Vercel's entry for the MCP server; vercel.json routes /mcp and the well-known paths here.
import { configFromEnv, createMcpHandler } from '../server/mcp.ts';

const handle = createMcpHandler(configFromEnv(process.env, (line) => console.log(`[mcp] ${line}`)));

export const GET = handle;
export const POST = handle;
