import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import type {HostInfo, RuntimeSnapshot, SessionInfo, Workspace} from '@pi-webui/sdk';
import Icon from './Icon';
import {folderName, sessionGroups, sessionTitle, type Preferences, type Surface} from './workbench-state';

export const surfaceLabels: Record<Surface,string> = {chat:'对话',projects:'项目',customize:'自定义',activity:'正在运行',settings:'设置'};
type Props = {host: HostInfo; workspace?: Workspace; recent: Workspace[]; sessions: SessionInfo[]; activeRef?: string; snapshot?: RuntimeSnapshot; preferences: Preferences; surface: Surface; open: boolean; search: string; allHistory: boolean; canOperate: boolean; refreshing?: boolean; onSearch: (value:string)=>void; onAllHistory:()=>void; onNew:()=>void; onWorkspace:(path:string)=>void; onBrowse:()=>void; onSelect:(session:SessionInfo)=>void; onRename:(session:SessionInfo)=>void; onOrganize:(ref:string,action:'pin'|'archive')=>void; onNavigate:(surface:Surface)=>void; onPalette:()=>void; onCollapse:()=>void; onClose:()=>void; onRefresh:()=>void; onLogout:()=>void};

export default function WorkbenchSidebar(props: Props) {
  const {host,workspace,recent,sessions,activeRef,preferences,surface} = props;
  const [archive, setArchive] = useState(false);
  const [menu, setMenu] = useState('');
  const [menuPosition, setMenuPosition] = useState({top:0,left:0});
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      const target = event.target as Element;
      if (!target.closest('.session-overflow,.session-menu')) setMenu('');
      if (!target.closest('.sidebar-project-wrap')) setProjectMenuOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenu('');
        setProjectMenuOpen(false);
      }
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', key);
    };
  }, []);

  const groups = sessionGroups(sessions, preferences, archive);
  const running = host.runtimes.filter(r => r.streaming || r.status === 'starting').length;
  const otherProjects = recent.filter(w => w.id !== workspace?.id).slice(0, 8);
  const navItems: {id: Surface; icon: string; label: string; count?: number}[] = [
    {id: 'chat', icon: 'chat', label: '对话'},
    {id: 'projects', icon: 'folder', label: '项目'},
    {id: 'activity', icon: 'activity', label: '运行', count: running},
    ...(host.device.scopes.includes('admin') ? [{id: 'customize' as Surface, icon: 'grid', label: '自定义'}] : []),
    {id: 'settings', icon: 'settings', label: '设置'},
  ];

  return (
    <aside ref={root} className={`sidebar workbench-sidebar ${props.open ? 'is-open' : ''} ${preferences.sidebarCollapsed ? 'is-collapsed' : ''}`}>
      <div className="shell-brand">
        <button
          type="button"
          className="shell-logo"
          title={preferences.sidebarCollapsed ? '展开侧栏 (⌘B)' : '回到当前对话'}
          aria-label={preferences.sidebarCollapsed ? '展开侧栏' : '回到当前对话'}
          onClick={() => preferences.sidebarCollapsed ? props.onCollapse() : props.onNavigate('chat')}
        >
          <span>π</span>
        </button>
        <strong>Pi Workbench</strong>
        <button type="button" className="icon-button shell-brand-action" onClick={props.onPalette} aria-label="快速搜索与命令面板" title="快速搜索与命令面板 (⌘K)">
          <Icon name="search" size={15} />
        </button>
        <button
          type="button"
          className="icon-button sidebar-collapse-control"
          title={preferences.sidebarCollapsed ? '展开侧栏 (⌘B)' : '收起侧栏 (⌘B)'}
          aria-label={preferences.sidebarCollapsed ? '展开侧栏' : '收起侧栏'}
          aria-expanded={!preferences.sidebarCollapsed}
          onClick={props.onCollapse}
        >
          <Icon name="sidebar" size={15} />
        </button>
        <button type="button" className="icon-button mobile-sidebar-close" aria-label="关闭导航" onClick={props.onClose}>
          <Icon name="close" size={16} />
        </button>
      </div>

      <div className="shell-actions-compact">
        <button type="button" className="shell-new-chat" aria-label="新对话" title="在当前项目开始新对话 (⌘N)" onClick={props.onNew} disabled={!props.canOperate}>
          <Icon name="edit" size={15} />
          <span>新对话</span>
          <kbd>⌘N</kbd>
        </button>
        <nav className="shell-nav-strip" aria-label="工作台视图">
          {navItems.map(item => (
            <button
              key={item.id}
              type="button"
              aria-current={surface === item.id ? 'page' : undefined}
              onClick={() => props.onNavigate(item.id)}
              title={surfaceLabels[item.id]}
              aria-label={surfaceLabels[item.id]}
            >
              <Icon name={item.icon} size={15} />
              <span>{item.label}</span>
              {Boolean(item.count) && <em className="nav-badge">{item.count}</em>}
            </button>
          ))}
        </nav>
      </div>

      <div className="sidebar-browse">
        <div className="sidebar-project-wrap">
          <button
            type="button"
            className="shell-workspace"
            aria-expanded={projectMenuOpen}
            title={workspace?.cwd || '选择项目'}
            onClick={() => setProjectMenuOpen(prev => !prev)}
          >
            <span className="project-monogram">{workspace?.name.slice(0, 1).toUpperCase() || 'P'}</span>
            <strong>{workspace?.name || '选择项目'}</strong>
            <Icon name="down" size={13} />
          </button>
          <button
            type="button"
            className="icon-button sidebar-browse-btn"
            title="打开主机目录…"
            aria-label="打开主机目录"
            onClick={props.onBrowse}
          >
            <Icon name="plus" size={14} />
          </button>
          {projectMenuOpen && (
            <div className="sidebar-project-popover" role="menu" aria-label="切换项目">
              {workspace && (
                <div className="sidebar-project-current" title={workspace.cwd}>
                  <small>当前工作目录</small>
                  <code>{workspace.cwd}</code>
                </div>
              )}
              {otherProjects.length > 0 && (
                <div className="sidebar-project-list">
                  {otherProjects.map(w => (
                    <button
                      key={w.id}
                      type="button"
                      role="menuitem"
                      title={w.cwd}
                      onClick={() => {
                        setProjectMenuOpen(false);
                        props.onWorkspace(w.cwd);
                      }}
                    >
                      <Icon name="folder" size={13} />
                      <span>{w.name}</span>
                      <small>{w.cwd}</small>
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                role="menuitem"
                className="sidebar-project-browse-action"
                onClick={() => {
                  setProjectMenuOpen(false);
                  props.onBrowse();
                }}
              >
                <Icon name="plus" size={13} />
                <span>打开主机其他目录…</span>
              </button>
            </div>
          )}
        </div>

        <div className="shell-history-heading">
          <div className="history-scope-pills" role="group" aria-label="会话范围">
            <button type="button" className={!props.allHistory ? 'active' : ''} onClick={() => { if (props.allHistory) props.onAllHistory(); }}>当前项目</button>
            <button type="button" className={props.allHistory ? 'active' : ''} onClick={() => { if (!props.allHistory) props.onAllHistory(); }}>全部</button>
          </div>
          <div className="history-head-actions">
            <button
              type="button"
              className={`icon-button ${archive ? 'active' : ''}`}
              title={archive ? '返回会话列表' : `归档 (${preferences.archivedSessions.length})`}
              aria-label={archive ? '返回会话列表' : '查看归档会话'}
              onClick={() => setArchive(prev => !prev)}
            >
              <Icon name="archive" size={13} />
            </button>
            <button
              type="button"
              className={`icon-button ${props.refreshing ? 'is-spinning' : ''}`}
              title="刷新历史"
              aria-label="刷新历史"
              aria-busy={props.refreshing || undefined}
              onClick={props.onRefresh}
            >
              <Icon name="refresh" size={13} />
            </button>
          </div>
        </div>

        <div className="sidebar-filter">
          <Icon name="search" size={12} />
          <input
            id="session-search"
            aria-label="筛选会话"
            placeholder={archive ? '筛选归档…' : props.allHistory ? '筛选全部会话…' : '筛选当前项目…'}
            value={props.search}
            onChange={e => props.onSearch(e.target.value)}
          />
          {props.search && (
            <button type="button" className="sidebar-filter-clear" aria-label="清空筛选" onClick={() => props.onSearch('')}>
              <Icon name="close" size={11} />
            </button>
          )}
        </div>

        <nav className="shell-session-list" aria-label="会话历史" onScroll={() => setMenu('')}>
          {groups.length ? groups.map(group => (
            <section key={group.label} className="session-group">
              <h3>{group.label}</h3>
              {group.items.map(session => {
                const active = activeRef === session.ref && surface === 'chat';
                const live = host.runtimes.find(r => r.id === session.runtimeId);
                const pinned = preferences.pinnedSessions.includes(session.ref);
                return (
                  <div key={session.ref} className={`shell-session-row ${active ? 'selected' : ''}`}>
                    <button type="button" className="shell-session-main" title={sessionTitle(session)} onClick={() => props.onSelect(session)}>
                      {(live || pinned || session.parentSessionPath) && (
                        <span className="session-row-symbol">
                          {live ? <i className={`session-live ${live.streaming ? 'running' : ''}`} /> : <Icon name={pinned ? 'pin' : 'branch'} size={12} />}
                        </span>
                      )}
                      <span className="session-row-text">
                        <strong>{sessionTitle(session)}</strong>
                        {props.allHistory && <small>{folderName(session.cwd)}</small>}
                      </span>
                    </button>
                    <div className="session-overflow">
                      <button
                        type="button"
                        className="icon-button session-menu-button"
                        aria-label={'会话操作：' + sessionTitle(session)}
                        aria-expanded={menu === session.ref}
                        onClick={event => {
                          const rect = event.currentTarget.getBoundingClientRect();
                          setMenuPosition({top: Math.min(rect.bottom + 5, window.innerHeight - 145), left: Math.max(8, rect.right - 181)});
                          setMenu(menu === session.ref ? '' : session.ref);
                        }}
                      >
                        <Icon name="more" size={14} />
                      </button>
                      {menu === session.ref && createPortal(
                        <div role="menu" className="session-menu" style={{position: 'fixed', top: menuPosition.top, left: menuPosition.left}}>
                          <button type="button" role="menuitem" onClick={() => { props.onRename(session); setMenu(''); }} disabled={!props.canOperate}>
                            <Icon name="edit" size={14} />重命名
                          </button>
                          <button type="button" role="menuitem" onClick={() => { props.onOrganize(session.ref, 'pin'); setMenu(''); }} disabled={!props.canOperate}>
                            <Icon name="pin" size={14} />{pinned ? '取消置顶' : '置顶会话'}
                          </button>
                          <button type="button" role="menuitem" onClick={() => { props.onOrganize(session.ref, 'archive'); setMenu(''); }} disabled={!props.canOperate || live?.streaming}>
                            <Icon name="archive" size={14} />{archive ? '移出归档' : '归档会话'}
                          </button>
                        </div>,
                        document.body
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          )) : (
            <div className="shell-sidebar-empty">
              <p>{props.search ? '没有匹配的会话' : archive ? '暂无归档会话' : '暂无会话'}</p>
              <small>{archive ? '归档的会话仍保存在原生历史中' : '发送消息即可创建新会话'}</small>
            </div>
          )}
        </nav>
      </div>

      <footer className="shell-sidebar-footer">
        <div className="shell-host">
          <i className="live-dot" />
          <span className="shell-host-meta" title={`${host.name} · Pi ${host.piVersion}`}>
            <strong>{host.name}</strong>
            <small>Pi {host.piVersion}</small>
          </span>
          <button type="button" className="icon-button" title="断开此设备" aria-label="断开此设备" onClick={props.onLogout}>
            <Icon name="logout" size={14} />
          </button>
        </div>
      </footer>
    </aside>
  );
}
