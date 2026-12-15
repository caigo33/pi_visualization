import { useEffect, useMemo, useRef, useState } from 'react';
import type { TreeNode } from '@pi-webui/sdk';
import Icon from './Icon';

type ForkPosition = 'at' | 'before';
type TreeFilter = 'no-tools' | 'user-only' | 'labeled-only' | 'default';

const labels: Record<string, string> = {
  user: '你',
  assistant: 'Pi',
  system: '系统',
  custom_message: '扩展',
  compaction: '压缩',
  branch_summary: '摘要',
};

function isVisible(node: TreeNode, filter: TreeFilter = 'no-tools') {
  if (filter === 'labeled-only') return Boolean(node.label);
  if (filter === 'user-only') return node.type === 'message' && node.role === 'user';
  if (node.type === 'message') {
    if (filter === 'no-tools') return node.role === 'user' || node.role === 'assistant' || node.role === 'system';
    return node.role === 'user' || node.role === 'assistant' || node.role === 'system' || node.role === 'bashExecution';
  }
  return node.type === 'custom_message' || node.type === 'compaction' || node.type === 'branch_summary';
}

function labelOf(node: TreeNode) {
  return labels[node.role ?? ''] ?? labels[node.type] ?? node.role ?? node.type;
}

function timeOf(timestamp?: string) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function BranchPanel({ tree, leafId, streaming, canAct, onNavigate, onFork, onLabel }: {
  tree: TreeNode[];
  leafId: string | null;
  streaming: boolean;
  canAct: boolean;
  onNavigate: (entryId: string) => void;
  onFork: (entryId: string, position: ForkPosition) => void;
  onLabel?: (entryId: string, label?: string) => void;
}) {
  const [forkConfirm, setForkConfirm] = useState<string>();
  const [filter, setFilter] = useState<TreeFilter>('no-tools');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [labeling, setLabeling] = useState<string>();
  const [labelText, setLabelText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLDivElement>(null);

  const { rows, activePath, currentVisible, branchCount } = useMemo(() => {
    const byId = new Map(tree.map(node => [node.id, node]));
    const nearestVisible = (id: string | null): string | null => {
      let current = id;
      const seen = new Set<string>();
      while (current && !seen.has(current)) {
        seen.add(current);
        const node = byId.get(current);
        if (!node) return null;
        if (isVisible(node, filter)) return current;
        current = node.parentId;
      }
      return null;
    };
    const active = new Set<string>();
    let cursor = leafId;
    const walked = new Set<string>();
    while (cursor && !walked.has(cursor)) {
      walked.add(cursor);
      active.add(cursor);
      cursor = byId.get(cursor)?.parentId ?? null;
    }
    const currVis = nearestVisible(leafId);
    const children = new Map<string | null, TreeNode[]>();
    for (const node of tree.filter(n => isVisible(n, filter))) {
      const parent = nearestVisible(node.parentId);
      const list = children.get(parent) ?? [];
      list.push(node);
      children.set(parent, list);
    }
    const containsActive = new Set<string>(active);
    for (const [parent, list] of children.entries()) {
      if (list.length > 1) {
        list.sort((a, b) => Number(containsActive.has(b.id)) - Number(containsActive.has(a.id)));
        children.set(parent, list);
      }
    }
    const flat: { node: TreeNode; depth: number; siblingCount: number; siblingIndex: number }[] = [];
    let forks = 0;
    const roots = children.get(null) ?? [];
    if (roots.length > 1) forks += roots.length - 1;
    const stack: [TreeNode, number, number, number][] = [];
    for (let i = roots.length - 1; i >= 0; i--) stack.push([roots[i], roots.length > 1 ? 1 : 0, roots.length, i]);
    while (stack.length) {
      const [node, depth, siblingCount, siblingIndex] = stack.pop()!;
      flat.push({ node, depth, siblingCount, siblingIndex });
      const list = children.get(node.id) ?? [];
      if (list.length > 1) forks += list.length - 1;
      const nextDepth = list.length > 1 ? depth + 1 : depth;
      for (let i = list.length - 1; i >= 0; i--) stack.push([list[i], nextDepth, list.length, i]);
    }
    const q = query.trim().toLowerCase();
    const filtered = q
      ? flat.filter(({ node }) => (node.text + ' ' + (node.label ?? '') + ' ' + labelOf(node)).toLowerCase().includes(q))
      : flat;
    return { rows: filtered, activePath: active, currentVisible: currVis, branchCount: forks + (flat.length ? 1 : 0) };
  }, [tree, leafId, filter, query]);

  const scrollToTop = () => {
    listRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const scrollToCurrent = () => {
    currentRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  useEffect(() => {
    setSelectedId(currentVisible);
    const raf = requestAnimationFrame(() => {
      currentRef.current?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(raf);
  }, [currentVisible, filter]);

  return (
    <div className="branch-panel">
      <div className="branch-toolbar">
        <label className="branch-search">
          <Icon name="search" size={12} />
          <input aria-label="搜索分支节点" placeholder={`搜索节点 · ${branchCount} 支`} value={query} onChange={e => setQuery(e.target.value)} />
          {query && (
            <button type="button" className="branch-search-clear" aria-label="清空" onClick={() => setQuery('')}>
              <Icon name="close" size={11} />
            </button>
          )}
        </label>
        <div className="branch-quick-jumps">
          <button type="button" className="branch-jump-btn" title="回到分支起点" onClick={scrollToTop}>
            <Icon name="arrow" size={12} />
          </button>
          {currentVisible && (
            <button type="button" className="branch-jump-btn is-current" title="定位到当前终点" onClick={scrollToCurrent}>
              <span>当前</span>
            </button>
          )}
        </div>
      </div>

      <div className="branch-filters" role="group" aria-label="分支视图筛选">
        {([['no-tools', '对话'], ['user-only', '提问'], ['labeled-only', '标记'], ['default', '全部']] as const).map(([key, name]) => (
          <button key={key} type="button" className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{name}</button>
        ))}
      </div>

      <div className="branch-tree" ref={listRef}>
        {rows.map(({ node, depth, siblingCount, siblingIndex }) => {
          const active = activePath.has(node.id);
          const current = node.id === currentVisible;
          const selected = node.id === (selectedId ?? currentVisible);
          const cappedDepth = Math.min(depth, 5);
          const text = node.text === 'Context compacted' ? '上下文检查点' : node.text === 'Branch summary' ? '分支摘要' : node.text || '（空）';
          const isUser = node.role === 'user';
          return (
            <div
              ref={current ? currentRef : undefined}
              key={node.id}
              className={`branch-node ${active ? 'active' : 'off-path'} ${current ? 'current' : ''} ${selected ? 'selected' : ''} ${siblingCount > 1 ? 'is-branch-point' : ''}`}
              style={{ ['--branch-depth' as string]: String(cappedDepth) }}
              onClick={() => setSelectedId(node.id)}
            >
              {cappedDepth > 0 && (
                <span className="branch-guides" aria-hidden="true">
                  {Array.from({ length: cappedDepth }).map((_, idx) => (
                    <i key={idx} className={idx === cappedDepth - 1 && siblingCount > 1 ? 'is-fork' : ''} />
                  ))}
                </span>
              )}
              <div className="branch-node-content">
                <div className="branch-node-head">
                  <span className={`branch-dot ${active ? 'is-active' : ''}`} aria-hidden="true" />
                  <span className={`branch-role ${node.role ?? node.type}`}>{labelOf(node)}</span>
                  {siblingCount > 1 && <span className="branch-fork-pill">分支 {siblingIndex + 1}/{siblingCount}</span>}
                  {node.label && <span className="branch-label-badge">{node.label}</span>}
                  {node.timestamp && <span className="branch-time">{timeOf(node.timestamp)}</span>}
                  {current ? (
                    <span className="branch-current">终点</span>
                  ) : (
                    canAct && !streaming && (
                      <button
                        type="button"
                        className="branch-inline-jump"
                        title={isUser ? '回到发送该消息之前' : '跳转到此分支'}
                        onClick={e => { e.stopPropagation(); onNavigate(node.id); }}
                      >
                        {isUser ? '重发前' : '跳转'}
                      </button>
                    )
                  )}
                </div>
                <p title={text}>{text}</p>
                {labeling === node.id && onLabel ? (
                  <form className="branch-label-form" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); onLabel(node.id, labelText.trim() || undefined); setLabeling(undefined); }}>
                    <input autoFocus value={labelText} onChange={e => setLabelText(e.target.value)} placeholder="输入标签（留空清除）" maxLength={60} aria-label="分支节点标签" />
                    <button type="submit" className="primary small">保存</button>
                    <button type="button" className="secondary small" onClick={() => setLabeling(undefined)}>取消</button>
                  </form>
                ) : (
                  canAct && !streaming && (selected || forkConfirm === node.id) && (
                    <div className="branch-actions" onClick={e => e.stopPropagation()}>
                      {forkConfirm === node.id ? (
                        <span className="branch-confirm">
                          从该节点创建新会话？
                          <button type="button" onClick={() => { setForkConfirm(undefined); onFork(node.id, isUser ? 'before' : 'at'); }}>确认</button>
                          <button type="button" onClick={() => setForkConfirm(undefined)}>取消</button>
                        </span>
                      ) : (
                        <>
                          {!current && (
                            <button type="button" onClick={() => onNavigate(node.id)}>
                              {isUser ? '回到此前' : '切换至此'}
                            </button>
                          )}
                          <button type="button" onClick={() => setForkConfirm(node.id)}>分叉</button>
                          {onLabel && (
                            <button type="button" onClick={() => { setLabeling(node.id); setLabelText(node.label ?? ''); }}>
                              {node.label ? '改标' : '标记'}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )
                )}
              </div>
            </div>
          );
        })}
        {!rows.length && <p className="empty-detail">{query ? '没有匹配的节点。' : filter === 'labeled-only' ? '暂无已标记的节点。' : '打开会话后查看原生分支记录。'}</p>}
      </div>
    </div>
  );
}
