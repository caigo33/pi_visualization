import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { TranscriptMessage, ContentBlock, ResolvedFileInfo } from '@pi-webui/sdk';
import Icon from './Icon';
import { formatTokens } from './format';
import { DiffViewer, extractToolEditPatch, looksLikeUnifiedDiff } from './DiffViewer';

interface MediaContextValue {
  resolved: Map<string, ResolvedFileInfo>;
  onOpenFile?: (file: ResolvedFileInfo) => void;
  onPreviewDataImage?: (src: string, mimeType: string) => void;
}
const MediaContext = createContext<MediaContextValue>({ resolved: new Map() });

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

const humanSize = (size: number) => (size > 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.ceil(size / 1024))} KB`);
const EXT_RE = /(?:^|[\s(`"'\[])((?:file:\/\/)?(?:\.{0,2}\/)?(?:[A-Za-z0-9_.\-\u4e00-\u9fff]+[/\\])*[A-Za-z0-9_.\-\u4e00-\u9fff]+\.(?:png|jpe?g|webp|gif|svg|bmp|ico|avif|mp3|wav|ogg|oga|m4a|aac|flac|opus|weba|mp4|m4v|webm|mov|ogv|mkv|pdf|md|markdown|mdx|txt|json|csv|tsv|html?|css|scss|ya?ml|toml|xml|sql|sh|py|ts|tsx|js|jsx|zip|tar|gz|tgz|7z|log))(?=$|[\s)`"',;:\]!?。，；：])/gi;
const MD_LINK_RE = /!?\[[^\]]*\]\(([^)\s]+)\)/g;

function normalizeCandidate(raw: string): string | undefined {
  let clean = raw.trim().replace(/^<|>$/g, '');
  if (!clean || /^(?:https?:|mailto:|data:|javascript:|#)/i.test(clean)) return undefined;
  clean = clean.split(/[?#]/)[0];
  if (!clean || /^v?\d+(?:\.\d+)+$/i.test(clean)) return undefined;
  return clean;
}

function extractCandidatePathsFromText(text: string): string[] {
  const found: string[] = [];
  if (!text) return found;
  for (const m of text.matchAll(MD_LINK_RE)) {
    const norm = normalizeCandidate(m[1]);
    if (norm) found.push(norm);
  }
  for (const m of text.matchAll(EXT_RE)) {
    const norm = normalizeCandidate(m[1]);
    if (norm) found.push(norm);
  }
  return found;
}

function lookupResolved(href: string | undefined, resolved: Map<string, ResolvedFileInfo>): ResolvedFileInfo | undefined {
  if (!href) return undefined;
  const direct = resolved.get(href);
  if (direct) return direct;
  const norm = normalizeCandidate(href);
  return norm ? resolved.get(norm) : undefined;
}

function DataImageCard({ src, mimeType, alt }: { src: string; mimeType: string; alt: string }) {
  const { onPreviewDataImage } = useContext(MediaContext);
  const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
  return (
    <span className="transcript-media-card is-image">
      <img className="message-image is-clickable" src={src} alt={alt} onClick={() => onPreviewDataImage?.(src, mimeType)} />
      <span className="transcript-media-bar">
        <span>{alt}</span>
        <span className="transcript-media-actions">
          {onPreviewDataImage && (
            <button type="button" onClick={() => onPreviewDataImage(src, mimeType)}>
              <Icon name="search" size={12} />预览大图
            </button>
          )}
          <a href={src} download={`pi-image.${ext}`}>
            <Icon name="arrow" size={12} />下载
          </a>
        </span>
      </span>
    </span>
  );
}

function ResolvedMediaCard({ file, compact = false }: { file: ResolvedFileInfo; compact?: boolean }) {
  const { onOpenFile } = useContext(MediaContext);
  if (file.kind === 'image') {
    return (
      <span className={`transcript-media-card is-image ${compact ? 'is-compact' : ''}`}>
        <img className="message-image is-clickable" src={file.inlineUrl} alt={file.name} onClick={() => onOpenFile?.(file)} />
        <span className="transcript-media-bar">
          <code title={file.path}>{file.path}</code>
          <span className="transcript-media-actions">
            {onOpenFile && <button type="button" onClick={() => onOpenFile(file)}><Icon name="search" size={12} />预览</button>}
            <a href={file.downloadUrl} download={file.name}><Icon name="arrow" size={12} />下载</a>
          </span>
        </span>
      </span>
    );
  }
  if (file.kind === 'audio') {
    return (
      <span className="transcript-media-card is-audio">
        <span className="transcript-media-head">
          <Icon name="activity" size={14} />
          <code title={file.path}>{file.path}</code>
          <small>{humanSize(file.size)}</small>
          <span className="transcript-media-actions">
            {onOpenFile && <button type="button" onClick={() => onOpenFile(file)}>详情</button>}
            <a href={file.downloadUrl} download={file.name}><Icon name="arrow" size={12} />下载</a>
          </span>
        </span>
        <audio controls preload="metadata" src={file.inlineUrl} />
      </span>
    );
  }
  if (file.kind === 'video') {
    return (
      <span className="transcript-media-card is-video">
        <video controls preload="metadata" src={file.inlineUrl} />
        <span className="transcript-media-bar">
          <code title={file.path}>{file.path}</code>
          <small>{humanSize(file.size)}</small>
          <span className="transcript-media-actions">
            {onOpenFile && <button type="button" onClick={() => onOpenFile(file)}><Icon name="search" size={12} />放大</button>}
            <a href={file.downloadUrl} download={file.name}><Icon name="arrow" size={12} />下载</a>
          </span>
        </span>
      </span>
    );
  }
  return (
    <span className="transcript-file-card">
      <Icon name="file" size={15} />
      <span className="transcript-file-meta">
        <strong title={file.path}>{file.name}</strong>
        <small>{file.path} · {humanSize(file.size)}</small>
      </span>
      <span className="transcript-media-actions">
        {onOpenFile && (
          <button type="button" onClick={() => onOpenFile(file)}>
            <Icon name="search" size={12} />预览
          </button>
        )}
        <a href={file.downloadUrl} download={file.name}>
          <Icon name="arrow" size={12} />下载
        </a>
      </span>
    </span>
  );
}

function CodeBlock({ children }: React.HTMLAttributes<HTMLPreElement>) {
  const [copied, setCopied] = useState(false);
  const preRef = useRef<HTMLPreElement>(null);
  let lang = '代码';
  if (children && typeof children === 'object' && 'props' in children) {
    const cls = (children as { props?: { className?: string } }).props?.className ?? '';
    const match = /language-([A-Za-z0-9_+-]+)/.exec(cls);
    if (match) lang = match[1];
  }
  return (
    <div className="code-block">
      <div className="code-bar">
        <span className="code-lang">{lang}</span>
        <button
          type="button"
          className={copied ? 'is-copied' : undefined}
          title="复制代码"
          onClick={() => {
            const text = preRef.current?.textContent;
            if (!text) return;
            void copyTextToClipboard(text).then(ok => {
              if (!ok) return;
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            });
          }}
        >
          <Icon name={copied ? 'check' : 'copy'} size={12} />
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre ref={preRef} tabIndex={0}>{children}</pre>
    </div>
  );
}

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const { resolved, onOpenFile } = useContext(MediaContext);
  const components = useMemo(() => ({
    a: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => {
      const file = lookupResolved(href, resolved);
      if (file) {
        return (
          <span className="transcript-file-pill">
            <button type="button" className="transcript-file-link" title={`预览 ${file.path}`} onClick={() => onOpenFile?.(file)}>
              <Icon name={file.kind === 'audio' ? 'activity' : file.kind === 'video' ? 'spark' : 'file'} size={12} />
              <span>{children}</span>
            </button>
            <a className="transcript-file-dl" href={file.downloadUrl} download={file.name} title={`下载 ${file.name}`}>
              <Icon name="arrow" size={11} />
            </a>
          </span>
        );
      }
      return <a {...props} href={href} target="_blank" rel="noreferrer noopener">{children}</a>;
    },
    img: ({ src, alt, ...props }: React.ImgHTMLAttributes<HTMLImageElement>) => {
      const file = lookupResolved(src, resolved);
      if (file) return <ResolvedMediaCard file={file} />;
      if (src && /^data:image\//i.test(src)) return <DataImageCard src={src} mimeType={src.slice(5, src.indexOf(';')) || 'image/png'} alt={alt || '图片'} />;
      return <img {...props} src={src} alt={alt} />;
    },
    pre: ({ children }: React.HTMLAttributes<HTMLPreElement>) => <CodeBlock>{children}</CodeBlock>,
  }), [resolved, onOpenFile]);
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{text}</ReactMarkdown>;
});

function ThinkingDisclosure({ text, streaming }: { text: string; streaming?: boolean }) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  return (
    <details className="thinking">
      <summary>
        <span className={`thinking-dot ${streaming ? 'is-live' : ''}`} />
        <span>{streaming ? '正在思考…' : '思考过程'}</span>
        <Icon name="down" size={12} />
      </summary>
      <div className="thinking-content">
        <Markdown text={trimmed} />
      </div>
    </details>
  );
}

function Block({ block }: { block: ContentBlock }) {
  if (block.type === 'text') return <Markdown text={block.text ?? ''} />;
  if (block.type === 'thinking') return <ThinkingDisclosure text={block.thinking ?? ''} />;
  if (block.type === 'image' && block.data) return <DataImageCard src={`data:${block.mimeType};base64,${block.data}`} mimeType={String(block.mimeType ?? 'image/png')} alt="会话图片" />;
  if (block.type === 'toolCall') return <details className="tool-call"><summary><Icon name="terminal" size={15} /><strong>{block.name}</strong><span>工具调用</span><Icon name="down" size={13} /></summary><pre>{JSON.stringify(block.arguments, null, 2)}</pre></details>;
  return <details className="tool-call"><summary>{block.type}</summary><pre>{JSON.stringify(block, null, 2)}</pre></details>;
}

type ToolCallItem = { block: ContentBlock; result?: TranscriptMessage };
type AgentLoop = { message: TranscriptMessage; calls: ToolCallItem[] };

// One-line summary of the arguments; the full JSON stays in the expanded row.
function argumentsPreview(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return String(value).replace(/\s+/g, ' ').trim();
  return Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== null && item !== undefined)
    .map(([key, item]) => `${key}=${typeof item === 'string' ? item : JSON.stringify(item)}`)
    .join(' · ')
    .replace(/\s+/g, ' ')
    .trim();
}
function callsOf(message: TranscriptMessage, results: Map<string, TranscriptMessage>): ToolCallItem[] {
  if (!Array.isArray(message.content)) return [];
  return message.content.filter(block => block.type === 'toolCall').map(block => ({ block, result: block.id ? results.get(String(block.id)) : undefined }));
}
// The newest assistant text, reasoning, or tool output in the folded area.
// The collapsed hint keeps this line scrolled to its end so the latest output
// stays visible while a loop is running.
type LatestOutput = { text: string; prefix: string; kind: 'text' | 'thinking' | 'result' };
function latestOutput(messages: TranscriptMessage[]): LatestOutput | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.role === 'toolResult') {
      const content = message.content;
      const text = typeof content === 'string' ? content : (content ?? []).map(block => block.text ?? '').join(' ');
      const line = text.replace(/\s+/g, ' ').trim();
      if (line) return { text: line.length > 4000 ? line.slice(-4000) : line, prefix: message.toolName ? message.toolName + ' · ' : '', kind: 'result' };
    }
    if (message.role !== 'assistant' || !Array.isArray(message.content)) continue;
    for (let j = message.content.length - 1; j >= 0; j--) {
      const block = message.content[j];
      const text = block.type === 'text' ? block.text : block.type === 'thinking' ? block.thinking : '';
      const line = text?.replace(/\s+/g, ' ').trim();
      if (line) return { text: line.length > 4000 ? line.slice(-4000) : line, prefix: '', kind: block.type === 'thinking' ? 'thinking' : 'text' };
    }
  }
  return undefined;
}
function withoutThinking(message: TranscriptMessage): { message: TranscriptMessage; empty: boolean } {
  if (typeof message.content === 'string') return { message, empty: !message.content.trim() };
  const content = message.content.filter(block => block.type !== 'thinking');
  return { message: { ...message, content }, empty: content.length === 0 };
}
function thinkingOnly(message: TranscriptMessage): TranscriptMessage | undefined {
  if (!Array.isArray(message.content)) return undefined;
  const content = message.content.filter(block => block.type === 'thinking');
  return content.length ? { ...message, content } : undefined;
}
type AssistantUsage = { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; reasoning?: number; totalTokens?: number; cost?: { total?: number } };
type TaskUsage = { input: number; output: number; cacheRead: number; cacheWrite: number; total: number; cost: number; calls: number; toolCalls: number; modelMs: number; wallMs: number };
// Sum the whole task between non-tool outputs: every assistant request, tool
// call, and result in the turn. The rate uses the task wall time, including
// tool execution, so it reflects the task rather than one model response.
function taskUsage(messages: TranscriptMessage[]): TaskUsage | undefined {
  let input = 0, output = 0, cacheRead = 0, cacheWrite = 0, total = 0, cost = 0;
  let calls = 0, toolCalls = 0, modelMs = 0;
  let start: number | undefined, end: number | undefined;
  for (const message of messages) {
    const usage = message.usage as AssistantUsage | undefined;
    if (message.role === 'assistant') {
      if (usage) {
        input += usage.input ?? 0;
        output += usage.output ?? 0;
        cacheRead += usage.cacheRead ?? 0;
        cacheWrite += usage.cacheWrite ?? 0;
        total += usage.totalTokens ?? (usage.input ?? 0) + (usage.output ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
        cost += usage.cost?.total ?? 0;
        calls++;
      }
      if (Array.isArray(message.content)) toolCalls += message.content.filter(block => block.type === 'toolCall').length;
      const timestamp = typeof message.timestamp === 'number' ? message.timestamp : undefined;
      const duration = typeof message.durationMs === 'number' ? message.durationMs : undefined;
      if (timestamp !== undefined) {
        start = start === undefined ? timestamp : Math.min(start, timestamp);
        end = end === undefined ? timestamp + (duration ?? 0) : Math.max(end, timestamp + (duration ?? 0));
      }
      if (duration !== undefined) modelMs += duration;
    } else if (message.role === 'toolResult' && usage) {
      input += usage.input ?? 0;
      output += usage.output ?? 0;
      cacheRead += usage.cacheRead ?? 0;
      cacheWrite += usage.cacheWrite ?? 0;
      total += usage.totalTokens ?? (usage.input ?? 0) + (usage.output ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
      cost += usage.cost?.total ?? 0;
      const timestamp = typeof message.timestamp === 'number' ? message.timestamp : undefined;
      if (timestamp !== undefined) end = end === undefined ? timestamp : Math.max(end, timestamp);
    }
  }
  if (!calls && !total) return undefined;
  const wallMs = start !== undefined && end !== undefined && end > start ? end - start : modelMs;
  return { input, output, cacheRead, cacheWrite, total, cost, calls, toolCalls, modelMs, wallMs };
}
const TaskUsageFooter = memo(function TaskUsageFooter({ task, canAct, regenerateEntryId, forkEntryId, copied, onCopy, onRegenerate, onFork }: {
  task: TaskUsage; canAct?: boolean; regenerateEntryId?: string; forkEntryId?: string; copied?: boolean;
  onCopy?: () => void; onRegenerate?: (entryId: string) => void; onFork?: (entryId: string) => void;
}) {
  const [pending, setPending] = useState<'regenerate' | 'fork' | null>(null);
  const rate = task.wallMs > 0 && task.output > 0 ? task.output / (task.wallMs / 1000) : undefined;
  const modelRate = task.modelMs > 0 && task.output > 0 ? task.output / (task.modelMs / 1000) : undefined;
  const total = task.total || task.input + task.output + task.cacheRead + task.cacheWrite;
  const compactParts: string[] = [];
  if (total) compactParts.push(formatTokens(total));
  if (rate !== undefined) compactParts.push(`${rate.toFixed(1)} t/s`);
  if (!compactParts.length && !onCopy) return null;
  const canRegenerate = Boolean(canAct && regenerateEntryId && onRegenerate);
  const canFork = Boolean(canAct && forkEntryId && onFork);
  return <div className="message-usage">
    {(onCopy || canRegenerate || canFork) && <div className="message-usage-actions">
      {pending === 'regenerate' ? <span className="message-confirm">重新生成会创建新分支，原内容保留。<button type="button" onClick={() => { setPending(null); onRegenerate?.(regenerateEntryId!); }}>确认</button><button type="button" onClick={() => setPending(null)}>取消</button></span> : pending === 'fork' ? <span className="message-confirm">新分支会创建新的会话，当前会话保留。<button type="button" onClick={() => { setPending(null); onFork?.(forkEntryId!); }}>确认</button><button type="button" onClick={() => setPending(null)}>取消</button></span> : <>
        {onCopy && <button type="button" className={`message-action ${copied ? 'is-copied' : ''}`} title="复制 AI 回复内容" onClick={onCopy}><Icon name={copied ? 'check' : 'copy'} size={12} />{copied ? '已复制' : '复制'}</button>}
        {canRegenerate && <button type="button" className="message-action" title="重新生成本次任务，保留原分支" onClick={() => setPending('regenerate')}>重新生成</button>}
        {canFork && <button type="button" className="message-action" title="从当前输出创建新的会话分支" onClick={() => setPending('fork')}>新分支</button>}
      </>}
    </div>}
    {compactParts.length > 0 && <details className="usage-collapse">
      <summary className="message-usage-values" title="点击展开本次任务用量与速率详情">
        <span>{compactParts.join(' · ')}</span>
        <Icon name="down" size={11} />
      </summary>
      <div className="usage-collapse-detail">
        <span>调用 {task.calls} 次{task.toolCalls > 0 ? ` · 工具 ${task.toolCalls} 次` : ''}</span>
        <span>↑{formatTokens(task.input)} ↓{formatTokens(task.output)}{task.cacheRead > 0 ? ` · R${formatTokens(task.cacheRead)}` : ''}{task.cacheWrite > 0 ? ` · W${formatTokens(task.cacheWrite)}` : ''}</span>
        <span>耗时 {(task.wallMs / 1000).toFixed(1)}s{rate !== undefined ? ` · ${rate.toFixed(1)} tok/s` : ''}{modelRate !== undefined && rate !== undefined && Math.abs(modelRate - rate) > 0.2 ? ` (模型 ${modelRate.toFixed(1)})` : ''}{task.cost ? ` · $${task.cost.toFixed(4)}` : ''}</span>
      </div>
    </details>}
  </div>;
});

function messageText(message: TranscriptMessage) {
  return typeof message.content === 'string' ? message.content : (message.content ?? []).filter(block => block.type === 'text').map(block => block.text ?? '').join('\n');
}
function ToolResultBody({ message }: { message: TranscriptMessage }) {
  const content = message.content;
  return <div className={`tool-call-result ${message.isError ? 'is-error' : ''}`}>
    {typeof content === 'string'
      ? (looksLikeUnifiedDiff(content) ? <DiffViewer patch={content} compact /> : <pre>{content}</pre>)
      : (content ?? []).map((block, i) => block.type === 'image' && block.data
        ? <DataImageCard key={i} src={`data:${block.mimeType};base64,${block.data}`} mimeType={String(block.mimeType ?? 'image/png')} alt="工具结果图片" />
        : (block.text && looksLikeUnifiedDiff(block.text) ? <DiffViewer key={i} patch={block.text} compact /> : <pre key={i}>{block.text ?? JSON.stringify(block, null, 2)}</pre>))}
  </div>;
}
function ToolResultDetails({ message }: { message: TranscriptMessage }) {
  const isUserBash = Boolean(message.bashCommand);
  const statusBadge = isUserBash
    ? (message.cancelled ? '已取消' : message.exitCode === 0 ? 'exit 0' : `exit ${message.exitCode ?? '?'}`)
    : (message.isError ? '执行失败' : '已完成');
  const state = message.isError ? 'error' : 'done';
  return <div className={`tool-result ${message.isError ? 'tool-error' : ''} ${isUserBash ? 'user-bash-result' : ''}`}>
    <details className={`tool-call-row ${message.isError ? 'is-error' : ''}`}>
      <summary>
        <i className={`tool-status ${state}`} />
        <strong>{isUserBash ? 'bash' : (message.toolName ?? '工具结果')}</strong>
        <code title={isUserBash ? String(message.bashCommand) : undefined}>{isUserBash ? `! ${message.bashCommand}` : '执行输出'}</code>
        {message.excludeFromContext && <span className="bash-context-badge">未写入上下文</span>}
        <span>{statusBadge}</span>
        <Icon name="down" size={12} />
      </summary>
      <div className="tool-call-detail">
        <div className="tool-output">
          {typeof message.content === 'string'
            ? (looksLikeUnifiedDiff(message.content) ? <DiffViewer patch={message.content} compact /> : <pre>{message.content}</pre>)
            : (message.content ?? []).map((block, i) => block.type === 'image' ? <Block key={i} block={block} /> : (block.text && looksLikeUnifiedDiff(block.text) ? <DiffViewer key={i} patch={block.text} compact /> : <pre key={i}>{block.text ?? JSON.stringify(block)}</pre>))}
          {(message.truncated || message.fullOutputError || message.fullOutputPath) && <p className="muted bash-truncation-note">{message.fullOutputError ? `输出已截断（完整输出保存失败：${message.fullOutputError}）` : message.fullOutputPath ? `输出已截断，完整日志：${message.fullOutputPath}` : '输出已截断'}</p>}
        </div>
      </div>
    </details>
  </div>;
}
const ToolCallRows = memo(function ToolCallRows({ calls, streaming, thinkingText }: { calls: ToolCallItem[]; streaming?: boolean; thinkingText?: string }) {
  return <div className="tool-call-list">
    {calls.map((call, i) => {
      const result = call.result;
      const state = result ? (result.isError ? 'error' : 'done') : streaming ? 'pending' : 'idle';
      const editPatch = extractToolEditPatch(String(call.block.name ?? ''), call.block.arguments);
      const editPath = call.block.arguments && typeof call.block.arguments === 'object' ? (call.block.arguments as Record<string, unknown>).path : undefined;
      const preview = argumentsPreview(call.block.arguments);
      return <details className={`tool-call-row ${result?.isError ? 'is-error' : ''}`} key={String(call.block.id ?? i)}>
        <summary>
          <i className={`tool-status ${state}`} />
          <strong>{call.block.name}</strong>
          <code title={preview}>{preview || '…'}</code>
          <span>{result ? (result.isError ? '失败' : '完成') : streaming ? '执行中' : '无结果'}</span>
          <Icon name="down" size={12} />
        </summary>
        <div className="tool-call-detail">
          {i === 0 && thinkingText && <ThinkingDisclosure text={thinkingText} />}
          {editPatch ? <>
            <span className="tool-detail-label">变更预览</span>
            <DiffViewer patch={editPatch} title={typeof editPath === 'string' ? editPath : undefined} compact />
            <details className="tool-raw-args"><summary>原始参数 JSON</summary><pre className="tool-call-args">{JSON.stringify(call.block.arguments ?? {}, null, 2)}</pre></details>
          </> : <>
            <span className="tool-detail-label">参数</span>
            <pre className="tool-call-args">{JSON.stringify(call.block.arguments ?? {}, null, 2)}</pre>
          </>}
          <span className="tool-detail-label">结果</span>
          {result ? <ToolResultBody message={result} /> : <p className="tool-call-pending">{streaming ? '等待工具返回…' : '此调用没有返回结果。'}</p>}
        </div>
      </details>;
    })}
  </div>;
});

/**
 * Innermost folding for a single assistant step in secondary view:
 * 1) thinking + text -> thinking collapsed, text exposed
 * 2) thinking + toolCall(s) -> only compact 1-line tool rows (thinking tucked in innermost detail)
 * 3) thinking + text + toolCall(s) -> thinking collapsed, text exposed, compact tool rows
 */
const AssistantStep = memo(function AssistantStep({ loop, streaming, isLastStep }: { loop: AgentLoop; streaming?: boolean; isLastStep?: boolean }) {
  const content = Array.isArray(loop.message.content)
    ? loop.message.content
    : (typeof loop.message.content === 'string' && loop.message.content ? [{ type: 'text', text: loop.message.content }] : []);
  const thinkingText = content.filter(b => b.type === 'thinking').map(b => b.thinking ?? '').join('\n\n').trim();
  const textBlocks = content.filter(b => b.type === 'text' && Boolean(b.text?.trim()));
  const otherBlocks = content.filter(b => b.type !== 'thinking' && b.type !== 'text' && b.type !== 'toolCall');
  const hasCalls = loop.calls.length > 0;
  const hasText = textBlocks.length > 0;
  const hasThinking = Boolean(thinkingText);
  const onlyThinkingAndTools = hasThinking && !hasText && hasCalls;
  const stepStreaming = Boolean(streaming && isLastStep);

  return <div className="agent-step">
    {!onlyThinkingAndTools && hasThinking && (
      <ThinkingDisclosure text={thinkingText} streaming={stepStreaming && !hasText && !hasCalls} />
    )}
    {(hasText || otherBlocks.length > 0) && (
      <div className="agent-step-output markdown">
        {textBlocks.map((block, i) => <Markdown key={`t-${i}`} text={block.text ?? ''} />)}
        {otherBlocks.map((block, i) => <Block key={`o-${i}`} block={block} />)}
        {stepStreaming && !hasCalls && <span className="stream-cursor" />}
      </div>
    )}
    {hasCalls && (
      <ToolCallRows
        calls={loop.calls}
        streaming={streaming}
        thinkingText={onlyThinkingAndTools ? thinkingText : undefined}
      />
    )}
    {typeof loop.message.errorMessage === 'string' && <div className="form-error">{loop.message.errorMessage}</div>}
    {loop.message.stopReason === 'aborted' && <p className="muted">已中止</p>}
  </div>;
});

/**
 * Secondary folding view: shown during active continuous execution AND when
 * expanding a completed turn's outer Full Folding summary.
 */
const SecondaryExecutionView = memo(function SecondaryExecutionView({ loops, orphanResults, streaming }: { loops: AgentLoop[]; orphanResults: TranscriptMessage[]; streaming?: boolean }) {
  return <div className="agent-secondary-flow">
    {loops.map((loop, index) => (
      <AssistantStep
        key={String(loop.message.entryId ?? `${loop.message.timestamp}-${index}`)}
        loop={loop}
        streaming={streaming}
        isLastStep={index === loops.length - 1}
      />
    ))}
    {orphanResults.map((message, i) => <ToolResultDetails key={String(message.entryId ?? `orphan-${i}`)} message={message} />)}
  </div>;
});

// Active execution renders directly in Secondary Folding (exposed prose, collapsed
// thinking & 1-line tool rows). Completed turns wrap intermediate steps in Full Folding.
const AgentLoops = memo(function AgentLoops({ messages, results, streaming }: { messages: TranscriptMessage[]; results: Map<string, TranscriptMessage>; streaming?: boolean }) {
  const loops: AgentLoop[] = messages.filter(message => message.role === 'assistant').map(message => ({ message, calls: callsOf(message, results) }));
  const calls = loops.flatMap(loop => loop.calls);
  const callIds = new Set(calls.map(call => call.block.id).filter(Boolean).map(String));
  const orphanResults = messages.filter(message => message.role === 'toolResult' && !(message.toolCallId && callIds.has(String(message.toolCallId))));

  if (streaming) {
    return <article className="message assistant-message agent-live-turn">
      <div className="message-body">
        <SecondaryExecutionView loops={loops} orphanResults={orphanResults} streaming />
      </div>
    </article>;
  }

  const pending = [...calls].reverse().find(call => !call.result);
  const latest = latestOutput(messages);
  const action = pending ? String(pending.block.name) : 'done';
  const actionClass = pending ? 'tool' : 'done';
  const hint = pending ? (argumentsPreview(pending.block.arguments) || '执行中…') : latest ? latest.prefix + latest.text : '已完成';
  const hasError = !pending && calls.some(call => call.result?.isError);
  const currentState = pending ? 'pending' : hasError ? 'error' : calls.length ? 'done' : 'idle';
  const ticker = useRef<HTMLDivElement>(null);
  useEffect(() => { const element = ticker.current; if (element) element.scrollLeft = element.scrollWidth; }, [hint]);
  return <details className="agent-loops">
    <summary>
      <Icon name="branch" size={14} />
      <strong>执行过程</strong>
      <span className="tool-call-count">{loops.length} 轮{calls.length > 0 ? ` · ${calls.length} 次工具` : ''}</span>
      <code className={`agent-action ${actionClass}`}>{action}</code>
      <div className="agent-ticker" ref={ticker} title={hint}><span>{hint}</span></div>
      <i className={`tool-status ${currentState}`} />
      <Icon name="down" size={13} />
    </summary>
    <div className="agent-loop-list">
      <SecondaryExecutionView loops={loops} orphanResults={orphanResults} />
    </div>
  </details>;
});

function messageAttachmentsOf(message: TranscriptMessage, turnFiles: ResolvedFileInfo[], resolved: Map<string, ResolvedFileInfo>): ResolvedFileInfo[] {
  const embedded = new Set<string>();
  const mentioned = new Map<string, ResolvedFileInfo>();
  const texts: string[] = [];
  if (typeof message.content === 'string') texts.push(message.content);
  else if (Array.isArray(message.content)) {
    for (const block of message.content) {
      if (block.type === 'text' && block.text) texts.push(block.text);
    }
  }
  for (const text of texts) {
    for (const m of text.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
      const f = lookupResolved(m[1], resolved);
      if (f) embedded.add(f.path);
    }
    for (const cand of extractCandidatePathsFromText(text)) {
      const f = lookupResolved(cand, resolved);
      if (f && !embedded.has(f.path)) mentioned.set(f.path, f);
    }
  }
  for (const f of turnFiles) {
    if (!embedded.has(f.path) && (f.kind === 'image' || f.kind === 'audio' || f.kind === 'video' || f.kind === 'pdf')) {
      mentioned.set(f.path, f);
    }
  }
  return [...mentioned.values()];
}

export const Message = memo(function Message({ message, tail, task, turnFiles = [], canAct, regenerateEntryId, forkEntryId, onRegenerate, onFork, onEdit }: {
  message: TranscriptMessage; tail?: boolean; task?: TaskUsage; turnFiles?: ResolvedFileInfo[]; canAct?: boolean; regenerateEntryId?: string; forkEntryId?: string;
  onRegenerate?: (entryId: string) => void; onFork?: (entryId: string) => void; onEdit?: (entryId: string, text: string) => void;
}) {
  const { resolved } = useContext(MediaContext);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);
  message = {...message, content: message.content ?? []};
  const isUser = message.role === 'user';
  const isTool = message.role === 'toolResult' || message.role === 'tool';
  if (isTool) return <ToolResultDetails message={message} />;
  if (message.role === 'system') return <details className="system-message"><summary><Icon name="branch" size={14} />{message.customType === 'branch_summary' ? '分支摘要' : '上下文检查点'}</summary><Markdown text={typeof message.content === 'string' ? message.content : JSON.stringify(message.content)} /></details>;
  const editable = Boolean(canAct && isUser && message.entryId && onEdit && !tail);
  const copyableText = messageText(message);
  const startEdit = () => { setDraft(copyableText); setEditing(true); };
  const cancelEdit = () => { setEditing(false); setDraft(''); };
  const saveEdit = () => {
    if (!message.entryId || !onEdit || !draft.trim()) return;
    onEdit(String(message.entryId), draft.trim());
    setEditing(false);
  };
  const copyMessage = () => {
    if (!copyableText) return;
    void copyTextToClipboard(copyableText).then(ok => {
      if (!ok) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };
  const attachments = !isUser && message.role === 'assistant' ? messageAttachmentsOf(message, turnFiles, resolved) : [];
  return <article className={`message ${isUser ? 'user-message' : 'assistant-message'} ${editing ? 'is-editing' : ''}`}>
    <div className={`avatar ${isUser ? 'user-avatar' : ''}`}>{isUser ? '你' : 'π'}</div>
    <div className="message-body"><div className="message-label"><strong>{isUser ? '你' : message.customType ?? 'Pi'}</strong>{message.timestamp && <time>{new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>}{!isUser && !tail && copyableText && <button type="button" className={`message-action-btn inline ${copied ? 'is-copied' : ''}`} title="复制 AI 回复内容" onClick={copyMessage}><Icon name={copied ? 'check' : 'copy'} size={12} /><span>{copied ? '已复制' : '复制'}</span></button>}</div>
      {editing ? <div className="message-edit-box">
        <textarea className="message-edit-area" value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); cancelEdit(); } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && draft.trim()) { event.preventDefault(); saveEdit(); } }} rows={Math.min(12, Math.max(3, draft.split('\n').length))} autoFocus aria-label="编辑消息" />
        <div className="message-edit-actions"><span>保存后会创建新分支并重新发送（⌘/Ctrl+Enter），原消息保留。</span><button type="button" className="secondary small" onClick={cancelEdit}>取消</button><button type="button" className="primary small" disabled={!draft.trim()} onClick={saveEdit}>保存并重发</button></div>
      </div> : <div className="markdown">{typeof message.content === 'string' ? <Markdown text={message.content} /> : message.content.map((block, i) => <Block key={i} block={block} />)}{typeof message.errorMessage === 'string' && <div className="form-error">{message.errorMessage}</div>}{message.stopReason === 'aborted' && <p className="muted">已中止</p>}{tail && <span className="stream-cursor" />}</div>}
      {attachments.length > 0 && <div className="transcript-attachments-strip">{attachments.map(file => <ResolvedMediaCard key={file.path} file={file} compact />)}</div>}
      {!isUser && message.role === 'assistant' && !tail && (task ? <TaskUsageFooter task={task} canAct={canAct} regenerateEntryId={regenerateEntryId} forkEntryId={forkEntryId} copied={copied} onCopy={copyableText ? copyMessage : undefined} onRegenerate={onRegenerate} onFork={onFork} /> : copyableText ? <div className="assistant-message-actions"><button type="button" className={`message-action-btn ${copied ? 'is-copied' : ''}`} title="复制 AI 回复内容" onClick={copyMessage}><Icon name={copied ? 'check' : 'copy'} size={12} /><span>{copied ? '已复制' : '复制'}</span></button></div> : null)}
    </div>
    {isUser && !editing && (copyableText || editable) && <div className="user-message-actions">
      {copyableText && <button type="button" className={`message-action-btn ${copied ? 'is-copied' : ''}`} title="复制我的消息" onClick={copyMessage}><Icon name={copied ? 'check' : 'copy'} size={12} /><span>{copied ? '已复制' : '复制'}</span></button>}
      {editable && <button type="button" className="message-action-btn" title="编辑消息并创建新分支重发" onClick={startEdit}><Icon name="edit" size={12} /><span>编辑重发</span></button>}
    </div>}
  </article>;
});

const DEFAULT_HISTORY_LIMIT = 80;

export default function Transcript({
  messages,
  streaming,
  canAct,
  sessionKey,
  workspaceId,
  scrollContainerRef,
  stickRef,
  programmaticScrollRef,
  resolveFiles,
  onOpenFile,
  onPreviewDataImage,
  onRegenerate,
  onEdit,
  onFork,
}: {
  messages: TranscriptMessage[];
  streaming?: boolean;
  canAct?: boolean;
  sessionKey?: string;
  workspaceId?: string;
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
  stickRef?: React.MutableRefObject<boolean>;
  programmaticScrollRef?: React.MutableRefObject<boolean>;
  resolveFiles?: (paths: string[]) => Promise<ResolvedFileInfo[]>;
  onOpenFile?: (file: ResolvedFileInfo) => void;
  onPreviewDataImage?: (src: string, mimeType: string) => void;
  onRegenerate?: (entryId: string) => void;
  onEdit?: (entryId: string, text: string) => void;
  onFork?: (entryId: string) => void;
}) {
  const [limit, setLimit] = useState(DEFAULT_HISTORY_LIMIT);
  const [resolvedMap, setResolvedMap] = useState<Map<string, ResolvedFileInfo>>(() => new Map());
  const triedCacheRef = useRef<Set<string>>(new Set());
  const scannedMessagesRef = useRef<WeakSet<TranscriptMessage>>(new WeakSet());
  const anchorRef = useRef<{ scrollHeight: number; scrollTop: number } | undefined>(undefined);
  const lastLoadRef = useRef(0);

  useEffect(() => {
    setLimit(DEFAULT_HISTORY_LIMIT);
    anchorRef.current = undefined;
  }, [sessionKey]);

  useEffect(() => {
    triedCacheRef.current.clear();
    scannedMessagesRef.current = new WeakSet();
    setResolvedMap(new Map());
  }, [workspaceId]);

  const hasOlder = messages.length > limit;
  const shown = useMemo(() => messages.slice(-limit), [messages, limit]);

  const triggerLoadOlder = useCallback(() => {
    if (messages.length <= limit) return;
    const now = Date.now();
    if (now - lastLoadRef.current < 260) return;
    lastLoadRef.current = now;
    const el = scrollContainerRef?.current;
    if (el) anchorRef.current = { scrollHeight: el.scrollHeight, scrollTop: el.scrollTop };
    setLimit(prev => prev + DEFAULT_HISTORY_LIMIT);
  }, [messages.length, limit, scrollContainerRef]);

  useLayoutEffect(() => {
    const el = scrollContainerRef?.current;
    const anchor = anchorRef.current;
    if (!el || !anchor) return;
    anchorRef.current = undefined;
    const delta = el.scrollHeight - anchor.scrollHeight;
    if (delta > 0) {
      if (programmaticScrollRef) programmaticScrollRef.current = true;
      el.scrollTop = anchor.scrollTop + delta;
      requestAnimationFrame(() => {
        if (programmaticScrollRef) programmaticScrollRef.current = false;
      });
    }
  }, [limit, scrollContainerRef, programmaticScrollRef]);

  useEffect(() => {
    const el = scrollContainerRef?.current;
    if (!el || !hasOlder) return;
    let touchStartY: number | null = null;
    const onScroll = () => {
      if (programmaticScrollRef?.current || stickRef?.current) return;
      if (el.scrollTop <= 36) triggerLoadOlder();
    };
    const onWheel = (e: WheelEvent) => {
      if (programmaticScrollRef?.current) return;
      if (el.scrollTop <= 4 && e.deltaY < -6) triggerLoadOlder();
    };
    const onTouchStart = (e: TouchEvent) => {
      touchStartY = e.touches.length === 1 ? e.touches[0].clientY : null;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (programmaticScrollRef?.current || touchStartY === null || e.touches.length !== 1) return;
      if (el.scrollTop <= 4 && e.touches[0].clientY - touchStartY > 28) {
        touchStartY = null;
        triggerLoadOlder();
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: true });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
    };
  }, [scrollContainerRef, stickRef, programmaticScrollRef, hasOlder, triggerLoadOlder]);

  useEffect(() => {
    if (!workspaceId || !resolveFiles) return;
    if (streaming) return;
    const candidates: string[] = [];
    for (const msg of shown) {
      if (scannedMessagesRef.current.has(msg)) continue;
      scannedMessagesRef.current.add(msg);
      if (typeof msg.content === 'string') {
        candidates.push(...extractCandidatePathsFromText(msg.content));
      } else if (Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (block.type === 'text' && block.text) candidates.push(...extractCandidatePathsFromText(block.text));
          else if (block.type === 'toolCall' && block.arguments && typeof block.arguments === 'object') {
            const p = (block.arguments as Record<string, unknown>).path;
            if (typeof p === 'string') {
              const norm = normalizeCandidate(p);
              if (norm) candidates.push(norm);
            }
          }
        }
      }
    }
    const uncached = [...new Set(candidates)].filter(c => !triedCacheRef.current.has(workspaceId + ':' + c));
    if (!uncached.length) return;
    let active = true;
    const timer = setTimeout(() => {
      for (const item of uncached.slice(0, 60)) triedCacheRef.current.add(workspaceId + ':' + item);
      void resolveFiles(uncached.slice(0, 60)).then(items => {
        if (!active || !items.length) return;
        setResolvedMap(prev => {
          const next = new Map(prev);
          for (const item of items) {
            next.set(item.requested, item);
            next.set(item.path, item);
          }
          return next;
        });
      }).catch(() => {});
    }, 40);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [shown, workspaceId, resolveFiles, streaming]);

  const { items, results } = useMemo(() => {
    const activeAssistant = shown.findLastIndex(message => message.role === 'assistant');
    const activeMessage = activeAssistant >= 0 ? shown[activeAssistant] : undefined;
    const toolResults = new Map<string, TranscriptMessage>();
    for (const message of shown) if (message.role === 'toolResult' && message.toolCallId) toolResults.set(String(message.toolCallId), message);

    const turnProducedFiles = (msgs: TranscriptMessage[]): ResolvedFileInfo[] => {
      const files = new Map<string, ResolvedFileInfo>();
      for (const m of msgs) {
        if (m.role !== 'assistant' || !Array.isArray(m.content)) continue;
        for (const b of m.content) {
          if (b.type === 'toolCall' && (b.name === 'write' || b.name === 'edit') && b.arguments && typeof b.arguments === 'object') {
            const p = (b.arguments as Record<string, unknown>).path;
            const resolved = typeof p === 'string' ? lookupResolved(p, resolvedMap) : undefined;
            if (resolved) files.set(resolved.path, resolved);
          }
        }
      }
      return [...files.values()];
    };

    type Item = { kind: 'group'; messages: TranscriptMessage[]; active: boolean } | { kind: 'message'; message: TranscriptMessage; active: boolean; task?: TaskUsage; turnFiles?: ResolvedFileInfo[]; regenerateEntryId?: string; forkEntryId?: string };
    const built: Item[] = [];
    let turn: TranscriptMessage[] = [];
    let lastUserEntryId: string | undefined;
    const flushTurn = () => {
      if (!turn.length) return;
      const turnActive = Boolean(activeMessage && turn.includes(activeMessage));
      const isLiveTurn = Boolean(streaming && turnActive);
      if (isLiveTurn) {
        if (turn.some(message => message.role === 'assistant')) {
          built.push({ kind: 'group', messages: [...turn], active: true });
        } else {
          for (const message of turn) built.push({ kind: 'message', message, active: false });
        }
        turn = [];
        return;
      }
      let finalIndex = -1;
      for (let i = turn.length - 1; i >= 0; i--) if (turn[i].role === 'assistant') { finalIndex = i; break; }
      let visible: TranscriptMessage | undefined;
      let fold: TranscriptMessage[] = [...turn];
      if (finalIndex >= 0) {
        const final = turn[finalIndex];
        const hasCalls = Array.isArray(final.content) && final.content.some(block => block.type === 'toolCall');
        if (!hasCalls) {
          const intermediate = turn.slice(0, finalIndex);
          const hasPriorSteps = intermediate.some(m => m.role === 'assistant' || m.role === 'toolResult');
          if (hasPriorSteps) {
            const output = withoutThinking(final);
            if (!output.empty || output.message.errorMessage || output.message.stopReason === 'aborted') visible = output.message;
            fold = turn.map((message, index) => index === finalIndex ? thinkingOnly(message) : message).filter((message): message is TranscriptMessage => Boolean(message));
          } else {
            // Single assistant message with no prior tool calls: keep thinking collapsed directly inside Message.
            visible = final;
            fold = [];
          }
        }
      }
      if (fold.length && fold.some(message => message.role === 'assistant')) built.push({ kind: 'group', messages: fold, active: false });
      else for (const message of fold) built.push({ kind: 'message', message, active: false });
      if (visible) built.push({ kind: 'message', message: visible, active: false, task: taskUsage(turn), turnFiles: turnProducedFiles(turn), regenerateEntryId: lastUserEntryId, forkEntryId: visible.entryId ? String(visible.entryId) : undefined });
      turn = [];
    };
    for (const message of shown) {
      if (message.role === 'assistant' || message.role === 'toolResult') { turn.push(message); continue; }
      flushTurn();
      built.push({ kind: 'message', message, active: false });
      if (message.role === 'user' && message.entryId) lastUserEntryId = String(message.entryId);
    }
    flushTurn();
    return { items: built, results: toolResults };
  }, [shown, resolvedMap]);

  const mediaValue = useMemo(() => ({ resolved: resolvedMap, onOpenFile, onPreviewDataImage }), [resolvedMap, onOpenFile, onPreviewDataImage]);
  const remainingOlder = Math.max(0, messages.length - limit);
  const nextBatch = Math.min(remainingOlder, DEFAULT_HISTORY_LIMIT);

  return (
    <MediaContext.Provider value={mediaValue}>
      <div className="transcript-inner">
        {hasOlder && (
          <button type="button" className="load-older" onClick={triggerLoadOlder}>
            <Icon name="arrow" size={13} />
            <span>点击或继续上拉加载更早的 {nextBatch} 条记录</span>
            <small>剩余 {remainingOlder} 条</small>
          </button>
        )}
        {items.map((item, i) => item.kind === 'group'
          ? <AgentLoops key={`group:${String(item.messages[0].entryId ?? i)}`} messages={item.messages} results={results} streaming={streaming && item.active} />
          : <Message key={`message:${String(item.message.entryId ?? `${item.message.timestamp}-${i}-${item.message.role}`)}`} message={item.message} task={item.task} turnFiles={item.turnFiles} canAct={canAct} regenerateEntryId={item.regenerateEntryId} forkEntryId={item.forkEntryId} onRegenerate={onRegenerate} onFork={onFork} onEdit={onEdit} tail={streaming && item.active && item.message.role === 'assistant'} />)}
      </div>
    </MediaContext.Provider>
  );
}
