#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { ADTClient } from "./adt/client.js";
import { loadConfig } from "./config.js";
import { Logger } from "./logger.js";
import { ALL_TOOLS, CORE_TOOL_NAMES, META_TOOLS } from "./tools/catalog.js";
import { dispatchTool } from "./tools/dispatcher.js";
import { WEB_TOOLS, dispatchWebTool, isWebTool } from "./web/tools.js";

const config = loadConfig();
const logger = new Logger(config);
const adtClient = new ADTClient(config, logger);

// Documentation / web / lint tools never need a SAP connection, so they are always visible.
const visibleTools = config.leanTools
  ? [
      ...ALL_TOOLS.filter((t) => CORE_TOOL_NAMES.includes(t.name)),
      ...META_TOOLS,
      ...WEB_TOOLS,
    ]
  : [...ALL_TOOLS, ...WEB_TOOLS];

const server = new Server(
  { name: "mcp-abap-adt", version: "1.0.0" },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return { tools: visibleTools };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const toolName = request.params.name;
  const toolArgs = (request.params.arguments ?? {}) as Record<string, unknown>;
  logger.debug(`[MCP] CallTool ${toolName}`);
  const result = isWebTool(toolName)
    ? await dispatchWebTool(toolName, toolArgs)
    : await dispatchTool(adtClient, toolName, toolArgs);
  return {
    content: result.content,
    isError: result.isError,
  };
});

let shuttingDown = false;
async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.log("[MCP] Shutting down...");
  await adtClient.cleanup();
}

process.on("SIGINT", () => {
  void shutdown().finally(() => process.exit(0));
});
process.on("SIGTERM", () => {
  void shutdown().finally(() => process.exit(0));
});
process.on("beforeExit", () => {
  void shutdown();
});
process.on("uncaughtException", (err) => {
  logger.log(`[MCP] Fatal uncaught exception: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  void shutdown().finally(() => process.exit(1));
});

async function main(): Promise<void> {
  await adtClient.initialize();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  logger.log(
    `[MCP] ABAPKIT MCP ready (lean=${config.leanTools}, visibleTools=${visibleTools.length}, totalCatalog=${ALL_TOOLS.length}, authMode=${config.authMode}, helperPackage=${config.helperPackage})`,
  );
}

main().catch((err) => {
  logger.log(`[MCP] Fatal startup error: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  process.exit(1);
});
