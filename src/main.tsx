import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Plus,
  Leaf,
  Layers3,
  Settings2,
  ChevronDown,
  ChevronRight,
  Check,
  X,
  Sparkles,
  Clock3,
  Code2,
  Monitor,
  Smartphone,
  RotateCcw,
  Share2,
  Copy,
  Download,
  Loader2,
  CircleAlert,
  Square,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  ExternalLink,
  FileCode2,
  History,
  CheckCheck,
  LayoutTemplate,
  Search,
  MessageSquare,
  Terminal,
  Pencil,
  MoreHorizontal,
  WandSparkles,
  Braces,
  FolderOpen,
  BookOpen,
  CircleHelp,
  GitCompareArrows,
  MousePointer2,
  ClipboardCheck,
} from 'lucide-react';
import './styles.css';
import { ContextMenu, type MenuAction } from './ContextMenu';
import { Preview, type ElementSelection, type PreviewTarget } from './Preview';
import { ReviewPanel, type ReviewCheck } from './ReviewPanel';

type ProjectCard = {
  id: string;
  title: string;
  updated_at: string;
  version_count: number;
  featured?: number;
};
type Version = {
  id: string;
  number: number;
  summary: string;
  source: string;
  created_at: string;
  files?: Record<string, string>;
  html?: string;
  checks?: ReviewCheck[];
};
type Run = {
  id: string;
  status: string;
  phase: string;
  prompt: string;
  error: string | null;
  selection: string | null;
  model_name: string | null;
  created_at: string;
  updated_at: string;
  plan: { summary: string; steps: string[]; acceptance: string[] } | null;
  events: { seq: number; kind: string; message: string }[];
};
type Project = ProjectCard & {
  advice: {
    version_id: string;
    status: 'queued' | 'running' | 'ready' | 'failed';
    suggestions: { title: string; reason: string; prompt: string }[];
    error: string | null;
  } | null;
  initial_prompt?: string;
  current_version: string | null;
  messages: { id: string; role: string; content: string }[];
  versions: Version[];
  runs: Run[];
  publications: { token: string; version_id: string }[];
};
async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  const r = await fetch('/api' + path, {
    method: method || (body === undefined ? 'GET' : 'POST'),
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || '请求失败，请重试。');
  return data;
}
const relative = (s: string) => {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(s).getTime()) / 60000));
  return minutes < 1
    ? '刚刚'
    : minutes < 60
      ? `${minutes} 分钟前`
      : minutes < 1440
        ? `${Math.floor(minutes / 60)} 小时前`
        : `${Math.floor(minutes / 1440)} 天前`;
};
const busy = (r?: Run) => r && ['queued', 'running'].includes(r.status);
const phases: Record<string, string> = {
  queued: '等待执行',
  planning: '产品规划师正在拆解需求',
  building: '前端开发正在实现需求',
  validating: '正在编译并检查构建',
  repairing: '前端开发正在修复编译错误',
  completed: '已完成',
};

function RunTiming({ run }: { run: Run }) {
  const [clock, setClock] = useState(Date.now());
  const active = Boolean(busy(run));
  useEffect(() => {
    if (!active) return;
    setClock(Date.now());
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active, run.id]);
  const seconds = Math.max(
    0,
    Math.floor(
      ((active ? clock : new Date(run.updated_at).getTime()) - new Date(run.created_at).getTime()) /
        1000,
    ),
  );
  const repairs = run.events.filter((e) => e.kind === 'repairing').length;
  return (
    <div className="run-metrics">
      <span>
        <Clock3 size={12} />
        {seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`}
      </span>
      <span>{repairs ? `修复 ${repairs} 次` : '修复 0 次'}</span>
      {run.model_name && <span className="run-model">{run.model_name}</span>}
    </div>
  );
}

function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: React.ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const focusables = () =>
      Array.from(
        root.current?.querySelectorAll<HTMLElement>('button,input,textarea,select,a[href]') || [],
      ).filter((e) => !e.hasAttribute('disabled'));
    focusables()[0]?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Tab') {
        const items = focusables();
        if (e.shiftKey && document.activeElement === items[0]) {
          e.preventDefault();
          items.at(-1)?.focus();
        } else if (!e.shiftKey && document.activeElement === items.at(-1)) {
          e.preventDefault();
          items[0]?.focus();
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => {
      window.removeEventListener('keydown', handler);
      previous?.focus();
    };
  }, []);
  return (
    <div className="modal-backdrop" onClick={close}>
      <div
        ref={root}
        className={'modal ' + (wide ? 'wide' : '')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-heading">
          <h2>{title}</h2>
          <button className="icon-button" aria-label="关闭" onClick={close}>
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
function Shared() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api('/shared/' + location.pathname.split('/')[2])
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  return (
    <div className="shared">
      <header>
        <a href="/" className="brand">
          <span className="brand-icon">
            <Leaf size={19} />
          </span>
          sprout<span className="shared-divider">/</span>
          <span className="shared-title">{data?.title || '分享应用'}</span>
        </a>
        <span className="muted">{data && `固定版本 v${data.number}`}</span>
        <a href="/" className="button secondary">
          创建自己的应用
        </a>
      </header>
      {error ? (
        <div className="center-message">
          <CircleAlert />
          {error}
        </div>
      ) : data ? (
        <Preview html={data.html} projectId={data.project_id} onError={setError} />
      ) : (
        <div className="center-message">
          <Loader2 className="spin" />
          正在加载应用
        </div>
      )}
    </div>
  );
}
type ContextTarget = { x: number; y: number } & (
  | { kind: 'workspace' }
  | { kind: 'project'; id: string }
  | { kind: 'preview'; versionId: string; element: PreviewTarget | null }
);
function App() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return sessionStorage.getItem('sprout.sidebar.collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 900px)').matches);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 900px)');
    const sync = () => {
      drawer.current?.close();
      setDrawerOpen(false);
      setNarrow(media.matches);
    };
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  function toggleSidebar() {
    if (narrow) {
      if (drawer.current?.open) drawer.current.close();
      else {
        drawer.current?.showModal();
        setDrawerOpen(true);
      }
    } else {
      const collapsed = !sidebarCollapsed;
      setSidebarCollapsed(collapsed);
      try {
        sessionStorage.setItem('sprout.sidebar.collapsed', String(collapsed));
      } catch {}
    }
  }
  const [configured, setConfigured] = useState(false);
  const [model, setModel] = useState('');
  const [provider, setProvider] = useState('api');
  const [projects, setProjects] = useState<ProjectCard[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [projectId, setProjectId] = useState(location.pathname.match(/^\/p\/([^/]+)$/)?.[1] || '');
  const [view, setView] = useState<'home' | 'projects'>(
    location.pathname === '/works' ? 'projects' : 'home',
  );
  const [version, setVersion] = useState<Version | null>(null);
  const [prompt, setPrompt] = useState('');
  const [homePrompt, setHomePrompt] = useState('');
  const [tab, setTab] = useState<'preview' | 'code'>('preview');
  const [mobile, setMobile] = useState(false);
  const [modal, setModal] = useState<'settings' | 'history' | 'share' | 'help' | 'review' | null>(
    null,
  );
  const [toast, setToast] = useState('');
  const [pending, setPending] = useState(false);
  const [ready, setReady] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [selected, setSelected] = useState<ElementSelection | null>(null);
  const [context, setContext] = useState<ContextTarget | null>(null);
  const closeMenu = useCallback(() => setContext(null), []);
  useEffect(closeMenu, [closeMenu, projectId, version?.id, view, tab, modal]);
  const composeInput = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    setSelected(null);
    setInspecting(false);
  }, [projectId, version?.id]);
  const [runtimeError, setRuntimeError] = useState('');
  const [activeFile, setActiveFile] = useState('src/App.tsx');
  const [query, setQuery] = useState('');
  const [showDetails, setShowDetails] = useState(true);
  const [shareUrl, setShareUrl] = useState('');
  const shareInput = useRef<HTMLInputElement>(null);
  const [manualCopy, setManualCopy] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [compare, setCompare] = useState(false);
  const [baseFiles, setBaseFiles] = useState<Record<string, string>>({});
  const latestId = useRef(projectId);
  latestId.current = projectId;
  const currentId = useRef<string | null>(null);
  const messagesEnd = useRef<HTMLDivElement>(null);
  const needsAdvice =
    configured && project?.id === projectId && !project.advice && project.current_version;
  useEffect(() => {
    if (!needsAdvice) return;
    let live = true;
    api(`/projects/${projectId}/advice`, { versionId: needsAdvice }).catch((e) => {
      if (live) setToast(e.message);
    });
    return () => {
      live = false;
    };
  }, [projectId, needsAdvice]);
  const refreshList = async () => setProjects(await api('/works'));
  async function refreshProject(pid: string, force = false) {
    const p = await api<Project>('/projects/' + pid);
    if (latestId.current !== pid) return;
    setProject(p);
    if (force && !p.runs.length && !p.current_version && p.initial_prompt) {
      setPrompt(p.initial_prompt);
    }
    if (force || currentId.current !== p.current_version) {
      currentId.current = p.current_version;
      if (p.current_version) {
        const v = await api<Version>(`/projects/${pid}/versions/${p.current_version}`);
        if (latestId.current === pid) {
          setVersion(v);
          setRuntimeError('');
        }
      } else setVersion(null);
    }
    return p;
  }
  useEffect(() => {
    (async () => {
      try {
        const s = await api('/status');
        setConfigured(s.configured);
        setModel(s.model);
        setProvider(s.provider || 'api');
        await refreshList();
        setReady(true);
      } catch (e: any) {
        setToast(e.message);
      }
    })();
  }, []);
  useEffect(() => {
    const pop = () => {
      drawer.current?.close();
      setPrompt('');
      setSubmitError('');
      setProjectId(location.pathname.match(/^\/p\/([^/]+)$/)?.[1] || '');
      setView(location.pathname === '/works' ? 'projects' : 'home');
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  useEffect(() => {
    if (!ready || !projectId) {
      setProject(null);
      setVersion(null);
      return;
    }
    setProject(null);
    setVersion(null);
    currentId.current = null;
    setRuntimeError('');
    refreshProject(projectId, true).catch((e) => setToast(e.message));
    const events = new EventSource(`/api/projects/${projectId}/events`);
    events.onmessage = () => {
      refreshProject(projectId)
        .then(() => refreshList())
        .catch(() => {});
    };
    return () => events.close();
  }, [projectId, ready]);
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(''), 6000);
      return () => clearTimeout(t);
    }
  }, [toast]);
  useEffect(() => {
    messagesEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [project?.messages.length, project?.runs[0]?.phase]);
  function go(pid = '') {
    drawer.current?.close();
    history.pushState({}, '', pid ? '/p/' + pid : '/');
    latestId.current = pid;
    setProjectId(pid);
    setSubmitError('');
    setPrompt('');
    setTab('preview');
    setCompare(false);
    setView('home');
  }
  async function action(fn: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    try {
      await fn();
    } catch (e: any) {
      setToast(e.message);
    } finally {
      setPending(false);
    }
  }
  async function create(example = false) {
    await action(async () => {
      if (!example && !homePrompt.trim()) return;
      if (!example && !configured) {
        setModal('settings');
        return;
      }
      const result = await api('/projects', {
        title: example ? 'Daylight · 日常任务' : homePrompt.trim().slice(0, 24),
        prompt: example ? undefined : homePrompt,
        example,
      });
      go(result.id);
      setHomePrompt('');
      if (!example) {
        setPrompt(homePrompt);
        await submitRun(result.id, homePrompt, null);
      }
      await refreshList();
    });
  }
  async function submitRun(pid: string, text: string, element: ElementSelection | null) {
    try {
      await api(`/projects/${pid}/runs`, { prompt: text, selection: element });
    } catch (error) {
      if (latestId.current === pid)
        setSubmitError(error instanceof Error ? error.message : '提交失败，请重试。');
      return;
    }
    if (latestId.current !== pid) return;
    setSubmitError('');
    setSelected(null);
    setInspecting(false);
    setPrompt('');
    await refreshProject(pid);
  }
  async function send(text = prompt, element: ElementSelection | null = selected) {
    if (!text.trim() || !project) return;
    await action(async () => {
      if (!configured) {
        setModal('settings');
        return;
      }
      await submitRun(project.id, text, element);
    });
  }
  async function openVersion(v: Version) {
    await action(async () => {
      const next = await api<Version>(`/projects/${projectId}/versions/${v.id}`);
      setVersion(next);
      setRuntimeError('');
      setCompare(false);
      setModal(null);
    });
  }
  async function restore() {
    if (!version) return;
    await action(async () => {
      await api(`/projects/${projectId}/restore`, { versionId: version.id });
      await refreshProject(projectId, true);
      await refreshList();
      setModal(null);
      setToast('已恢复为新版本，历史和业务数据仍然保留。');
    });
  }
  async function share() {
    if (!version) return;
    await action(async () => {
      const s = await api(`/projects/${projectId}/share`, { versionId: version.id });
      setShareUrl(location.origin + s.path);
      setManualCopy(false);
      setModal('share');
      await refreshProject(projectId);
    });
  }
  async function saveCheck(position: number, passed: boolean) {
    if (!version) return;
    const versionId = version.id;
    await action(async () => {
      const result = await api<{ checks: ReviewCheck[] }>(
        `/projects/${projectId}/versions/${versionId}/checks/${position}`,
        { passed },
        'PATCH',
      );
      setVersion((current) =>
        current?.id === versionId ? { ...current, checks: result.checks } : current,
      );
    });
  }
  async function copy(text: string, input?: HTMLInputElement | null) {
    try {
      await navigator.clipboard.writeText(text);
      setToast('已复制到剪贴板');
    } catch {
      if (input) {
        input.focus();
        input.select();
        setManualCopy(true);
      } else setToast('无法访问剪贴板，请手动选中复制。');
    }
  }
  async function showDiff() {
    if (!version || !project) return;
    const prev = project.versions.find((v) => v.number < version.number);
    if (prev) {
      const p = await api<Version>(`/projects/${projectId}/versions/${prev.id}`);
      setBaseFiles(p.files || {});
    } else setBaseFiles({});
    setCompare(true);
    setTab('code');
  }
  function download() {
    if (!version?.files) return;
    const content = JSON.stringify(
      { title: project?.title, version: version.number, files: version.files },
      null,
      2,
    );
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `sprout-v${version.number}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setToast('源码快照已导出，可使用项目提供的导出脚本还原为文件。');
  }
  const run = project?.runs[0];
  const reviewChecks = version?.checks || [];
  const reviewPassed = reviewChecks.filter((item) => item.passed).length;
  const reviewComplete = reviewChecks.length > 0 && reviewPassed === reviewChecks.length;
  const running = Boolean(busy(run));
  const featured = projects.find((item) => item.featured);
  const historical = version && version.id !== project?.current_version;
  function library() {
    drawer.current?.close();
    history.pushState({}, '', '/works');
    setProjectId('');
    setView('projects');
  }
  function selectElement(element: PreviewTarget) {
    if (!version || historical || running) return;
    setSelected({ ...element, versionId: version.id });
    setInspecting(false);
    composeInput.current?.focus();
  }
  function openMenu(event: React.MouseEvent | React.KeyboardEvent) {
    const target = event.target;
    if (!(target instanceof HTMLElement || target instanceof SVGElement)) return;
    if (
      modal ||
      target.closest('input,textarea,select,a[href],[role="menu"]') ||
      (target instanceof HTMLElement && target.isContentEditable) ||
      window.getSelection()?.toString()
    ) {
      closeMenu();
      return;
    }
    event.preventDefault();
    const rect = target.getBoundingClientRect();
    const x = 'clientX' in event ? event.clientX : rect.left;
    const y = 'clientY' in event ? event.clientY : rect.bottom;
    const id = target.closest<HTMLElement>('[data-project-id]')?.dataset.projectId;
    setContext(id ? { x, y, kind: 'project', id } : { x, y, kind: 'workspace' });
  }
  function menuActions(target: ContextTarget): MenuAction[] {
    if (target.kind === 'project')
      return [
        { label: '打开作品', icon: FolderOpen, run: () => go(target.id) },
        {
          label: '在新标签页打开',
          icon: ExternalLink,
          run: () => window.open('/p/' + encodeURIComponent(target.id), '_blank', 'noopener'),
        },
      ];
    if (target.kind === 'preview') {
      const element = target.element;
      return [
        {
          label: '让 Codex 修改此元素',
          icon: MousePointer2,
          disabled: !element || historical || running || target.versionId !== version?.id,
          run: () => {
            if (element) selectElement(element);
          },
        },
        {
          label: mobile ? '切换到桌面预览' : '切换到手机预览',
          icon: mobile ? Monitor : Smartphone,
          run: () => setMobile(!mobile),
        },
        {
          label: '查看源代码',
          icon: Code2,
          run: () => {
            setInspecting(false);
            setTab('code');
          },
        },
      ];
    }
    return [
      ...(projectId && version
        ? [{ label: '查看版本历史', icon: History, run: () => setModal('history') }]
        : []),
      {
        label: '新建应用',
        icon: Plus,
        run: () => {
          go();
          requestAnimationFrame(() =>
            document.querySelector<HTMLTextAreaElement>('.prompt-card textarea')?.focus(),
          );
        },
      },
      { label: '打开共享作品库', icon: FolderOpen, run: library },
    ];
  }
  const shownProjects = projects.filter((p) => p.title.toLowerCase().includes(query.toLowerCase()));
  const sidebarExpanded = narrow ? drawerOpen : !sidebarCollapsed;
  const sidebarLabel = sidebarExpanded ? '收起侧边栏' : '展开侧边栏';
  const sidebarToggle = (
    <button
      type="button"
      className="icon-button sidebar-toggle"
      aria-label={sidebarLabel}
      title={sidebarLabel}
      aria-controls="workspace-sidebar"
      aria-expanded={sidebarExpanded}
      onClick={toggleSidebar}
    >
      {sidebarExpanded ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
    </button>
  );
  const contextMenu = context && (
    <ContextMenu x={context.x} y={context.y} close={closeMenu} actions={menuActions(context)} />
  );
  const sidebar = (
    <aside
      id="workspace-sidebar"
      aria-label="工作台导航"
      className="sidebar"
      hidden={!narrow && sidebarCollapsed}
    >
      <div className="sidebar-heading">
        <button className="brand" onClick={() => go()} aria-label="Sprout 首页">
          <span className="brand-icon">
            <Leaf size={21} />
          </span>
          <span>
            sprout<span className="brand-period">.</span>
          </span>
        </button>
        {narrow && (
          <button
            className="icon-button"
            aria-label="收起侧边栏"
            title="收起侧边栏"
            onClick={toggleSidebar}
          >
            <PanelLeftClose size={18} />
          </button>
        )}
      </div>
      <button aria-label="开启新想法" className="new-project" onClick={() => go()}>
        <Plus size={18} />
        <span>开启新想法</span>
      </button>
      <nav>
        <button
          aria-label="创作空间"
          className={!projectId && view === 'home' ? 'nav-item active' : 'nav-item'}
          onClick={() => go()}
        >
          <Layers3 size={18} />
          <span>创作空间</span>
        </button>
        <button
          aria-label="共享作品库"
          className={!projectId && view === 'projects' ? 'nav-item active' : 'nav-item'}
          onClick={library}
        >
          <FolderOpen size={18} />
          <span>共享作品库</span>
          <span className="nav-count">{projects.length}</span>
        </button>
      </nav>
      <div className="sidebar-label">
        最近项目 <MoreHorizontal size={15} />
      </div>
      <div className="recent-nav">
        {projects.slice(0, 7).map((p) => (
          <button
            key={p.id}
            data-project-id={p.id}
            className={'project-link ' + (p.id === projectId ? 'selected' : '')}
            onClick={() => go(p.id)}
            title={p.title}
          >
            <MessageSquare size={15} />
            <span>{p.title}</span>
          </button>
        ))}
        {!projects.length && <p className="sidebar-empty">你的下一个作品，从这里开始。</p>}
      </div>
      <div className="sidebar-bottom">
        <div className="model-card">
          <span className={'status-dot ' + (configured ? 'online' : '')} />
          <div>
            <strong>{configured ? '模型已配置' : '准备好你的创造力'}</strong>
            <p>{configured ? model : '连接模型，开始真正的生成'}</p>
          </div>
          <button
            aria-label="模型设置"
            className="icon-button"
            onClick={() => {
              drawer.current?.close();
              setModal('settings');
            }}
          >
            <Settings2 size={16} />
          </button>
        </div>
        <button
          aria-label="使用指南"
          className="nav-item"
          onClick={() => {
            drawer.current?.close();
            setModal('help');
          }}
        >
          <CircleHelp size={17} />
          <span>使用指南</span>
          <ExternalLink size={13} />
        </button>
      </div>
    </aside>
  );
  return (
    <div
      className={'shell ' + (projectId ? 'workspace-shell' : '')}
      onContextMenu={openMenu}
      onKeyDown={(event) => {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) openMenu(event);
      }}
    >
      {narrow ? (
        <dialog
          ref={drawer}
          className="sidebar-drawer"
          aria-label="工作台导航"
          onClose={() => {
            setDrawerOpen(false);
            closeMenu();
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) drawer.current?.close();
          }}
        >
          {sidebar}
          {drawerOpen && contextMenu}
        </dialog>
      ) : (
        sidebar
      )}
      {!drawerOpen && contextMenu}

      {!projectId ? (
        <main className="home">
          <header className="topbar">
            <div className="topbar-path">
              {sidebarToggle}
              <span>
                工作台 <span className="slash">/</span>{' '}
                {view === 'home' ? '创作空间' : '共享作品库'}
              </span>
            </div>
            <div className="topbar-right">
              <span className="demo-badge">共享演示空间</span>

              <button
                className="icon-button"
                aria-label="设置"
                onClick={() => setModal('settings')}
              >
                <Settings2 size={18} />
              </button>
            </div>
          </header>
          {view === 'home' ? (
            <>
              <section className="hero">
                <h1>
                  今天想创作<span>什么？</span>
                </h1>
                <div className="prompt-card">
                  <textarea
                    aria-label="创作需求"
                    value={homePrompt}
                    onChange={(e) => setHomePrompt(e.target.value)}
                    placeholder="描述你想做的应用，例如一个按月统计的记账本…"
                    maxLength={8000}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        void create();
                      }
                    }}
                  />
                  <div className="prompt-bottom">
                    <small>生成可交互的 React 应用</small>
                    <div>
                      <span className="shortcut">Ctrl ↵</span>
                      <button
                        className="send-button"
                        aria-label="开始生成应用"
                        disabled={!homePrompt.trim() || pending || !ready}
                        onClick={() => void create()}
                      >
                        {pending ? <Loader2 size={18} className="spin" /> : <ArrowUp size={19} />}
                      </button>
                    </div>
                  </div>
                </div>
                <div className="prompt-suggestions">
                  {[
                    {
                      icon: <CheckCheck size={14} />,
                      label: '任务管理',
                      text: '做一个清爽的任务管理应用，支持添加、完成、删除、分类筛选任务，刷新后保留数据。',
                    },
                    {
                      icon: <Layers3 size={14} />,
                      label: '个人记账',
                      text: '做一个个人记账应用，支持添加收入支出、分类统计、按月份筛选和删除记录，刷新后保留记录。',
                    },
                    {
                      icon: <Clock3 size={14} />,
                      label: '专注计时',
                      text: '做一个番茄钟应用，支持开始、暂停、重置、设置时长，记录已完成的专注次数并保存记录。',
                    },
                  ].map((s) => (
                    <button key={s.label} onClick={() => setHomePrompt(s.text)}>
                      {s.icon}
                      {s.label}
                    </button>
                  ))}
                </div>
              </section>
              <section className="home-content">
                <div className="section-title recent-title">
                  <h2>
                    作品展示{' '}
                    <span>
                      {projects.length
                        ? `${projects.length} 件共享作品`
                        : '给你的第一个想法留个位置'}
                    </span>
                  </h2>
                  {projects.length > 0 && (
                    <button className="text-button" onClick={library}>
                      查看全部 <ChevronRight size={15} />
                    </button>
                  )}
                </div>
                {featured ? (
                  <button className="featured-project" onClick={() => go(featured.id)}>
                    <div className="featured-copy">
                      <small>Codex 创作实录 · {featured.version_count} 个版本</small>
                      <strong>{featured.title}</strong>
                      <p>
                        从第一笔收支，到分类筛选，再到右键改动一个按钮。打开账本，试试沿着这三个版本继续创作。
                      </p>
                      <span>
                        打开作品 <ChevronRight size={16} />
                      </span>
                    </div>
                    <img
                      src={new URL('./assets/mint-ledger.png', import.meta.url).href}
                      alt="薄荷记账第三版的收支表单与交易记录"
                    />
                  </button>
                ) : (
                  <div className="projects-grid">
                    {projects.slice(0, 6).map((p, i) => (
                      <ProjectTile key={p.id} p={p} index={i} open={() => go(p.id)} />
                    ))}
                    {!projects.length && (
                      <button
                        className="empty-project"
                        onClick={() =>
                          document
                            .querySelector<HTMLTextAreaElement>('.prompt-card textarea')
                            ?.focus()
                        }
                      >
                        <span>
                          <Plus size={22} />
                        </span>
                        <strong>写下你的第一个想法</strong>
                        <p>生成的项目会自动保存在这里</p>
                      </button>
                    )}
                  </div>
                )}
                <button
                  className="text-button demo-example"
                  disabled={pending || !ready}
                  onClick={() => void create(true)}
                >
                  <Plus size={14} /> 从 Daylight 示例创建应用
                </button>
              </section>
            </>
          ) : (
            <section className="all-projects">
              <div className="page-heading">
                <div>
                  <h1>共享作品库</h1>
                  <p>打开已保存的应用，预览或继续创作。</p>
                </div>
                <button className="button primary" onClick={() => go()}>
                  <Plus size={16} />
                  新建项目
                </button>
              </div>
              <div className="search-field">
                <Search size={17} />
                <input
                  placeholder="搜索项目…"
                  aria-label="搜索项目"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <div className="projects-grid">
                {shownProjects.map((p, i) => (
                  <ProjectTile key={p.id} p={p} index={i} open={() => go(p.id)} />
                ))}
              </div>
              {!shownProjects.length && (
                <div className="center-message">
                  <FolderOpen size={30} />
                  还没有匹配的项目。
                </div>
              )}
            </section>
          )}
        </main>
      ) : (
        <main className="workspace">
          <header className="workspace-header">
            <div className="project-title">
              {sidebarToggle}
              <span>{project?.title || '正在加载项目…'}</span>
              <button
                className="icon-button"
                aria-label="重命名项目"
                onClick={() => {
                  const title = window.prompt('项目名称', project?.title);
                  if (title)
                    void action(async () => {
                      await api('/projects/' + projectId, { title }, 'PATCH');
                      await refreshProject(projectId);
                      await refreshList();
                    });
                }}
              >
                <Pencil size={13} />
              </button>
              <span className="saved-label">
                <Check size={12} />
                已保存
              </span>
            </div>
            <div className="header-actions">
              <button
                aria-label="验收清单"
                className="button subtle"
                disabled={!version}
                onClick={() => setModal('review')}
              >
                <ClipboardCheck size={15} />
                <span>验收清单</span>
              </button>
              <button
                aria-label="版本历史"
                className="button subtle"
                disabled={!version}
                onClick={() => setModal('history')}
              >
                <History size={15} />
                <span>版本历史</span>
              </button>
              <button
                className="button primary"
                disabled={!version || pending}
                onClick={() => void share()}
              >
                <Share2 size={15} />
                <span>分享应用</span>
              </button>
            </div>
          </header>
          <div className="workspace-body">
            <section className="chat-panel">
              <div className="chat-heading">
                <span>
                  <Sparkles size={16} />
                  你的 AI 团队
                </span>
                <span className="small-badge">协作模式</span>
              </div>
              <div className="chat-messages">
                <div className="chat-welcome">
                  <span className="welcome-mark">
                    <Leaf size={24} />
                  </span>
                  <h3>让我们一起把它做出来。</h3>
                  <p>描述你想做的应用。产品规划师拆解需求，前端开发实现改动，产品顾问会在新版本里提出下一步建议。</p>
                </div>
                {project?.messages.map((m) => (
                  <div key={m.id} className={'message ' + m.role}>
                    {m.role === 'assistant' && (
                      <div className="message-author">
                        <span className="agent-avatar green">S</span>Sprout <span>AI 团队</span>
                      </div>
                    )}
                    <div className="message-content">{m.content}</div>
                  </div>
                ))}
                {run && (
                  <div className={'run-card ' + run.status}>
                    <button className="run-heading" onClick={() => setShowDetails(!showDetails)}>
                      {running ? (
                        <Loader2 size={16} className="spin" />
                      ) : run.status === 'completed' ? (
                        <Check size={16} />
                      ) : (
                        <CircleAlert size={16} />
                      )}
                      <strong>
                        {running
                          ? phases[run.phase]
                          : run.status === 'completed'
                            ? '构建已完成'
                            : run.status === 'cancelled'
                              ? '任务已取消'
                              : '本次构建未完成'}
                      </strong>
                      <ChevronDown size={14} className={showDetails ? '' : 'rotated'} />
                    </button>
                    <RunTiming run={run} />
                    {showDetails && (
                      <>
                        <div className="run-events">
                          {run.events.map((e, i) => (
                            <div key={e.seq}>
                              <span
                                className={
                                  'event-marker ' +
                                  (i === run.events.length - 1 && running ? 'current' : '')
                                }
                              />
                              <span>{e.message}</span>
                            </div>
                          ))}
                        </div>
                        {run.plan && (
                          <div className="plan-details">
                            <strong>产品规划师 · 实施计划</strong>
                            {run.plan.steps.map((s, i) => (
                              <p key={i}>
                                <Check size={12} />
                                {String(s)}
                              </p>
                            ))}
                            <details>
                              <summary>功能验收条件</summary>
                              {run.plan.acceptance.map((s, i) => (
                                <p key={i}>{String(s)}</p>
                              ))}
                            </details>
                          </div>
                        )}
                      </>
                    )}
                    {run.error && <p className="run-error">{run.error}</p>}
                    {!running && run.status !== 'completed' && (
                      <button
                        className="button secondary small"
                        disabled={pending}
                        onClick={() =>
                          void send(run.prompt, run.selection ? JSON.parse(run.selection) : null)
                        }
                      >
                        <RotateCcw size={13} />
                        重试这次需求
                      </button>
                    )}
                  </div>
                )}
                {version && !running && (
                  <button
                    className="version-card"
                    onClick={() => {
                      setTab('preview');
                      setRuntimeError('');
                      setModal('review');
                    }}
                  >
                    <span className="version-icon">
                      <LayoutTemplate size={20} />
                    </span>
                    <span>
                      <strong>版本 {version.number} 已准备好</strong>
                      <small>
                        {version.source === 'example'
                          ? '预置示例 · 非 AI 生成'
                          : reviewComplete
                            ? '编译通过 · 人工验收完成'
                            : `编译通过 · 已验收 ${reviewPassed}/${reviewChecks.length} 项`}
                      </small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                )}
                {version && project?.current_version === version.id && !running && (
                  <section className="advisor-card" aria-label="产品顾问">
                    <header>
                      <span>
                        <Sparkles size={16} /> 产品顾问
                      </span>
                      <small>v{version.number}</small>
                    </header>
                    {project.advice?.status === 'ready' ? (
                      project.advice.suggestions.length ? (
                        project.advice.suggestions.map((item, index) => (
                          <article key={index}>
                            <strong>{item.title}</strong>
                            <p>{item.reason}</p>
                            <details>
                              <summary>查看修改需求</summary>
                              <p>{item.prompt}</p>
                            </details>
                            <button
                              className="text-button"
                              disabled={pending}
                              onClick={() => {
                                if (!configured) {
                                  setModal('settings');
                                  return;
                                }
                                void action(async () => {
                                  await api(`/projects/${project.id}/runs`, {
                                    adviceVersion: version.id,
                                    suggestionIndex: index,
                                  });
                                  await refreshProject(project.id);
                                });
                              }}
                            >
                              采纳并生成 <ChevronRight size={14} />
                            </button>
                          </article>
                        ))
                      ) : (
                        <p>顾问已看过这个版本，暂时没有需要优先修改的地方。</p>
                      )
                    ) : project.advice?.status === 'failed' || !project.advice ? (
                      <>
                        <p>
                          {project.advice?.error ||
                            (configured
                              ? '正在准备版本评审。'
                              : '连接模型后，顾问会阅读当前版本并提出改进建议。')}
                        </p>
                        <button
                          className="text-button"
                          disabled={pending}
                          onClick={() => {
                            if (!configured) {
                              setModal('settings');
                              return;
                            }
                            void action(async () => {
                              await api(`/projects/${project.id}/advice`, {
                                versionId: version.id,
                                retry: true,
                              });
                              await refreshProject(project.id);
                            });
                          }}
                        >
                          {configured ? '请求建议' : '连接模型'}
                        </button>
                      </>
                    ) : (
                      <p role="status">
                        {project.advice.status === 'queued'
                          ? '顾问评审已排队。'
                          : '顾问正在阅读源码，寻找值得改进的操作。'}
                      </p>
                    )}
                  </section>
                )}
                <div ref={messagesEnd} />
              </div>
              <div className="chat-compose">
                {submitError && (
                  <div className="submit-error" role="alert">
                    <span>{submitError}</span>
                    <button
                      className="text-button"
                      disabled={pending || running || !prompt.trim() || !project}
                      onClick={() => void send()}
                    >
                      重试生成
                    </button>
                  </div>
                )}
                {!configured && (
                  <button className="config-notice" onClick={() => setModal('settings')}>
                    <CircleAlert size={14} />
                    连接模型后即可开始生成
                    <ChevronRight size={14} />
                  </button>
                )}
                {selected && (
                  <div className="selection-card">
                    <MousePointer2 size={16} />
                    <div>
                      <strong>已选择 · {selected.tag}</strong>
                      <span>{selected.label || selected.text || selected.selector}</span>
                      <small>这次修改将针对该元素</small>
                    </div>
                    <button
                      className="icon-button"
                      aria-label="清除元素选择"
                      onClick={() => setSelected(null)}
                    >
                      <X size={15} />
                    </button>
                  </div>
                )}
                <div className="compose-box">
                  <textarea
                    ref={composeInput}
                    aria-label="修改应用需求"
                    placeholder={
                      selected
                        ? '希望这个元素如何变化？例如：改成深绿色…'
                        : '继续描述你的想法，或提出修改…'
                    }
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    maxLength={8000}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        if (!running) void send();
                      }
                    }}
                  />
                  <div className="compose-bottom">
                    <span>
                      <Braces size={14} /> React 应用
                    </span>
                    {running ? (
                      <button
                        className="stop-button"
                        disabled={pending}
                        onClick={() =>
                          void action(async () => {
                            await api(`/projects/${projectId}/cancel`, {});
                            await refreshProject(projectId);
                          })
                        }
                      >
                        <Square size={12} />
                        停止
                      </button>
                    ) : (
                      <button
                        className="send-button"
                        aria-label="发送修改需求"
                        disabled={!prompt.trim() || pending || !project}
                        onClick={() => void send()}
                      >
                        {pending ? <Loader2 size={17} className="spin" /> : <ArrowUp size={17} />}
                      </button>
                    )}
                  </div>
                </div>
                <p className="compose-hint">Enter 发送 · Shift + Enter 换行</p>
              </div>
            </section>
            <section className="preview-panel">
              <div className="preview-toolbar">
                <div className="preview-tabs">
                  <button
                    className={tab === 'preview' ? 'selected' : ''}
                    onClick={() => setTab('preview')}
                  >
                    <Monitor size={15} />
                    预览
                  </button>
                  <button
                    className={tab === 'code' ? 'selected' : ''}
                    onClick={() => {
                      setTab('code');
                      setCompare(false);
                    }}
                  >
                    <Code2 size={15} />
                    代码
                  </button>
                </div>
                <div className="preview-tools">
                  <button
                    className={'select-element-button ' + (inspecting ? 'active' : '')}
                    aria-label="选择页面元素"
                    aria-pressed={inspecting}
                    disabled={!version || running || Boolean(historical)}
                    title={historical ? '请返回最新版本再选择元素' : '选中页面元素进行定向修改'}
                    onClick={() => {
                      setTab('preview');
                      setInspecting(!inspecting);
                    }}
                  >
                    <MousePointer2 size={15} />
                    <span>选中修改</span>
                  </button>
                  {version && <span className="version-label">v{version.number}</span>}
                  <button
                    className={'icon-button ' + (!mobile ? 'chosen' : '')}
                    aria-label="桌面预览"
                    onClick={() => setMobile(false)}
                  >
                    <Monitor size={16} />
                  </button>
                  <button
                    className={'icon-button ' + (mobile ? 'chosen' : '')}
                    aria-label="手机预览"
                    onClick={() => setMobile(true)}
                  >
                    <Smartphone size={16} />
                  </button>
                  <span className="tool-divider" />
                  <button
                    className="icon-button"
                    aria-label="下载源代码"
                    disabled={!version}
                    onClick={download}
                  >
                    <Download size={16} />
                  </button>
                </div>
              </div>
              {inspecting && (
                <div className="inspector-banner">
                  <MousePointer2 size={15} />
                  <span>点击预览中的元素，然后在输入框描述修改。选择时不会触发按钮操作。</span>
                  <button onClick={() => setInspecting(false)}>退出选择</button>
                </div>
              )}
              {historical && (
                <div className="history-banner">
                  <History size={14} />
                  正在查看历史版本 v{version.number}
                  <button disabled={pending || running} onClick={() => void restore()}>
                    恢复此版本
                  </button>
                  <button onClick={() => void refreshProject(projectId, true)}>返回最新</button>
                </div>
              )}
              {runtimeError && (
                <div className="runtime-error">
                  <CircleAlert size={15} />
                  <span>{runtimeError}</span>
                  <button
                    disabled={running || pending}
                    onClick={() =>
                      void send(
                        `请修复当前版本的运行错误，并保持原有功能和数据：${runtimeError}`,
                        null,
                      )
                    }
                  >
                    尝试修复
                  </button>
                  <button aria-label="关闭错误提示" onClick={() => setRuntimeError('')}>
                    <X size={14} />
                  </button>
                </div>
              )}
              {version?.html ? (
                tab === 'preview' ? (
                  <div className={'preview-stage ' + (mobile ? 'mobile-stage' : '')}>
                    <div className="browser-chrome">
                      <span />
                      <span />
                      <span />
                      <div>
                        <span className="lock-dot" />{' '}
                        {project?.title?.replace(/\s/g, '').slice(0, 22)}.sprout.preview
                      </div>
                      <RotateCcw size={12} aria-hidden="true" />
                    </div>
                    <Preview
                      html={version.html}
                      projectId={projectId}
                      small={mobile}
                      onError={setRuntimeError}
                      inspect={inspecting}
                      onCancelInspect={() => setInspecting(false)}
                      onSelect={selectElement}
                      onOpenMenu={(x, y, element) =>
                        setContext({ kind: 'preview', versionId: version.id, x, y, element })
                      }
                    />
                  </div>
                ) : (
                  <div className="code-panel">
                    <div className="file-tabs">
                      {Object.keys(version.files || {}).map((f) => (
                        <button
                          className={f === activeFile ? 'selected' : ''}
                          onClick={() => setActiveFile(f)}
                          key={f}
                        >
                          <FileCode2 size={13} />
                          {f.split('/').pop()}
                        </button>
                      ))}
                      <button
                        className={'diff-button ' + (compare ? 'selected' : '')}
                        onClick={() => void showDiff().catch((e) => setToast(e.message))}
                      >
                        <GitCompareArrows size={13} />
                        版本对比
                      </button>
                    </div>
                    <div className="code-caption">
                      <span>{activeFile}</span>
                      <button
                        className="icon-button"
                        aria-label="复制当前文件"
                        onClick={() => void copy(version.files?.[activeFile] || '')}
                      >
                        <Copy size={14} />
                      </button>
                    </div>
                    {compare ? (
                      <Diff
                        before={baseFiles[activeFile] || ''}
                        after={version.files?.[activeFile] || ''}
                      />
                    ) : (
                      <pre className="source-code">
                        {(version.files?.[activeFile] || '请选择一个文件')
                          .split('\n')
                          .map((line, i) => (
                            <div key={i}>
                              <span>{i + 1}</span>
                              <code>{line || ' '}</code>
                            </div>
                          ))}
                      </pre>
                    )}
                  </div>
                )
              ) : (
                <div className="preview-empty">
                  <div className="empty-illustration">
                    <div />
                    <div />
                    <span>
                      <WandSparkles size={31} />
                    </span>
                  </div>
                  <h2>{running ? '你的应用，正在生长。' : '这里，即将成为你的作品。'}</h2>
                  <p>
                    {running
                      ? 'AI 团队正在将需求转化为真实代码。'
                      : '在左侧描述你的想法，应用将出现在这里。'}
                  </p>
                  <div className="empty-phases">
                    <span className={run?.phase === 'planning' ? 'active' : ''}>理解需求</span>
                    <i />
                    <span className={run?.phase === 'building' ? 'active' : ''}>编写代码</span>
                    <i />
                    <span className={run?.phase === 'validating' ? 'active' : ''}>可视化呈现</span>
                  </div>
                </div>
              )}
              <div className="preview-footer">
                <span>
                  <span className="status-dot online" />
                  {running
                    ? '生成中 · 保留上个可用版本'
                    : version
                      ? '隔离运行环境 · 预览数据已接入共享空间'
                      : '等待你的第一个想法'}
                </span>
                <span>Powered by Sprout</span>
              </div>
            </section>
          </div>
        </main>
      )}
      {toast && (
        <div className="toast" role="status">
          <CircleAlert size={17} />
          {toast}
          <button aria-label="关闭通知" onClick={() => setToast('')}>
            <X size={15} />
          </button>
        </div>
      )}
      {modal === 'settings' && (
        <Modal title="模型连接" close={() => setModal(null)}>
          <div className={'connection-status ' + (configured ? 'connected' : '')}>
            <span className={'status-dot ' + (configured ? 'online' : '')} />
            {configured ? `已配置 · ${model}` : '尚未连接模型服务'}
          </div>
          {provider === 'codex' ? (
            <>
              <p className="modal-copy">
                正在使用演示服务器已登录的 Codex，通过服务器的 ChatGPT
                订阅生成应用。每次规划、构建和修复都会消耗 Codex 使用额度。
              </p>
              <p className="modal-note">
                局域网访客共用服务器的订阅额度。登录凭证由服务器上的 Codex CLI
                管理。公网部署时请切换为 API 接入。网络代理仅作用于 Codex 子进程。
              </p>
            </>
          ) : (
            <>
              <p className="modal-copy">
                密钥只保存在服务器。请在项目根目录的 <code>.env</code>{' '}
                中填写以下配置，然后重启服务。
              </p>
              <pre className="config-code">
                MODEL_BASE_URL=https://你的服务地址/v1{'\n'}MODEL_API_KEY=你的密钥{'\n'}
                MODEL_NAME=你的模型名称
              </pre>
              <p className="modal-note">
                支持兼容 OpenAI Chat Completions
                的接口。无需密钥也可以打开示例，体验交互预览、保存、版本和分享。
              </p>
            </>
          )}
          <div className="modal-actions">
            <button
              className="button secondary"
              onClick={() =>
                void action(async () => {
                  const s = await api('/status');
                  setConfigured(s.configured);
                  setModel(s.model);
                  setProvider(s.provider || 'api');
                  setToast(s.configured ? '模型配置已就绪' : '尚未检测到模型配置，请重启服务。');
                })
              }
            >
              刷新连接状态
            </button>
            <button className="button primary" onClick={() => setModal(null)}>
              知道了
            </button>
          </div>
        </Modal>
      )}
      {modal === 'review' && version && (
        <Modal title={`v${version.number} 验收清单`} close={() => setModal(null)}>
          <ReviewPanel
            number={version.number}
            checks={reviewChecks}
            pending={pending}
            onChange={(position, passed) => void saveCheck(position, passed)}
          />
          <div className="modal-actions">
            <button
              className="button secondary"
              onClick={() => {
                setModal(null);
                setTab('preview');
              }}
            >
              返回预览验证
            </button>
            <button className="button primary" disabled={pending} onClick={() => void share()}>
              分享这个版本
            </button>
          </div>
        </Modal>
      )}
      {modal === 'history' && (
        <Modal title="每一步，都有迹可循" close={() => setModal(null)}>
          <p className="modal-copy">
            查看或恢复代码版本。恢复会创建新版本，不删除历史，也不回滚共享的预览数据。
          </p>
          <div className="version-list">
            {project?.versions.map((v) => (
              <button key={v.id} onClick={() => void openVersion(v)}>
                <span className="version-number">v{v.number}</span>
                <span>
                  <strong>{v.summary}</strong>
                  <small>
                    {relative(v.created_at)} ·{' '}
                    {v.source === 'example'
                      ? '预置示例'
                      : v.source === 'restore'
                        ? '恢复版本'
                        : 'AI 生成'}
                  </small>
                </span>
                {v.id === project.current_version ? (
                  <span className="small-badge">当前</span>
                ) : (
                  <ChevronRight size={16} />
                )}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {modal === 'share' && (
        <Modal title="让你的作品被看见" close={() => setModal(null)}>
          <div className="share-art">
            <Share2 size={32} />
          </div>
          <p className="modal-copy">
            链接固定分享 <strong>v{version?.number}</strong>
            。后续修改不会改变此链接中的应用。任何拥有链接的人都可以访问。
          </p>
          <div className="share-input">
            <input ref={shareInput} aria-label="分享链接" value={shareUrl} readOnly />
            <button
              className="icon-button"
              aria-label="复制分享链接"
              onClick={() => void copy(shareUrl, shareInput.current)}
            >
              <Copy size={18} />
            </button>
          </div>
          {manualCopy && <p role="status">链接已选中。按 Ctrl+C（Mac 按 ⌘C），或长按链接复制。</p>}
          <p className="share-review">
            <ClipboardCheck size={15} />
            {reviewComplete
              ? '此版本的人工验收项已全部确认。'
              : `此版本还有 ${reviewChecks.length - reviewPassed} 项待人工验收，可随时继续检查。`}
          </p>
          <div className="modal-actions">
            <button
              className="button secondary"
              onClick={() =>
                void action(async () => {
                  await api(
                    `/projects/${projectId}/share/${shareUrl.split('/').at(-1)}`,
                    undefined,
                    'DELETE',
                  );
                  setModal(null);
                  await refreshProject(projectId);
                  setToast('分享链接已撤销。');
                })
              }
            >
              撤销链接
            </button>
            <a className="button primary" href={shareUrl} target="_blank" rel="noreferrer">
              打开分享页 <ExternalLink size={15} />
            </a>
          </div>
        </Modal>
      )}
      {modal === 'help' && (
        <Modal title="从想法到应用，只需几步" close={() => setModal(null)}>
          <div className="help-list">
            <div>
              <span className="agent-avatar purple">P</span>
              <div>
                <h3>描述你想解决的问题</h3>
                <p>说清楚功能、页面风格和数据操作。Planner 会把它整理为计划。</p>
              </div>
            </div>
            <div>
              <span className="agent-avatar blue">B</span>
              <div>
                <h3>看着应用被构建出来</h3>
                <p>Builder 生成 React 和 CSS，Validator 实际编译，并在失败时最多尝试两次修复。</p>
              </div>
            </div>
            <div>
              <span className="agent-avatar green">V</span>
              <div>
                <h3>亲手验证，再继续打磨</h3>
                <p>在预览中操作应用，通过对话提出修改。支持版本对比、恢复和固定版本分享。</p>
              </div>
            </div>
          </div>
          <p className="modal-note">
            当前范围：React
            前端应用，固定依赖，无外部网络调用。项目保存在服务器；预览数据由所有访客共享。示例项目明确标注为预置内容。
          </p>
          <button className="button primary full" onClick={() => setModal(null)}>
            开始创造
          </button>
        </Modal>
      )}
    </div>
  );
}
function ProjectTile({ p, index, open }: { p: ProjectCard; index: number; open: () => void }) {
  return (
    <button className="project-tile" data-project-id={p.id} onClick={open}>
      <div className={'project-art art-' + (index % 3)}>
        <div className="art-window">
          <span />
          <span />
          <span />
          <div />
          <div />
          <div />
        </div>
        <span className="project-type">网页应用</span>
      </div>
      <div className="project-info">
        <h3>{p.title}</h3>
        <div>
          <span>{relative(p.updated_at)}</span>
          <span>{p.version_count} 个版本</span>
        </div>
      </div>
    </button>
  );
}
function Diff({ before, after }: { before: string; after: string }) {
  const a = before.split('\n'),
    b = after.split('\n');
  if (a.length * b.length > 1000000)
    return (
      <div className="large-diff">
        <p>文件较大，显示完整的修改前后内容。</p>
        <div>
          <pre>{before}</pre>
          <pre>{after}</pre>
        </div>
      </div>
    );
  const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const lines: { type: string; text: string }[] = [];
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ type: 'same', text: a[i++] });
      j++;
    } else if (j < b.length && (i === a.length || dp[i][j + 1] >= dp[i + 1][j]))
      lines.push({ type: 'added', text: b[j++] });
    else lines.push({ type: 'removed', text: a[i++] });
  }
  return (
    <pre className="source-code diff-code">
      {lines.map((l, k) => (
        <div className={l.type} key={k}>
          <span>{l.type === 'added' ? '+' : l.type === 'removed' ? '−' : ' '}</span>
          <code>{l.text || ' '}</code>
        </div>
      ))}
    </pre>
  );
}
export { App, Shared };
