import { z } from 'zod';

// --- Claude Code JSONL event schemas (external data, runtime-validated) ---

const ClaudeCodeTextBlock = z.object({
  type: z.literal('text'),
  text: z.string(),
});

const ClaudeCodeToolUseBlock = z.object({
  type: z.literal('tool_use'),
  id: z.string().optional(),
  name: z.string(),
  input: z.unknown(),
});

const ClaudeCodeContentBlock = z.discriminatedUnion('type', [
  ClaudeCodeTextBlock,
  ClaudeCodeToolUseBlock,
]);

const ClaudeCodeUsage = z.object({
  input_tokens: z.number(),
  output_tokens: z.number(),
  cache_creation_input_tokens: z.number().optional().default(0),
  cache_read_input_tokens: z.number().optional().default(0),
});

// Content can be an array of blocks OR a plain string
const ClaudeCodeContent = z.union([
  z.array(ClaudeCodeContentBlock),
  z.string(),
]);

export const ClaudeCodeUserEventSchema = z.object({
  type: z.literal('user'),
  sessionId: z.string(),
  uuid: z.string(),
  parentUuid: z.string().nullable(),
  timestamp: z.string(),
  message: z.object({
    role: z.literal('user'),
    content: ClaudeCodeContent,
  }),
  version: z.string().optional(),
  cwd: z.string().optional(),
  gitBranch: z.string().optional(),
  slug: z.string().optional(),
  permissionMode: z.string().optional(),
});

export const ClaudeCodeAssistantEventSchema = z.object({
  type: z.literal('assistant'),
  sessionId: z.string(),
  uuid: z.string(),
  parentUuid: z.string().nullable(),
  timestamp: z.string(),
  message: z.object({
    model: z.string().optional(),
    role: z.literal('assistant'),
    content: ClaudeCodeContent,
    usage: ClaudeCodeUsage.optional(),
  }),
});

export const ClaudeCodeProgressEventSchema = z.object({
  type: z.literal('progress'),
  sessionId: z.string(),
  uuid: z.string(),
  timestamp: z.string(),
  data: z.object({
    type: z.string(),
    hookEvent: z.string().optional(),
    hookName: z.string().optional(),
  }).optional(),
});

export const ClaudeCodeFileHistoryEventSchema = z.object({
  type: z.literal('file-history-snapshot'),
  messageId: z.string().optional(),
  timestamp: z.string().optional(),
});

export const ClaudeCodeQueueEventSchema = z.object({
  type: z.literal('queue-operation'),
  timestamp: z.string(),
  sessionId: z.string().optional(),
});

export const ClaudeCodeEventSchema = z.discriminatedUnion('type', [
  ClaudeCodeUserEventSchema,
  ClaudeCodeAssistantEventSchema,
  ClaudeCodeProgressEventSchema,
  ClaudeCodeFileHistoryEventSchema,
  ClaudeCodeQueueEventSchema,
]);

// --- Normalized schemas (internal types) ---

export const ToolCallSchema = z.object({
  name: z.string(),
  input: z.unknown(),
  result: z.string().optional(),
});

export const NormalizedMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  timestamp: z.string(),
  model: z.string().optional(),
  tokensIn: z.number().optional(),
  tokensOut: z.number().optional(),
  toolCalls: z.array(ToolCallSchema).optional(),
});

export const ModelUsageSchema = z.object({
  model: z.string(),
  messageCount: z.number(),
  totalInputTokens: z.number(),
  totalOutputTokens: z.number(),
});

export const NormalizedSessionSchema = z.object({
  id: z.string(),
  tool: z.literal('claude-code'),
  repoPath: z.string(),
  startedAt: z.string(),
  endedAt: z.string().optional(),
  initialPrompt: z.string(),
  slug: z.string(),
  messages: z.array(NormalizedMessageSchema),
  totalInputTokens: z.number(),
  totalOutputTokens: z.number(),
  filesChanged: z.array(z.string()),
  modelUsage: z.array(ModelUsageSchema),
});

export const CheckResultSchema = z.object({
  id: z.string(),
  category: z.enum(['config', 'conversation', 'model-usage', 'cross-session', 'repo']),
  severity: z.enum(['error', 'warning', 'info']),
  title: z.string(),
  description: z.string(),
  suggestion: z.string().optional(),
  evidence: z.array(z.string()).optional(),
  deduction: z.number(),
  autoFixable: z.boolean(),
});

export const DeductionSchema = z.object({
  checkId: z.string(),
  points: z.number(),
  reason: z.string(),
});

export const RankSchema = z.enum(['S', 'A', 'B', 'C', 'D', 'F']);

export const SessionScoreSchema = z.object({
  sessionId: z.string(),
  slug: z.string(),
  baseScore: z.literal(100),
  deductions: z.array(DeductionSchema),
  finalScore: z.number(),
  rank: RankSchema,
  rankLabel: z.string(),
});

export const TopActionSchema = z.object({
  action: z.string(),
  pointsBack: z.number(),
});

export const RepoHealthSchema = z.object({
  configScore: z.number(),
  avgSessionScore: z.number(),
  overallScore: z.number(),
  rank: RankSchema,
  rankLabel: z.string(),
  topActions: z.array(TopActionSchema),
});

export const LLMOccurrenceSchema = z.object({
  description: z.string(),
  evidence: z.string(),
});

export const LLMCheckResponseSchema = z.object({
  found: z.boolean(),
  occurrences: z.array(LLMOccurrenceSchema),
});

// --- Inferred types ---

export type ClaudeCodeUserEvent = z.infer<typeof ClaudeCodeUserEventSchema>;
export type ClaudeCodeAssistantEvent = z.infer<typeof ClaudeCodeAssistantEventSchema>;
export type ClaudeCodeEvent = z.infer<typeof ClaudeCodeEventSchema>;
export type NormalizedMessage = z.infer<typeof NormalizedMessageSchema>;
export type ModelUsage = z.infer<typeof ModelUsageSchema>;
export type NormalizedSession = z.infer<typeof NormalizedSessionSchema>;
export type CheckResult = z.infer<typeof CheckResultSchema>;
export type SessionScore = z.infer<typeof SessionScoreSchema>;
export type RepoHealth = z.infer<typeof RepoHealthSchema>;
export type Rank = z.infer<typeof RankSchema>;
export type LLMCheckResponse = z.infer<typeof LLMCheckResponseSchema>;
