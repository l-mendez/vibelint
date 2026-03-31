import { readFile } from 'node:fs/promises';
import {
  ClaudeCodeEventSchema,
  type ClaudeCodeEvent,
  type NormalizedSession,
  type NormalizedMessage,
  type ModelUsage,
} from '../schemas/index.js';

const FILE_TOOL_NAMES = new Set(['Edit', 'Write', 'MultiEdit']);

function normalizeContent(content: unknown): unknown[] {
  if (typeof content === 'string') {
    return [{ type: 'text', text: content }];
  }
  if (Array.isArray(content)) return content;
  return [];
}

function extractTextContent(content: unknown): string {
  const blocks = normalizeContent(content);
  return blocks
    .filter((block): block is { type: 'text'; text: string } =>
      typeof block === 'object' &&
      block !== null &&
      (block as Record<string, unknown>)['type'] === 'text'
    )
    .map(block => block.text)
    .join('\n');
}

function extractToolCalls(content: unknown): Array<{ name: string; input: unknown }> {
  const blocks = normalizeContent(content);
  return blocks
    .filter((block): block is { type: 'tool_use'; name: string; input: unknown } =>
      typeof block === 'object' &&
      block !== null &&
      (block as Record<string, unknown>)['type'] === 'tool_use'
    )
    .map(block => ({ name: block.name, input: block.input }));
}

function extractFilePath(input: unknown): string | null {
  if (typeof input !== 'object' || input === null) return null;
  const obj = input as Record<string, unknown>;
  const candidate = obj['file_path'] ?? obj['file'];
  if (typeof candidate === 'string') return candidate;
  return null;
}

export function parseJsonlLine(line: string): ClaudeCodeEvent | null {
  try {
    const parsed: unknown = JSON.parse(line);
    const result = ClaudeCodeEventSchema.safeParse(parsed);
    if (!result.success) return null;
    return result.data;
  } catch {
    return null;
  }
}

export async function parseSessionFile(filePath: string): Promise<NormalizedSession | null> {
  let raw: string;
  try {
    raw = await readFile(filePath, 'utf-8');
  } catch {
    return null;
  }

  const lines = raw.split('\n').filter(line => line.trim().length > 0);
  const events = lines.map(parseJsonlLine).filter((e): e is ClaudeCodeEvent => e !== null);

  if (events.length === 0) return null;

  // Find first user event for session metadata
  const firstUserEvent = events.find(e => e.type === 'user');
  if (!firstUserEvent || firstUserEvent.type !== 'user') return null;

  const sessionId = firstUserEvent.sessionId;
  const slug = firstUserEvent.slug ?? 'unknown';
  const repoPath = firstUserEvent.cwd ?? '';
  const startedAt = firstUserEvent.timestamp;

  const messages: NormalizedMessage[] = [];
  const filesChangedSet = new Set<string>();
  const modelUsageMap = new Map<string, ModelUsage>();
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let endedAt: string | undefined;

  for (const event of events) {
    if (event.type === 'user') {
      const content = extractTextContent(event.message.content);
      messages.push({
        role: 'user',
        content,
        timestamp: event.timestamp,
      });
      endedAt = event.timestamp;
    } else if (event.type === 'assistant') {
      const contentBlocks = event.message.content;
      const content = extractTextContent(contentBlocks);
      const toolCallsRaw = extractToolCalls(contentBlocks);

      // Track files changed from Edit/Write tool calls
      for (const tc of toolCallsRaw) {
        if (FILE_TOOL_NAMES.has(tc.name)) {
          const fp = extractFilePath(tc.input);
          if (fp) filesChangedSet.add(fp);
        }
      }

      const model = event.message.model;
      const usage = event.message.usage;

      if (usage) {
        totalInputTokens += usage.input_tokens;
        totalOutputTokens += usage.output_tokens;
      }

      // Update model usage map
      if (model) {
        const existing = modelUsageMap.get(model);
        if (existing) {
          existing.messageCount += 1;
          existing.totalInputTokens += usage?.input_tokens ?? 0;
          existing.totalOutputTokens += usage?.output_tokens ?? 0;
        } else {
          modelUsageMap.set(model, {
            model,
            messageCount: 1,
            totalInputTokens: usage?.input_tokens ?? 0,
            totalOutputTokens: usage?.output_tokens ?? 0,
          });
        }
      }

      const msg: NormalizedMessage = {
        role: 'assistant',
        content,
        timestamp: event.timestamp,
        ...(model !== undefined && { model }),
        ...(usage !== undefined && {
          tokensIn: usage.input_tokens,
          tokensOut: usage.output_tokens,
        }),
        ...(toolCallsRaw.length > 0 && { toolCalls: toolCallsRaw }),
      };
      messages.push(msg);
      endedAt = event.timestamp;
    }
  }

  const firstUserMessage = messages.find(m => m.role === 'user');
  const initialPrompt = firstUserMessage?.content ?? '';

  const session: NormalizedSession = {
    id: sessionId,
    tool: 'claude-code',
    repoPath,
    startedAt,
    ...(endedAt !== undefined && { endedAt }),
    initialPrompt,
    slug,
    messages,
    totalInputTokens,
    totalOutputTokens,
    filesChanged: Array.from(filesChangedSet),
    modelUsage: Array.from(modelUsageMap.values()),
  };

  return session;
}
