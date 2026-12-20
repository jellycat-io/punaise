// Vercel's entry for the MCP server; vercel.json routes /mcp and the well-known paths here.
import { configFromEnv, createMcpHandler } from '../server/mcp.ts';

const handle = createMcpHandler(configFromEnv(process.env, (line) => console.log(`[mcp] ${line}`)));

// Every method the handler answers, so its own 405s and the metadata's preflight reach it
// rather than Vercel's default.
export const GET = handle;
export const HEAD = handle;
export const POST = handle;
export const OPTIONS = handle;
export const DELETE = handle;
