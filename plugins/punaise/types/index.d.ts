// The plugin's state contract: what it keeps with a conversation.

/** The five counts Punaise takes for a model. */
export type Count = {
  input: number;
  output: number;
  cache_write_5m: number;
  cache_write_1h: number;
  cache_read: number;
};
/** A claim that takes counts, and the MCP server, as tool names spell it, that made it. */
export type Claim = { id: string; server: string; totals: Record<string, Count> };

declare module 'claude-code' {
  interface PluginState {
    punaise: { claims: Shaped<Claim[]> };
  }
}
