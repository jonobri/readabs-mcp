import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerAbsTools } from "./tools.js";

async function main(): Promise<void> {
  const server = new McpServer({
    name: "readabs-mcp",
    version: "1.0.0",
  });

  registerAbsTools(server);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error("readabs MCP server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
