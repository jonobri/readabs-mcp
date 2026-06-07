import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { homedir } from "os";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WORKER_PATH = join(__dirname, "..", "r", "worker.R");
const RSCRIPT = process.env.RSCRIPT_PATH ?? "Rscript";
const ABS_CACHE = process.env.READABS_CACHE_PATH ?? join(homedir(), ".readabs-mcp", "cache");

export interface RResult {
  error?: string;
  data?: unknown[];
  total_rows?: number;
  returned_rows?: number;
  truncated?: boolean;
  [key: string]: unknown;
}

export async function callR(
  command: string,
  params: Record<string, unknown>,
  timeoutMs = 120_000
): Promise<RResult> {
  return new Promise((resolve, reject) => {
    const proc = spawn(RSCRIPT, ["--no-save", "--no-restore", WORKER_PATH], {
      env: {
        ...process.env,
        ABS_CACHE_PATH: ABS_CACHE,
        R_READABS_PATH: ABS_CACHE,
      },
    });

    const payload = JSON.stringify({ command, params });
    let stdout = "";
    let stderr = "";

    proc.stdin.write(payload + "\n");
    proc.stdin.end();

    proc.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    proc.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });

    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error(`R worker timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);

    proc.on("close", (code) => {
      clearTimeout(timer);
      if (!stdout.trim()) {
        reject(new Error(`R worker produced no output (exit ${code}). stderr: ${stderr.trim()}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout) as RResult);
      } catch {
        reject(new Error(`R worker returned invalid JSON. stdout: ${stdout.slice(0, 500)}`));
      }
    });

    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`Failed to spawn Rscript: ${err.message}`));
    });
  });
}

export function mcpResult(r: RResult): { content: Array<{ type: "text"; text: string }>; isError?: true } {
  if (r.error) {
    return { content: [{ type: "text", text: `Error: ${r.error}` }], isError: true };
  }
  return { content: [{ type: "text", text: JSON.stringify(r, null, 2) }] };
}
