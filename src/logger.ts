import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SapConfig } from "./types.js";

export interface WireTraceEntry {
  ts: string;
  transport: "http" | "rfc";
  method: string;
  path: string;
  status: number;
  duration_ms: number;
  headers_names: string[];
  body_preview: string;
}

export class Logger {
  private readonly logFile?: string;
  private readonly wireTracePath?: string;
  private readonly activateTraceDir?: string;
  private readonly debugEnabled: boolean;

  constructor(config: Pick<SapConfig, "logFile" | "wireTrace" | "activateTrace" | "debug">) {
    this.logFile = config.logFile;
    this.debugEnabled = config.debug;

    if (config.wireTrace) {
      this.wireTracePath = path.join(os.homedir(), ".abapkit", "logs", "mcp_wire_trace.jsonl");
    }
    if (config.activateTrace) {
      this.activateTraceDir =
        process.platform === "win32"
          ? "C:\\tmp\\abapkit_activate_trace"
          : path.join(os.tmpdir(), "abapkit_activate_trace");
    }
  }

  log(message: string): void {
    const line = `[${new Date().toISOString()}] ${message}`;
    if (this.debugEnabled) {
      process.stderr.write(`${line}\n`);
    }
    if (this.logFile) {
      try {
        fs.mkdirSync(path.dirname(this.logFile), { recursive: true });
        fs.appendFileSync(this.logFile, `${line}\n`, "utf8");
      } catch {
        // Never break MCP stdio on log errors
      }
    }
  }

  debug(message: string): void {
    if (this.debugEnabled || this.logFile) {
      this.log(message);
    }
  }

  traceWire(entry: Omit<WireTraceEntry, "ts" | "body_preview"> & { body?: string }): void {
    if (!this.wireTracePath) return;
    try {
      fs.mkdirSync(path.dirname(this.wireTracePath), { recursive: true });
      const record: WireTraceEntry = {
        ts: new Date().toISOString(),
        transport: entry.transport,
        method: entry.method,
        path: entry.path,
        status: entry.status,
        duration_ms: entry.duration_ms,
        headers_names: entry.headers_names,
        body_preview: (entry.body ?? "").slice(0, 2000),
      };
      fs.appendFileSync(this.wireTracePath, `${JSON.stringify(record)}\n`, "utf8");
    } catch {
      // Ignore trace write failures
    }
  }

  traceActivation(label: string, payload: string): void {
    if (!this.activateTraceDir) return;
    try {
      fs.mkdirSync(this.activateTraceDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40);
      const file = path.join(this.activateTraceDir, `activate_${stamp}_${safeLabel}.log`);
      fs.writeFileSync(file, payload, "utf8");
    } catch {
      // Ignore trace write failures
    }
  }
}
