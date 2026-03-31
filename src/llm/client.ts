import { spawn } from 'child_process';
import type { ZodType } from 'zod';

export interface LLMQueryResult<T> {
  success: boolean;
  data: T | null;
  error?: string;
}

/**
 * Builds the args array for the `claude -p` CLI invocation.
 */
export function buildClaudeCommand(prompt: string): string[] {
  return ['-p', '--output-format', 'json', '--no-session-persistence', prompt];
}

/**
 * Tries multiple JSON extraction strategies to parse an LLM response.
 * 1. Parse as JSON, check for `result` field (claude wraps in {result: "..."} with --output-format json),
 *    extract inner JSON, validate with schema.
 * 2. Direct validation.
 * 3. Regex extract {...} from raw text.
 * Returns null if nothing works.
 */
export function parseLLMResponse<T>(raw: string, schema: ZodType<T>): T | null {
  // Strategy 1: Parse outer JSON, extract `result` field, parse inner JSON
  try {
    const outer = JSON.parse(raw) as unknown;
    if (outer !== null && typeof outer === 'object' && 'result' in (outer as object)) {
      const resultField = (outer as Record<string, unknown>)['result'];
      if (typeof resultField === 'string') {
        try {
          const inner = JSON.parse(resultField) as unknown;
          const validated = schema.safeParse(inner);
          if (validated.success) {
            return validated.data;
          }
        } catch {
          // inner parse failed, fall through
        }
      } else {
        // result field might already be an object
        const validated = schema.safeParse(resultField);
        if (validated.success) {
          return validated.data;
        }
      }
    }

    // Strategy 2: Direct validation of the parsed outer JSON
    const validated = schema.safeParse(outer);
    if (validated.success) {
      return validated.data;
    }
  } catch {
    // outer parse failed, fall through to strategy 3
  }

  // Strategy 3: Regex extract first {...} block from raw text
  const match = raw.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const extracted = JSON.parse(match[0]) as unknown;
      const validated = schema.safeParse(extracted);
      if (validated.success) {
        return validated.data;
      }
    } catch {
      // extraction/parse failed
    }
  }

  return null;
}

/**
 * Spawns `claude` with args, captures stdout, parses with parseLLMResponse.
 * Timeout: 60s.
 */
export async function claudeQuery<T>(
  prompt: string,
  schema: ZodType<T>,
): Promise<LLMQueryResult<T>> {
  const args = buildClaudeCommand(prompt);

  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const child = spawn('claude', args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      resolve({ success: false, data: null, error: 'LLM query timed out after 60s' });
    }, 60_000);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) return;

      if (code !== 0) {
        resolve({
          success: false,
          data: null,
          error: `claude exited with code ${code}: ${stderr.trim()}`,
        });
        return;
      }

      const data = parseLLMResponse(stdout, schema);
      if (data !== null) {
        resolve({ success: true, data });
      } else {
        resolve({
          success: false,
          data: null,
          error: `Failed to parse LLM response: ${stdout.slice(0, 200)}`,
        });
      }
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      if (timedOut) return;
      resolve({ success: false, data: null, error: `Failed to spawn claude: ${err.message}` });
    });
  });
}
