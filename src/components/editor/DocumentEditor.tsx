"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { localDb, LocalPage, LocalTask, LocalProjectStage } from "@/lib/dexie";
import { TaskStage } from "@prisma/client";
import { syncManager } from "@/lib/sync";
import {
  FileText,
  Share2,
  Lock,
  Plus,
  Trash2,
  Heading1,
  Heading2,
  List,
  CheckSquare,
  Quote,
  Code,
  Divide,
  Info,
  Check,
  X,
  MoreHorizontal,
  Image as ImageIcon,
  Upload,
  Sparkles,
  Wand2,
  PanelLeft,
  CheckCheck,
  ShieldCheck,
  ChevronRight,
  ChevronLeft,
  BookOpen,
  Search,
  Copy,
  Smile,
  ImagePlus,
  Link as LinkIcon,
  Maximize2,
} from "lucide-react";
import { SharePopover } from "./SharePopover";
import { autoCorrectOnInput } from "@/lib/autocorrect";
import { TaskGovernanceModal } from "@/components/tasks/TaskGovernanceModal";
import { NotePinChallenge } from "./NotePinChallenge";
import { SetNotePinModal } from "./SetNotePinModal";
import { SyncIndicator } from "@/components/layout/SyncIndicator";

// In-memory session cache of pages unlocked by PIN in current browsing session
const sessionUnlockedPageIds = new Set<string>();

export interface NoteSheet {
  id: string;
  blocks: BlockItem[];
}

interface GrammarIssue {
  id: string;
  targetType: "title" | "block";
  blockId?: string;
  blockIndex?: number;
  offset: number;
  length: number;
  original: string;
  suggestions: string[];
  message: string;
  contextBefore: string;
  contextAfter: string;
  ruleType: "spelling" | "grammar";
}

const IGNORED_WORDS_STORAGE_KEY = "shnotes_ignored_grammar_words";

interface BlockItem {
  id: string;
  type: "paragraph" | "heading" | "bullet" | "check" | "quote" | "code" | "callout" | "divider" | "image" | "task";
  level?: number;
  text?: string;
  url?: string;
  width?: "sm" | "md" | "full";
  checked?: boolean;
  taskId?: string;
}

const COVER_PRESETS: { id: string; label: string; value: string }[] = [
  { id: "aurora", label: "Aurora", value: "gradient:linear-gradient(135deg, #6366f1 0%, #a855f7 50%, #ec4899 100%)" },
  { id: "ocean", label: "Ocean", value: "gradient:linear-gradient(135deg, #0ea5e9 0%, #2563eb 50%, #1e3a8a 100%)" },
  { id: "sunset", label: "Sunset", value: "gradient:linear-gradient(135deg, #f97316 0%, #ef4444 50%, #db2777 100%)" },
  { id: "forest", label: "Forest", value: "gradient:linear-gradient(135deg, #10b981 0%, #059669 50%, #064e3b 100%)" },
  { id: "midnight", label: "Midnight", value: "gradient:linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #334155 100%)" },
  { id: "amber", label: "Warm Sand", value: "gradient:linear-gradient(135deg, #fbbf24 0%, #f59e0b 50%, #b45309 100%)" },
  { id: "lavender", label: "Lavender", value: "gradient:linear-gradient(135deg, #e0e7ff 0%, #c7d2fe 50%, #a5b4fc 100%)" },
  { id: "rose", label: "Blush", value: "gradient:linear-gradient(135deg, #ffe4e6 0%, #fecdd3 50%, #fda4af 100%)" },
  { id: "obsidian", label: "Obsidian", value: "gradient:radial-gradient(circle at 20% 30%, #3b82f6 0%, #111827 55%, #09090b 100%)" },
  { id: "mint", label: "Mint Breeze", value: "gradient:linear-gradient(135deg, #ccfbf1 0%, #99f6e4 50%, #2dd4bf 100%)" },
  { id: "terracotta", label: "Terracotta", value: "gradient:linear-gradient(135deg, #fed7aa 0%, #fb923c 50%, #9a3412 100%)" },
  { id: "plum", label: "Deep Plum", value: "gradient:linear-gradient(135deg, #4c1d95 0%, #701a75 50%, #1f2937 100%)" },
];

const ICON_PRESETS = [
  "📝", "📘", "🚀", "💡", "🎯", "📌", "🔥", "⚡",
  "✨", "🧠", "📅", "✅", "🛠️", "🎨", "📊", "🔐",
  "🌍", "💬", "📂", "🏆", "🌱", "⭐", "❤️", "🎧",
];

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatTaskItem(
  block: BlockItem,
  tasks: LocalTask[],
  stages: LocalProjectStage[]
): { plain: string; html: string } {
  const task = tasks.find((t) => t.id === block.taskId);
  if (!task) {
    return {
      plain: "[Project Task Ticket]",
      html: `<div>[Project Task Ticket]</div>`,
    };
  }
  const stage = stages.find((s) => s.id === task.stageId);
  const stageName = stage?.name || task.stage.replace(/_/g, " ");
  const plain = `[${task.projectTaskId}] ${task.title} (Priority: ${task.priority}, Stage: ${stageName})`;
  const html = `<div style="border:1px solid #e4e4e7;border-radius:8px;padding:8px 12px;margin:8px 0;background:#fafafa;"><strong>${escapeHtml(
    task.projectTaskId
  )}</strong> ${escapeHtml(task.title)} <span style="font-size:11px;color:#6b7280;">(${escapeHtml(
    stageName
  )})</span></div>`;
  return { plain, html };
}

function formatBlockItem(
  block: BlockItem,
  tasks: LocalTask[],
  stages: LocalProjectStage[]
): { plain: string; html: string } {
  const text = block.text || "";
  switch (block.type) {
    case "heading": {
      const level = block.level || 1;
      const hashes = "#".repeat(level);
      const tag = level === 1 ? "h1" : level === 2 ? "h2" : "h3";
      return {
        plain: `${hashes} ${text}`,
        html: `<${tag}>${escapeHtml(text)}</${tag}>`,
      };
    }
    case "bullet":
      return {
        plain: `- ${text}`,
        html: `<ul><li>${escapeHtml(text)}</li></ul>`,
      };
    case "check":
      return {
        plain: `[${block.checked ? "x" : " "}] ${text}`,
        html: `<div><input type="checkbox" ${block.checked ? "checked" : ""} readonly /> ${escapeHtml(text)}</div>`,
      };
    case "callout":
      return {
        plain: `> ℹ️ ${text}`,
        html: `<div style="background:#f4f4f5;border-left:4px solid #3b82f6;padding:8px 12px;margin:8px 0;border-radius:4px;">ℹ️ ${escapeHtml(text)}</div>`,
      };
    case "quote":
      return {
        plain: `> ${text}`,
        html: `<blockquote style="border-left:3px solid #d4d4d8;padding-left:12px;margin:8px 0;color:#52525b;font-style:italic;">${escapeHtml(text)}</blockquote>`,
      };
    case "code":
      return {
        plain: `\`\`\`\n${text}\n\`\`\``,
        html: `<pre style="background:#18181b;color:#f4f4f5;padding:12px;border-radius:6px;overflow-x:auto;"><code>${escapeHtml(text)}</code></pre>`,
      };
    case "divider":
      return {
        plain: `---`,
        html: `<hr style="border:none;border-top:1px solid #e4e4e7;margin:16px 0;" />`,
      };
    case "image":
      return {
        plain: block.url ? `![${text || "image"}](${block.url})` : text,
        html: block.url
          ? `<p><img src="${escapeHtml(block.url)}" alt="${escapeHtml(text || "image")}" style="max-width:100%;border-radius:8px;" /></p>`
          : `<p>${escapeHtml(text)}</p>`,
      };
    case "task":
      return formatTaskItem(block, tasks, stages);
    case "paragraph":
    default:
      return {
        plain: text,
        html: `<p>${escapeHtml(text)}</p>`,
      };
  }
}

function formatNoteContent(
  title: string,
  blocks: BlockItem[],
  tasks: LocalTask[],
  stages: LocalProjectStage[],
  selectedIds?: Set<string>
): { plain: string; html: string } {
  const filteredBlocks =
    selectedIds && selectedIds.size > 0
      ? blocks.filter((b) => selectedIds.has(b.id))
      : blocks;

  const plainParts: string[] = [];
  const htmlParts: string[] = [];

  const includeTitle =
    !selectedIds || selectedIds.size === 0 || selectedIds.size === blocks.length;
  if (includeTitle && title.trim()) {
    plainParts.push(`# ${title.trim()}`);
    htmlParts.push(`<h1>${escapeHtml(title.trim())}</h1>`);
  }

  for (const b of filteredBlocks) {
    const formatted = formatBlockItem(b, tasks, stages);
    plainParts.push(formatted.plain);
    htmlParts.push(formatted.html);
  }

  return {
    plain: plainParts.join("\n\n"),
    html: htmlParts.join("\n"),
  };
}

async function copyToClipboard(plainText: string, htmlText: string): Promise<boolean> {
  try {
    if (typeof window !== "undefined" && navigator?.clipboard) {
      if (typeof ClipboardItem !== "undefined" && htmlText) {
        try {
          const blobText = new Blob([plainText], { type: "text/plain" });
          const blobHtml = new Blob([htmlText], { type: "text/html" });
          await navigator.clipboard.write([
            new ClipboardItem({
              "text/plain": blobText,
              "text/html": blobHtml,
            }),
          ]);
          return true;
        } catch {
          // Fall back to writeText
        }
      }
      if (navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(plainText);
        return true;
      }
    }
  } catch {
    // Fall back to execCommand
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = plainText;
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const successful = document.execCommand("copy");
    document.body.removeChild(textarea);
    return successful;
  } catch (err) {
    console.error("Clipboard copy failed:", err);
    return false;
  }
}

interface DocumentEditorProps {
  pageId: string;
  onToggleSidebar?: () => void;
  onOpenAiCopilot?: () => void;
  onCreateNewPage?: () => void;
}

export function DocumentEditor({
  pageId,
  onToggleSidebar,
  onOpenAiCopilot,
  onCreateNewPage,
}: DocumentEditorProps) {
  const [page, setPage] = useState<LocalPage | null>(null);
  const [title, setTitle] = useState("");
  const [blocks, setBlocks] = useState<BlockItem[]>([]);
  const [secretToken, setSecretToken] = useState<string | null>(null);
  const [slashMenuIndex, setSlashMenuIndex] = useState<number | null>(null);
  const [slashQuery, setSlashQuery] = useState("");

  // Notion-style Cover Banner & Page Icon State
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [coverPosition, setCoverPosition] = useState<number>(50);
  const [pageIcon, setPageIcon] = useState<string | null>(null);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [coverPickerTab, setCoverPickerTab] = useState<"gallery" | "upload" | "link">("gallery");
  const [coverLinkInput, setCoverLinkInput] = useState("");
  const [isRepositioningCover, setIsRepositioningCover] = useState(false);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [isCanvasDragOver, setIsCanvasDragOver] = useState(false);

  const coverUrlRef = useRef<string | null>(null);
  coverUrlRef.current = coverUrl;
  const coverPositionRef = useRef<number>(50);
  coverPositionRef.current = coverPosition;
  const pageIconRef = useRef<string | null>(null);
  pageIconRef.current = pageIcon;

  // Book Note Sheets / Pages State (multi-page notes with book-like navigation)
  const [sheets, setSheets] = useState<NoteSheet[]>([{ id: "sheet-1", blocks: [] }]);
  const [currentSheetIndex, setCurrentSheetIndex] = useState<number>(0);
  const sheetsRef = useRef<NoteSheet[]>(sheets);
  sheetsRef.current = sheets;
  const currentSheetIndexRef = useRef<number>(currentSheetIndex);
  currentSheetIndexRef.current = currentSheetIndex;
  const canvasScrollRef = useRef<HTMLDivElement | null>(null);

  // Document Preferences & Autocorrect State
  const [layout, setLayout] = useState<"centered" | "full">("centered");
  const [fontFamily, setFontFamily] = useState<"sans" | "serif" | "mono">("sans");
  const [fontSize, setFontSize] = useState<"small" | "normal">("normal");
  const [autoCorrectEnabled, setAutoCorrectEnabled] = useState(true);
  const [isFixingGrammar, setIsFixingGrammar] = useState(false);
  const [grammarStatus, setGrammarStatus] = useState<string | null>(null);
  const [grammarIssues, setGrammarIssues] = useState<GrammarIssue[]>([]);
  const [grammarDrawerOpen, setGrammarDrawerOpen] = useState(false);
  const [ignoredWordsForever, setIgnoredWordsForever] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();
    try {
      const raw = localStorage.getItem(IGNORED_WORDS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return new Set(parsed.map((w) => String(w).toLowerCase()));
      }
    } catch {
      // ignore storage errors
    }
    return new Set();
  });
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [sharePopoverOpen, setSharePopoverOpen] = useState(false);

  // Note Lock Security State
  const [unlockedPageIds, setUnlockedPageIds] = useState<Set<string>>(sessionUnlockedPageIds);
  const [isSetPinModalOpen, setIsSetPinModalOpen] = useState(false);

  // Project Tasks & Stages for Interactive Task Blocks
  const [availableTasks, setAvailableTasks] = useState<LocalTask[]>([]);
  const [availableStages, setAvailableStages] = useState<LocalProjectStage[]>([]);
  const [activeTaskPickerBlockId, setActiveTaskPickerBlockId] = useState<string | null>(null);
  const [taskSearchQuery, setTaskSearchQuery] = useState("");
  const [editingTask, setEditingTask] = useState<LocalTask | null>(null);
  const [hoveredCardTaskId, setHoveredCardTaskId] = useState<string | null>(null);

  // Canvas Selection & Multi-Block Copy State
  const [isAllSelected, setIsAllSelected] = useState(false);
  const [selectedBlockIds, setSelectedBlockIds] = useState<Set<string>>(new Set());
  const [copiedToast, setCopiedToast] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const lastCtrlARef = useRef<{ blockId: string; time: number } | null>(null);
  const selectionAnchorIdxRef = useRef<number | null>(null);
  const isDraggingMouseRef = useRef(false);
  const dragStartIndexRef = useRef<number | null>(null);

  // Auto-resize for textareas to prevent scroll jumps
  const textareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());

  const autoResizeTextarea = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    const container = el.closest(".overflow-y-auto");
    const prevScrollTop = container ? container.scrollTop : 0;

    el.style.height = "0px";
    const targetHeight = Math.max(el.scrollHeight, 24);
    el.style.height = `${targetHeight}px`;

    if (container && container.scrollTop !== prevScrollTop) {
      container.scrollTop = prevScrollTop;
    }
  }, []);

  const registerTextarea = useCallback(
    (id: string, el: HTMLTextAreaElement | null) => {
      if (el) {
        const isFirst = !textareaRefs.current.has(id);
        textareaRefs.current.set(id, el);
        if (isFirst) {
          autoResizeTextarea(el);
        }
      } else {
        textareaRefs.current.delete(id);
      }
    },
    [autoResizeTextarea]
  );

  const loadProjectData = useCallback(async () => {
    try {
      const tasks = await localDb.tasks.filter((t) => !t.deletedAt).toArray();
      const stages = await localDb.projectStages.toArray();
      setAvailableTasks(tasks);
      setAvailableStages(stages);
    } catch (err) {
      console.warn("Failed to load tasks/stages in editor:", err);
    }
  }, []);

  useEffect(() => {
    async function loadPage() {
      const p = await localDb.pages.get(pageId);
      if (p) {
        setPage(p);
        setTitle(p.title);
        setSecretToken(p.secretToken || null);
        setPageIcon(p.icon || null);
        pageIconRef.current = p.icon || null;
        setCoverUrl(p.content?.coverUrl || null);
        coverUrlRef.current = p.content?.coverUrl || null;
        const pos = typeof p.content?.coverPosition === "number" ? p.content.coverPosition : 50;
        setCoverPosition(pos);
        coverPositionRef.current = pos;
        if (p.layout) setLayout(p.layout as any);
        if (p.fontFamily) setFontFamily(p.fontFamily as any);
        if (p.fontSize) setFontSize(p.fontSize as any);
        const loadedSheets: NoteSheet[] =
          Array.isArray(p.content?.sheets) && p.content.sheets.length > 0
            ? p.content.sheets
            : [
                {
                  id: "sheet-1",
                  blocks: p.content?.blocks || [
                    { id: "b1", type: "heading", level: 1, text: p.title || "Untitled Document" },
                    { id: "b2", type: "paragraph", text: "" },
                  ],
                },
              ];
        const sheetIdx =
          typeof p.content?.currentSheetIndex === "number" &&
          p.content.currentSheetIndex >= 0 &&
          p.content.currentSheetIndex < loadedSheets.length
            ? p.content.currentSheetIndex
            : 0;

        setSheets(loadedSheets);
        sheetsRef.current = loadedSheets;
        setCurrentSheetIndex(sheetIdx);
        currentSheetIndexRef.current = sheetIdx;
        setBlocks(loadedSheets[sheetIdx].blocks);
      }
    }
    loadPage();
    loadProjectData();

    const interval = setInterval(loadProjectData, 3000);
    return () => clearInterval(interval);
  }, [pageId, loadProjectData]);

  const handleUpdatePreferences = async (
    newLayout?: "centered" | "full",
    newFont?: "sans" | "serif" | "mono",
    newSize?: "small" | "normal"
  ) => {
    const nextLayout = newLayout ?? layout;
    const nextFont = newFont ?? fontFamily;
    const nextSize = newSize ?? fontSize;
    if (newLayout) setLayout(nextLayout);
    if (newFont) setFontFamily(nextFont);
    if (newSize) setFontSize(nextSize);

    if (page) {
      const updatedPage: LocalPage = {
        ...page,
        layout: nextLayout,
        fontFamily: nextFont,
        fontSize: nextSize,
        version: page.version + 1,
        updatedAt: new Date(),
      };
      setPage(updatedPage);
      await localDb.pages.put(updatedPage);
      await syncManager.queueMutation("page", page.id, "UPSERT", {
        title,
        content: { blocks },
        layout: nextLayout,
        fontFamily: nextFont,
        fontSize: nextSize,
        secretToken,
        isPrivate: page.isPrivate,
        isLocked: page.isLocked,
        workspaceId: page.workspaceId,
      });
    }
  };

  const handleTogglePrivate = async () => {
    if (!page) return;
    const nextPrivate = !page.isPrivate;
    const updatedPage: LocalPage = {
      ...page,
      isPrivate: nextPrivate,
      version: (page.version || 1) + 1,
      updatedAt: new Date(),
    };
    setPage(updatedPage);
    await localDb.pages.put(updatedPage);
    await syncManager.queueMutation("page", page.id, "UPSERT", {
      title,
      content: { blocks },
      isPrivate: nextPrivate,
      isLocked: page.isLocked,
      layout,
      fontFamily,
      fontSize,
      secretToken,
      workspaceId: page.workspaceId,
    });
  };

  const handleToggleLock = async () => {
    if (!page) return;

    if (!page.isLocked) {
      // Check if user has a PIN configured
      try {
        const res = await fetch("/api/user/pin");
        const data = await res.json();
        if (!data.ok || !data.hasPin) {
          setIsSetPinModalOpen(true);
          return;
        }
      } catch {
        setIsSetPinModalOpen(true);
        return;
      }
    }

    const nextLocked = !page.isLocked;
    const updatedPage: LocalPage = {
      ...page,
      isLocked: nextLocked,
      version: (page.version || 1) + 1,
      updatedAt: new Date(),
    };
    setPage(updatedPage);
    if (!nextLocked) {
      sessionUnlockedPageIds.delete(page.id);
      setUnlockedPageIds(new Set(sessionUnlockedPageIds));
    } else {
      sessionUnlockedPageIds.add(page.id);
      setUnlockedPageIds(new Set(sessionUnlockedPageIds));
    }
    await localDb.pages.put(updatedPage);
    await syncManager.queueMutation("page", page.id, "UPSERT", {
      title,
      content: { blocks },
      isPrivate: page.isPrivate,
      isLocked: nextLocked,
      layout,
      fontFamily,
      fontSize,
      secretToken,
      workspaceId: page.workspaceId,
    });
  };

  const handlePinSetSuccess = async () => {
    if (!page) return;
    const updatedPage: LocalPage = {
      ...page,
      isLocked: true,
      version: (page.version || 1) + 1,
      updatedAt: new Date(),
    };
    setPage(updatedPage);
    sessionUnlockedPageIds.add(page.id);
    setUnlockedPageIds(new Set(sessionUnlockedPageIds));
    await localDb.pages.put(updatedPage);
    await syncManager.queueMutation("page", page.id, "UPSERT", {
      title,
      content: { blocks },
      isPrivate: page.isPrivate,
      isLocked: true,
      layout,
      fontFamily,
      fontSize,
      secretToken,
      workspaceId: page.workspaceId,
    });
  };

  const handleUpdateFromSharePopover = async (delta: Partial<LocalPage>) => {
    if (!page) return;
    const updatedPage: LocalPage = {
      ...page,
      ...delta,
      version: page.version + 1,
      updatedAt: new Date(),
    };
    setPage(updatedPage);
    if (delta.secretToken !== undefined) {
      setSecretToken(delta.secretToken);
    }
    await localDb.pages.put(updatedPage);
    await syncManager.queueMutation("page", page.id, "UPSERT", {
      title,
      content: { blocks },
      ...delta,
      isPrivate: page.isPrivate,
      workspaceId: page.workspaceId,
    });
  };

  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastSavedVersionRef = useRef<number>(0);
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);

  // Poll for remote page updates
  useEffect(() => {
    const pollInterval = setInterval(async () => {
      if (!pageId) return;
      const remote = await localDb.pages.get(pageId);
      if (!remote) return;

      if (remote.version > lastSavedVersionRef.current) {
        lastSavedVersionRef.current = remote.version;
        setPage(remote);

        if (remote.title && remote.title !== title && document.activeElement?.id !== "doc-title-input") {
          setTitle(remote.title);
        }

        const remoteBlocks = remote.content?.blocks;
        if (Array.isArray(remoteBlocks) && remoteBlocks.length > 0) {
          setBlocks((currentBlocks) => {
            if (JSON.stringify(currentBlocks) === JSON.stringify(remoteBlocks)) {
              return currentBlocks;
            }

            if (focusedBlockId) {
              const activeCurrent = currentBlocks.find((b) => b.id === focusedBlockId);
              return remoteBlocks.map((rb) => {
                if (rb.id === focusedBlockId && activeCurrent) {
                  return activeCurrent;
                }
                return rb;
              });
            }

            return remoteBlocks;
          });
        }
      }
    }, 1500);

    return () => clearInterval(pollInterval);
  }, [pageId, focusedBlockId, title]);

  // Debounced autosave
  const saveContent = useCallback(
    async (
      updatedTitle: string,
      updatedBlocks: BlockItem[],
      currentToken: string | null,
      customSheets?: NoteSheet[],
      customSheetIndex?: number,
      overrides?: {
        coverUrl?: string | null;
        coverPosition?: number;
        icon?: string | null;
      }
    ) => {
      if (!page) return;

      const nextVersion = (page.version || 1) + 1;
      lastSavedVersionRef.current = nextVersion;

      const activeIdx = customSheetIndex !== undefined ? customSheetIndex : currentSheetIndexRef.current;
      const baseSheets = customSheets || sheetsRef.current;
      const nextSheets = baseSheets.map((s, idx) =>
        idx === activeIdx ? { ...s, blocks: updatedBlocks } : s
      );
      if (nextSheets.length === 0) {
        nextSheets.push({ id: "sheet-1", blocks: updatedBlocks });
      }

      sheetsRef.current = nextSheets;
      currentSheetIndexRef.current = activeIdx;

      const nextCoverUrl = overrides?.coverUrl !== undefined ? overrides.coverUrl : coverUrlRef.current;
      const nextCoverPos = overrides?.coverPosition !== undefined ? overrides.coverPosition : coverPositionRef.current;
      const nextIcon = overrides?.icon !== undefined ? overrides.icon : pageIconRef.current;

      const nextContent = {
        blocks: updatedBlocks,
        sheets: nextSheets,
        currentSheetIndex: activeIdx,
        coverUrl: nextCoverUrl,
        coverPosition: nextCoverPos,
      };

      const updatedPage: LocalPage = {
        ...page,
        title: updatedTitle,
        icon: nextIcon,
        secretToken: currentToken,
        content: nextContent,
        version: nextVersion,
        updatedAt: new Date(),
      };

      await localDb.pages.put(updatedPage);
      await syncManager.queueMutation("page", page.id, "UPSERT", {
        title: updatedTitle,
        icon: nextIcon,
        content: nextContent,
        secretToken: currentToken,
        isPrivate: page.isPrivate,
        isLocked: page.isLocked,
        workspaceId: page.workspaceId,
      });
    },
    [page]
  );

  const handleUpdateCover = (nextCover: string | null, nextPos?: number) => {
    const pos = nextPos !== undefined ? nextPos : coverPosition;
    setCoverUrl(nextCover);
    coverUrlRef.current = nextCover;
    setCoverPosition(pos);
    coverPositionRef.current = pos;
    saveContent(title, blocks, secretToken, undefined, undefined, {
      coverUrl: nextCover,
      coverPosition: pos,
    });
  };

  const handleCoverFileUpload = (file: File) => {
    if (!file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      if (!dataUrl) return;
      const img = new (window as any).Image();
      img.onload = () => {
        let { width, height } = img;
        const maxDim = 1800;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            handleUpdateCover(canvas.toDataURL("image/jpeg", 0.85), 50);
            setCoverPickerOpen(false);
            return;
          }
        }
        handleUpdateCover(dataUrl, 50);
        setCoverPickerOpen(false);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleUpdateIcon = (nextIcon: string | null) => {
    setPageIcon(nextIcon);
    pageIconRef.current = nextIcon;
    setIconPickerOpen(false);
    saveContent(title, blocks, secretToken, undefined, undefined, { icon: nextIcon });
  };

  // Word-like viewport boundary check: only scroll if typing at the very bottom edge (~2cm / 75px)
  const ensureBlockVisible = useCallback((el: HTMLElement) => {
    if (!canvasScrollRef.current) return;
    const container = canvasScrollRef.current;
    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();

    // 2 cm threshold (~75px) from the bottom of the visible viewport
    const bottomThreshold = containerRect.bottom - 75;

    if (elRect.bottom > bottomThreshold) {
      const delta = elRect.bottom - bottomThreshold;
      container.scrollBy({ top: delta, behavior: "smooth" });
    } else if (elRect.top < containerRect.top + 60) {
      const delta = elRect.top - (containerRect.top + 60);
      container.scrollBy({ top: delta, behavior: "smooth" });
    }
  }, []);

  // Book-like Note Page Navigation Handlers
  const handleAddSheet = () => {
    const updatedSheets = sheets.map((s, idx) =>
      idx === currentSheetIndex ? { ...s, blocks } : s
    );
    const newSheet: NoteSheet = {
      id: `sheet_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      blocks: [
        { id: `b_${Date.now()}_1`, type: "paragraph", text: "" },
      ],
    };
    const nextSheets = [...updatedSheets, newSheet];
    const nextIndex = nextSheets.length - 1;

    setSheets(nextSheets);
    setCurrentSheetIndex(nextIndex);
    setBlocks(newSheet.blocks);
    saveContent(title, newSheet.blocks, secretToken, nextSheets, nextIndex);
    showToast(`Created Page ${nextIndex + 1}`);

    if (canvasScrollRef.current) {
      canvasScrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
    setTimeout(() => {
      const el = document.getElementById(`block-input-${newSheet.blocks[0].id}`);
      if (el) el.focus();
      if (el) {
        el.focus({ preventScroll: true });
        ensureBlockVisible(el);
      }
    }, 100);
  };

  const handlePrevSheet = () => {
    if (currentSheetIndex <= 0) return;
    const updatedSheets = sheets.map((s, idx) =>
      idx === currentSheetIndex ? { ...s, blocks } : s
    );
    const prevIndex = currentSheetIndex - 1;
    const targetBlocks = updatedSheets[prevIndex].blocks;

    setSheets(updatedSheets);
    setCurrentSheetIndex(prevIndex);
    setBlocks(targetBlocks);
    saveContent(title, targetBlocks, secretToken, updatedSheets, prevIndex);

    if (canvasScrollRef.current) {
      canvasScrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleNextSheet = () => {
    if (currentSheetIndex >= sheets.length - 1) return;
    const updatedSheets = sheets.map((s, idx) =>
      idx === currentSheetIndex ? { ...s, blocks } : s
    );
    const nextIndex = currentSheetIndex + 1;
    const targetBlocks = updatedSheets[nextIndex].blocks;

    setSheets(updatedSheets);
    setCurrentSheetIndex(nextIndex);
    setBlocks(targetBlocks);
    saveContent(title, targetBlocks, secretToken, updatedSheets, nextIndex);

    if (canvasScrollRef.current) {
      canvasScrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleDeleteSheet = () => {
    if (sheets.length <= 1) return;
    const confirmDelete = window.confirm(
      `Delete Page ${currentSheetIndex + 1} of ${sheets.length}? This will permanently remove all text on this page.`
    );
    if (!confirmDelete) return;

    const nextSheets = sheets.filter((_, idx) => idx !== currentSheetIndex);
    const nextIndex = Math.min(currentSheetIndex, nextSheets.length - 1);
    const targetBlocks = nextSheets[nextIndex].blocks;

    setSheets(nextSheets);
    setCurrentSheetIndex(nextIndex);
    setBlocks(targetBlocks);
    saveContent(title, targetBlocks, secretToken, nextSheets, nextIndex);
    showToast(`Deleted page. Now on Page ${nextIndex + 1}`);
  };

  const scheduleSave = (updatedTitle: string, updatedBlocks: BlockItem[]) => {
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      saveContent(updatedTitle, updatedBlocks, secretToken);
    }, 350);
  };

  const handleTitleChange = (val: string) => {
    setTitle(val);
    scheduleSave(val, blocks);
  };

  const handleBlockTextChange = (id: string, text: string) => {
    const idx = blocks.findIndex((b) => b.id === id);

    // Check for /task slash command typed directly into block
    if (text.trim() === "/task") {
      const updated = blocks.map((b) => (b.id === id ? { ...b, type: "task" as const, text: "" } : b));
      setBlocks(updated);
      setSlashMenuIndex(null);
      setSlashQuery("");
      setActiveTaskPickerBlockId(id);
      scheduleSave(title, updated);
      return;
    }

    // Check for /image or /picture slash command typed directly into block
    if (text.trim() === "/image" || text.trim() === "/picture") {
      const updated = blocks.map((b) => (b.id === id ? { ...b, type: "image" as const, text: "" } : b));
      setBlocks(updated);
      setSlashMenuIndex(null);
      setSlashQuery("");
      scheduleSave(title, updated);
      return;
    }

    // Open Notion-style slash command menu when typing "/" at start of block
    const currentBlock = blocks[idx];
    if (
      idx !== -1 &&
      currentBlock &&
      currentBlock.type !== "image" &&
      currentBlock.type !== "task" &&
      text.startsWith("/") &&
      !text.includes(" ") &&
      !text.includes("\n") &&
      text.length <= 16
    ) {
      setSlashMenuIndex(idx);
      setSlashQuery(text.slice(1).toLowerCase());
    } else if (slashMenuIndex === idx) {
      setSlashMenuIndex(null);
      setSlashQuery("");
    }

    let finalText = text;
    if (autoCorrectEnabled && !text.startsWith("/")) {
      const res = autoCorrectOnInput(text);
      if (res.corrected) {
        finalText = res.text;
      }
    }
    const updated = blocks.map((b) => (b.id === id ? { ...b, text: finalText } : b));
    setBlocks(updated);
    scheduleSave(title, updated);
  };

  const handleUpdateImageWidth = (id: string, width: "sm" | "md" | "full") => {
    const updated = blocks.map((b) => (b.id === id ? { ...b, width } : b));
    setBlocks(updated);
    saveContent(title, updated, secretToken);
  };

  const handleInspectGrammar = async () => {
    if (isFixingGrammar) return;
    setIsFixingGrammar(true);
    setGrammarStatus("Checking spelling & grammar...");

    try {
      const res = await fetch("/api/grammar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inspect: true,
          title,
          blocks,
        }),
      });

      if (!res.ok) {
        setGrammarStatus("Grammar service unavailable");
        setTimeout(() => setGrammarStatus(null), 3000);
        return;
      }

      const data = await res.json();
      const rawIssues: GrammarIssue[] = Array.isArray(data.issues) ? data.issues : [];
      const filtered = rawIssues.filter(
        (iss) => !ignoredWordsForever.has(iss.original.trim().toLowerCase())
      );

      setGrammarIssues(filtered);
      setGrammarDrawerOpen(true);

      if (filtered.length > 0) {
        setGrammarStatus(`${filtered.length} suggestion${filtered.length === 1 ? "" : "s"}`);
      } else {
        setGrammarStatus("No issues found");
      }
    } catch {
      setGrammarStatus("Grammar service unavailable");
    } finally {
      setIsFixingGrammar(false);
      setTimeout(() => setGrammarStatus(null), 3500);
    }
  };

  const handleJumpToIssue = (issue: GrammarIssue) => {
    const targetId = issue.targetType === "title" ? "doc-title-input" : `block-input-${issue.blockId}`;
    const el = document.getElementById(targetId) as HTMLTextAreaElement | HTMLInputElement | null;
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus({ preventScroll: true });
      if ("setSelectionRange" in el) {
        try {
          el.setSelectionRange(issue.offset, issue.offset + issue.length);
        } catch {
          // ignore range errors
        }
      }
    }
  };

  const handleApplyGrammarFix = (issue: GrammarIssue, replacement: string) => {
    const delta = replacement.length - issue.length;

    if (issue.targetType === "title") {
      const currentSlice = title.slice(issue.offset, issue.offset + issue.length);
      let nextTitle = title;
      if (currentSlice === issue.original) {
        nextTitle = title.slice(0, issue.offset) + replacement + title.slice(issue.offset + issue.length);
      } else {
        nextTitle = title.replace(issue.original, replacement);
      }
      setTitle(nextTitle);
      saveContent(nextTitle, blocks, secretToken);
    } else if (issue.blockId) {
      const nextBlocks = blocks.map((b) => {
        if (b.id !== issue.blockId || !b.text) return b;
        const currentSlice = b.text.slice(issue.offset, issue.offset + issue.length);
        const updatedText =
          currentSlice === issue.original
            ? b.text.slice(0, issue.offset) + replacement + b.text.slice(issue.offset + issue.length)
            : b.text.replace(issue.original, replacement);
        return { ...b, text: updatedText };
      });
      setBlocks(nextBlocks);
      saveContent(title, nextBlocks, secretToken);
    }

    // Remove applied issue and shift offsets for subsequent issues in the same target
    setGrammarIssues((prev) =>
      prev
        .filter((item) => item.id !== issue.id)
        .map((item) => {
          const sameTarget =
            item.targetType === issue.targetType &&
            (issue.targetType === "title" || item.blockId === issue.blockId);
          if (sameTarget && item.offset > issue.offset) {
            return { ...item, offset: item.offset + delta };
          }
          return item;
        })
    );
    showToast(`Replaced "${issue.original}" with "${replacement}"`);
  };

  const handleIgnoreGrammarOnce = (issueId: string) => {
    setGrammarIssues((prev) => prev.filter((item) => item.id !== issueId));
  };

  const handleIgnoreGrammarForever = (word: string) => {
    const normalized = word.trim().toLowerCase();
    const nextSet = new Set(ignoredWordsForever);
    nextSet.add(normalized);
    setIgnoredWordsForever(nextSet);
    try {
      localStorage.setItem(IGNORED_WORDS_STORAGE_KEY, JSON.stringify(Array.from(nextSet)));
    } catch {
      // ignore storage errors
    }
    setGrammarIssues((prev) =>
      prev.filter((item) => item.original.trim().toLowerCase() !== normalized)
    );
    showToast(`Ignored "${word}" forever`);
  };

  const handleToggleCheck = (id: string) => {
    const updated = blocks.map((b) => (b.id === id ? { ...b, checked: !b.checked } : b));
    setBlocks(updated);
    saveContent(title, updated, secretToken);
  };

  const applyImageUrl = (url: string, afterIndex?: number, existingBlockId?: string) => {
    if (existingBlockId) {
      const updated = blocks.map((b) => (b.id === existingBlockId ? { ...b, url } : b));
      setBlocks(updated);
      saveContent(title, updated, secretToken);
    } else {
      const newBlock: BlockItem = {
        id: `b_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        type: "image",
        url,
        text: "",
      };
      let updated: BlockItem[];
      if (afterIndex !== undefined) {
        updated = [...blocks.slice(0, afterIndex + 1), newBlock, ...blocks.slice(afterIndex + 1)];
      } else {
        updated = [...blocks, newBlock];
      }
      setBlocks(updated);
      setSlashMenuIndex(null);
      saveContent(title, updated, secretToken);
    }
  };

  const handleImageUpload = (file: File, afterIndex?: number, existingBlockId?: string) => {
    if (!file.type.startsWith("image/")) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      if (!dataUrl) return;

      const img = new (window as any).Image();
      img.onload = () => {
        let { width, height } = img;
        const maxDim = 1600;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            applyImageUrl(canvas.toDataURL("image/jpeg", 0.85), afterIndex, existingBlockId);
            return;
          }
        }
        applyImageUrl(dataUrl, afterIndex, existingBlockId);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleCanvasPaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith("image/")) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          handleImageUpload(file);
          return;
        }
      }
    }
  };

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 2500);
  }, []);

  const selectAllCanvas = useCallback(() => {
    setIsAllSelected(true);
    setSelectedBlockIds(new Set(blocks.map((b) => b.id)));
  }, [blocks]);

  const clearSelection = useCallback(() => {
    setIsAllSelected(false);
    setSelectedBlockIds(new Set());
    selectionAnchorIdxRef.current = null;
    isDraggingMouseRef.current = false;
    dragStartIndexRef.current = null;
  }, []);

  const handleCopyEntireNote = useCallback(async () => {
    let plain = "";
    let html = "";
    if (sheets.length > 1) {
      const sheetPartsPlain: string[] = [];
      const sheetPartsHtml: string[] = [];
      if (title.trim()) {
        sheetPartsPlain.push(`# ${title.trim()}`);
        sheetPartsHtml.push(`<h1>${escapeHtml(title.trim())}</h1>`);
      }
      sheets.forEach((sheet, idx) => {
        const sheetBlocks = idx === currentSheetIndex ? blocks : sheet.blocks;
        const formatted = formatNoteContent("", sheetBlocks, availableTasks, availableStages);
        sheetPartsPlain.push(`--- Page ${idx + 1} ---\n\n${formatted.plain}`);
        sheetPartsHtml.push(`<hr /><h3>Page ${idx + 1}</h3>${formatted.html}`);
      });
      plain = sheetPartsPlain.join("\n\n");
      html = sheetPartsHtml.join("\n");
    } else {
      const formatted = formatNoteContent(title, blocks, availableTasks, availableStages);
      plain = formatted.plain;
      html = formatted.html;
    }
    const success = await copyToClipboard(plain, html);
    if (success) {
      setCopiedToast(true);
      setTimeout(() => setCopiedToast(false), 2000);
      showToast(sheets.length > 1 ? `Copied all ${sheets.length} pages to clipboard` : `Copied note to clipboard (${blocks.length} blocks)`);
    } else {
      showToast("Failed to copy note to clipboard");
    }
  }, [title, blocks, sheets, currentSheetIndex, availableTasks, availableStages, showToast]);

  const handleCopySelectedBlocks = useCallback(async () => {
    if (selectedBlockIds.size === 0) return;
    const { plain, html } = formatNoteContent(
      isAllSelected ? title : "",
      blocks,
      availableTasks,
      availableStages,
      selectedBlockIds
    );
    const success = await copyToClipboard(plain, html);
    if (success) {
      setCopiedToast(true);
      setTimeout(() => setCopiedToast(false), 2000);
      showToast(`Copied ${selectedBlockIds.size} block${selectedBlockIds.size > 1 ? "s" : ""} to clipboard`);
    }
  }, [isAllSelected, title, blocks, availableTasks, availableStages, selectedBlockIds, showToast]);

  const handleCopySingleBlock = useCallback(
    async (block: BlockItem) => {
      const { plain, html } = formatBlockItem(block, availableTasks, availableStages);
      const success = await copyToClipboard(plain, html);
      if (success) {
        showToast("Block copied to clipboard");
      }
    },
    [availableTasks, availableStages, showToast]
  );

  const handleFocusBlock = useCallback(
    (blockId: string) => {
      if (isAllSelected || selectedBlockIds.size > 0) {
        clearSelection();
      }
      setFocusedBlockId(blockId);
    },
    [isAllSelected, selectedBlockIds, clearSelection]
  );

  const handleBlockRowClick = (blockId: string, idx: number, e: React.MouseEvent) => {
    if (e.shiftKey) {
      e.preventDefault();
      const anchorIdx = selectionAnchorIdxRef.current ?? idx;
      const start = Math.min(anchorIdx, idx);
      const end = Math.max(anchorIdx, idx);
      const rangeIds = new Set(blocks.slice(start, end + 1).map((b) => b.id));
      setSelectedBlockIds(rangeIds);
      setIsAllSelected(rangeIds.size === blocks.length);
    } else {
      selectionAnchorIdxRef.current = idx;
    }
  };

  // Intercept native copy event across the document
  useEffect(() => {
    const handleNativeCopy = (e: ClipboardEvent) => {
      const activeEl = document.activeElement;
      const isTypingInInput =
        activeEl instanceof HTMLTextAreaElement || activeEl instanceof HTMLInputElement;

      if (isAllSelected) {
        e.preventDefault();
        const { plain, html } = formatNoteContent(title, blocks, availableTasks, availableStages);
        e.clipboardData?.setData("text/plain", plain);
        e.clipboardData?.setData("text/html", html);
        setCopiedToast(true);
        setTimeout(() => setCopiedToast(false), 2000);
        showToast(`Copied entire note to clipboard (${blocks.length} blocks)`);
        return;
      }

      if (selectedBlockIds.size > 0 && !isTypingInInput) {
        e.preventDefault();
        const { plain, html } = formatNoteContent(
          "",
          blocks,
          availableTasks,
          availableStages,
          selectedBlockIds
        );
        e.clipboardData?.setData("text/plain", plain);
        e.clipboardData?.setData("text/html", html);
        setCopiedToast(true);
        setTimeout(() => setCopiedToast(false), 2000);
        showToast(`Copied ${selectedBlockIds.size} block${selectedBlockIds.size > 1 ? "s" : ""} to clipboard`);
        return;
      }
    };

    document.addEventListener("copy", handleNativeCopy);
    return () => document.removeEventListener("copy", handleNativeCopy);
  }, [isAllSelected, selectedBlockIds, title, blocks, availableTasks, availableStages, showToast]);

  // Global keydown listener for selection navigation and hotkeys
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (editingTask || isSetPinModalOpen || sharePopoverOpen) return;

      const activeEl = document.activeElement;
      const isInsideInput =
        activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement;

      // Escape key clears any active selection
      if (e.key === "Escape") {
        if (isAllSelected || selectedBlockIds.size > 0) {
          e.preventDefault();
          clearSelection();
        }
        return;
      }

      // Ctrl+A / Cmd+A when focus is outside any textarea/input (e.g. canvas background or handle)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a" && !isInsideInput) {
        e.preventDefault();
        selectAllCanvas();
        return;
      }

      // Ctrl+C / Cmd+C when canvas is selected
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "c") {
        if (isAllSelected) {
          e.preventDefault();
          handleCopyEntireNote();
          return;
        }
        if (selectedBlockIds.size > 0 && !isInsideInput) {
          e.preventDefault();
          handleCopySelectedBlocks();
          return;
        }
      }

      // Arrow navigation when multiple blocks are selected
      if ((isAllSelected || selectedBlockIds.size > 0) && !isInsideInput) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const selectedIndices = blocks
            .map((b, i) => (selectedBlockIds.has(b.id) ? i : -1))
            .filter((i) => i >= 0);
          clearSelection();
          const targetIndex =
            e.key === "ArrowDown"
              ? Math.min((selectedIndices[selectedIndices.length - 1] ?? 0) + 1, blocks.length - 1)
              : Math.max((selectedIndices[0] ?? 0) - 1, 0);
          const targetBlock = blocks[targetIndex];
          if (targetBlock) {
            const el = document.getElementById(`block-input-${targetBlock.id}`);
            if (el) el.focus();
            if (el) {
              el.focus({ preventScroll: true });
              ensureBlockVisible(el);
            }
          }
        }
      }
    };

    const handleWindowMouseUp = () => {
      isDraggingMouseRef.current = false;
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    window.addEventListener("mouseup", handleWindowMouseUp);
    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
      window.removeEventListener("mouseup", handleWindowMouseUp);
    };
  }, [
    editingTask,
    isSetPinModalOpen,
    sharePopoverOpen,
    isAllSelected,
    selectedBlockIds,
    blocks,
    clearSelection,
    selectAllCanvas,
    handleCopyEntireNote,
    handleCopySelectedBlocks,
  ]);

  // Keyboard navigation & block management
  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
    block: BlockItem,
    idx: number
  ) => {
    // Intercept Ctrl+A / Cmd+A in block textareas
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
      const target = e.currentTarget;
      const isEntireBlockSelected =
        target.selectionStart === 0 && target.selectionEnd === target.value.length;
      const now = Date.now();
      const isQuickDoubleTap =
        lastCtrlARef.current &&
        lastCtrlARef.current.blockId === block.id &&
        now - lastCtrlARef.current.time < 800;

      lastCtrlARef.current = { blockId: block.id, time: now };

      // If the block text is already fully selected OR user pressed Ctrl+A twice OR block is empty
      if (isEntireBlockSelected || isQuickDoubleTap || !block.text) {
        e.preventDefault();
        target.blur();
        selectAllCanvas();
        return;
      }
    }

    // Shift + ArrowDown at the end of block: expand selection to next block
    if (e.shiftKey && e.key === "ArrowDown" && idx < blocks.length - 1) {
      const target = e.currentTarget;
      if (target.selectionEnd === target.value.length) {
        e.preventDefault();
        target.blur();
        selectionAnchorIdxRef.current = idx;
        setSelectedBlockIds(new Set([block.id, blocks[idx + 1].id]));
        return;
      }
    }

    // Shift + ArrowUp at start of block: expand selection to previous block
    if (e.shiftKey && e.key === "ArrowUp" && idx > 0) {
      const target = e.currentTarget;
      if (target.selectionStart === 0) {
        e.preventDefault();
        target.blur();
        selectionAnchorIdxRef.current = idx;
        setSelectedBlockIds(new Set([block.id, blocks[idx - 1].id]));
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();

      if ((block.type === "bullet" || block.type === "check") && (!block.text || block.text.trim() === "")) {
        const updated = blocks.map((b, i) => (i === idx ? { ...b, type: "paragraph" as const } : b));
        setBlocks(updated);
        saveContent(title, updated, secretToken);
        return;
      }

      const nextType: BlockItem["type"] =
        block.type === "bullet" || block.type === "check" ? block.type : "paragraph";

      const newBlock: BlockItem = {
        id: `b_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        type: nextType,
        text: "",
        checked: false,
      };

      const updated = [...blocks.slice(0, idx + 1), newBlock, ...blocks.slice(idx + 1)];
      setBlocks(updated);
      saveContent(title, updated, secretToken);

      setTimeout(() => {
        const el = document.getElementById(`block-input-${newBlock.id}`);
        if (el) el.focus();
        if (el) {
          el.focus({ preventScroll: true });
          ensureBlockVisible(el);
        }
      }, 20);
      return;
    }

    if (e.key === "Backspace" && (!block.text || block.text === "")) {
      if (blocks.length > 1) {
        e.preventDefault();
        const prevBlock = blocks[idx - 1];
        const updated = blocks.filter((b) => b.id !== block.id);
        setBlocks(updated);
        saveContent(title, updated, secretToken);

        if (prevBlock) {
          setTimeout(() => {
            const el = document.getElementById(`block-input-${prevBlock.id}`) as HTMLInputElement | HTMLTextAreaElement | null;
            if (el) {
              el.focus();
              el.focus({ preventScroll: true });
              const len = el.value.length;
              if ("setSelectionRange" in el) {
                el.setSelectionRange(len, len);
              }
              ensureBlockVisible(el);
            }
          }, 20);
        }
      }
      return;
    }

    if (e.key === "ArrowUp" && idx > 0) {
      const target = e.currentTarget;
      if ("selectionStart" in target && target.selectionStart === 0) {
        e.preventDefault();
        const prevBlock = blocks[idx - 1];
        const el = document.getElementById(`block-input-${prevBlock.id}`) as HTMLInputElement | HTMLTextAreaElement | null;
        if (el) {
          el.focus({ preventScroll: true });
          ensureBlockVisible(el);
        }
      }
    }

    if (e.key === "ArrowDown" && idx < blocks.length - 1) {
      const target = e.currentTarget;
      if ("selectionEnd" in target && target.selectionEnd === target.value.length) {
        e.preventDefault();
        const nextBlock = blocks[idx + 1];
        const el = document.getElementById(`block-input-${nextBlock.id}`) as HTMLInputElement | HTMLTextAreaElement | null;
        if (el) {
          el.focus({ preventScroll: true });
          ensureBlockVisible(el);
        }
      }
    }
  };

  const addBlock = (type: BlockItem["type"], level = 1, afterIndex?: number) => {
    // If triggered via typing "/" inside an existing block, convert that block instead of inserting below
    if (afterIndex !== undefined && blocks[afterIndex]?.text?.startsWith("/")) {
      const targetBlock = blocks[afterIndex];
      const updated = blocks.map((b, i) =>
        i === afterIndex
          ? { ...b, type, level, text: "", checked: false }
          : b
      );
      setBlocks(updated);
      setSlashMenuIndex(null);
      setSlashQuery("");
      if (type === "task") {
        setActiveTaskPickerBlockId(targetBlock.id);
      }
      saveContent(title, updated, secretToken);
      if (type !== "task" && type !== "image" && type !== "divider") {
        setTimeout(() => {
          const el = document.getElementById(`block-input-${targetBlock.id}`);
          if (el) {
            el.focus({ preventScroll: true });
            ensureBlockVisible(el);
          }
        }, 20);
      }
      return;
    }

    const newId = `b_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const newBlock: BlockItem = {
      id: newId,
      type,
      level,
      text: "",
      checked: false,
    };

    let updated: BlockItem[];
    if (afterIndex !== undefined) {
      updated = [...blocks.slice(0, afterIndex + 1), newBlock, ...blocks.slice(afterIndex + 1)];
    } else {
      updated = [...blocks, newBlock];
    }

    setBlocks(updated);
    setSlashMenuIndex(null);
    setSlashQuery("");
    if (type === "task") {
      setActiveTaskPickerBlockId(newId);
    }
    saveContent(title, updated, secretToken);

    if (type !== "task" && type !== "image" && type !== "divider") {
      setTimeout(() => {
        const el = document.getElementById(`block-input-${newBlock.id}`);
        if (el) {
          el.focus({ preventScroll: true });
          ensureBlockVisible(el);
        }
      }, 20);
    }
  };

  const removeBlock = (id: string) => {
    if (blocks.length <= 1) return;
    const updated = blocks.filter((b) => b.id !== id);
    setBlocks(updated);
    saveContent(title, updated, secretToken);
  };

  // Direct status cycling from inside note
  const cycleTaskStage = async (taskId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const t = availableTasks.find((x) => x.id === taskId);
    if (!t) return;

    const projectStages = availableStages
      .filter((s) => s.projectId === t.projectId)
      .sort((a, b) => a.order - b.order);

    const stagesToCycle =
      projectStages.length > 0
        ? projectStages
        : [
            { id: "stage_def_1", name: "Backlog", color: "#94a3b8", order: 1, isCompleted: false, projectId: t.projectId },
            { id: "stage_def_2", name: "In Review", color: "#a855f7", order: 2, isCompleted: false, projectId: t.projectId },
            { id: "stage_def_3", name: "In Progress", color: "#3b82f6", order: 3, isCompleted: false, projectId: t.projectId },
            { id: "stage_def_4", name: "Done", color: "#10b981", order: 4, isCompleted: true, projectId: t.projectId },
          ];

    const currentIndex = stagesToCycle.findIndex((s) => s.id === t.stageId);
    const nextStage = stagesToCycle[(currentIndex + 1) % stagesToCycle.length];

    let legacyStage: TaskStage = "PROPOSED";
    if (nextStage.isCompleted) legacyStage = "APPROVED_CLEARED";
    else if (nextStage.order === 2) legacyStage = "DEV_ASSESSMENT";
    else if (nextStage.order === 3) legacyStage = "IN_PROGRESS";
    else if (nextStage.order >= 4) legacyStage = "READY_FOR_TESTING";

    const updatedTask: LocalTask = {
      ...t,
      stageId: nextStage.id,
      stage: legacyStage,
      updatedAt: new Date(),
      version: (t.version || 1) + 1,
    };

    await localDb.tasks.put(updatedTask);
    setAvailableTasks((prev) => prev.map((item) => (item.id === taskId ? updatedTask : item)));

    await syncManager.queueMutation("task", taskId, "STAGE_CHANGE", {
      stageId: nextStage.id,
      stage: legacyStage,
      order: t.order,
    });
  };

  if (!page) {
    return <div className="p-8 text-xs text-zinc-400">Loading document...</div>;
  }

  if (page.isLocked && !unlockedPageIds.has(page.id)) {
    return (
      <div className="flex-1 flex flex-col h-full bg-white dark:bg-zinc-950 overflow-y-auto">
        <NotePinChallenge
          pageId={page.id}
          pageTitle={title || page.title || "Untitled Document"}
          onUnlock={() => {
            sessionUnlockedPageIds.add(page.id);
            setUnlockedPageIds(new Set(sessionUnlockedPageIds));
          }}
        />
      </div>
    );
  }

  const fontClass = fontFamily === "serif" ? "font-serif" : fontFamily === "mono" ? "font-mono" : "font-sans";
  const sizeClass = fontSize === "small" ? "text-xs" : "text-sm";
  const containerWidth = layout === "full" ? "max-w-6xl w-full px-6 sm:px-12 md:px-16" : "max-w-3xl w-full px-6 sm:px-12 md:px-16";

  return (
    <div
      ref={canvasScrollRef}
      onPaste={handleCanvasPaste}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
          setIsCanvasDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsCanvasDragOver(false);
        }
      }}
      onDrop={(e) => {
        setIsCanvasDragOver(false);
        const files = e.dataTransfer?.files;
        if (files && files.length > 0 && files[0].type.startsWith("image/")) {
          e.preventDefault();
          handleImageUpload(files[0]);
          showToast("Added image to note");
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && blocks.length > 0) {
          const lastBlock = blocks[blocks.length - 1];
          const lastEl = document.getElementById(`block-input-${lastBlock.id}`) as HTMLTextAreaElement | HTMLInputElement | null;
          if (lastEl) {
            lastEl.focus({ preventScroll: true });
            const len = lastEl.value.length;
            if ("setSelectionRange" in lastEl) {
              lastEl.setSelectionRange(len, len);
            }
            ensureBlockVisible(lastEl);
          }
        }
      }}
      className={`relative flex-1 flex flex-col h-full bg-white dark:bg-zinc-950 overflow-y-auto ${fontClass}`}
    >
      {/* Canvas-wide Image Drag & Drop Overlay */}
      {isCanvasDragOver && (
        <div className="fixed inset-0 z-50 pointer-events-none bg-blue-500/10 backdrop-blur-[1px] border-2 border-dashed border-blue-500 flex items-center justify-center">
          <div className="bg-white dark:bg-zinc-900 px-5 py-3 rounded-xl shadow-xl border border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5 text-sm font-semibold text-blue-600 dark:text-blue-400">
            <ImagePlus className="w-5 h-5" />
            <span>Drop image anywhere to add to note</span>
          </div>
        </div>
      )}
      {/* Editor Top Bar: Responsive Single Bar on Mobile, Full Canvas Bar on Desktop */}
      <div className="sticky top-0 z-20 px-3 sm:px-8 py-2 sm:py-2.5 border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-sm flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-zinc-400 min-w-0 flex-1">
          {/* Mobile Sidebar Toggle Button */}
          {onToggleSidebar && (
            <button
              onClick={onToggleSidebar}
              className="sm:hidden p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 shrink-0 cursor-pointer"
              title="Toggle Sidebar"
              aria-label="Toggle Sidebar"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          )}

          {/* Desktop Document Canvas Title & Block Count */}
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">ShNotes Document Canvas</span>
            <span>•</span>
            <span className="text-zinc-500 shrink-0">{blocks.length} blocks</span>
          </div>

          {/* Mobile Document Title */}
          <div className="sm:hidden flex items-center gap-1.5 min-w-0 flex-1">
            <FileText className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
              {title || page.title || "Untitled Document"}
            </span>
          </div>

          {/* Locked Note Indicator: Compact icon on mobile, badge on desktop */}
          {page.isLocked && (
            <>
              {/* Desktop Badge */}
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded-full shrink-0">
                <Lock className="w-3 h-3 text-rose-500" />
                <span>PIN Locked</span>
              </span>
              {/* Mobile Compact Icon */}
              <span
                title="PIN Locked Note"
                aria-label="PIN Locked Note"
                className="inline-flex sm:hidden p-1.5 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400 shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
              </span>
            </>
          )}

          {/* Private Note Indicator: Compact icon on mobile, badge on desktop */}
          {page.isPrivate && (
            <>
              {/* Desktop Badge */}
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full shrink-0">
                <Lock className="w-3 h-3" />
                <span>Private Note</span>
              </span>
              {/* Mobile Compact Icon */}
              <span
                title="Private Note"
                aria-label="Private Note"
                className="inline-flex sm:hidden p-1.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
              </span>
            </>
          )}

          {/* Grammar Status: Compact icon on mobile, full text on desktop */}
          {grammarStatus && (
            <>
              <span className="hidden sm:inline text-zinc-500">•</span>
              {/* Desktop Grammar Status */}
              <span className="hidden sm:inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium animate-in fade-in">
                <CheckCheck className="w-3.5 h-3.5" />
                <span>{grammarStatus}</span>
              </span>
              {/* Mobile Grammar Status */}
              <span
                title={grammarStatus}
                aria-label={grammarStatus}
                className="inline-flex sm:hidden p-1.5 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0 animate-in fade-in"
              >
                <CheckCheck className="w-3.5 h-3.5" />
              </span>
            </>
          )}
        </div>

        {/* Book Note Pages Navigation (Flip through pages like images in a book) */}
        <div className="flex items-center gap-1 bg-zinc-100 dark:bg-zinc-900 px-1 py-0.5 rounded-lg border border-zinc-200/80 dark:border-zinc-800/80 text-xs shadow-2xs shrink-0">
          <button
            type="button"
            onClick={handlePrevSheet}
            disabled={currentSheetIndex === 0}
            title={currentSheetIndex === 0 ? "First page" : `Flip to Page ${currentSheetIndex}`}
            aria-label="Previous Page"
            className="p-1 rounded text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center gap-1 px-1 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 select-none whitespace-nowrap">
            <BookOpen className="w-3 h-3 text-zinc-400 hidden sm:inline" />
            <span>Page {currentSheetIndex + 1} of {sheets.length}</span>
          </div>

          <button
            type="button"
            onClick={handleNextSheet}
            disabled={currentSheetIndex >= sheets.length - 1}
            title={currentSheetIndex >= sheets.length - 1 ? "Last page" : `Flip to Page ${currentSheetIndex + 2}`}
            aria-label="Next Page"
            className="p-1 rounded text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <div className="h-3.5 w-px bg-zinc-200 dark:bg-zinc-800 mx-0.5" />

          <button
            type="button"
            onClick={handleAddSheet}
            title="Add new page to this note"
            aria-label="Add Page"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-white dark:hover:bg-zinc-800 transition-colors cursor-pointer text-[11px] font-medium"
          >
            <Plus className="w-3 h-3 text-zinc-500" />
            <span className="hidden sm:inline">Page</span>
          </button>

          {sheets.length > 1 && (
            <button
              type="button"
              onClick={handleDeleteSheet}
              title={`Delete Page ${currentSheetIndex + 1}`}
              aria-label="Delete Page"
              className="p-1 rounded text-zinc-400 hover:text-rose-500 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Action Controls: Mobile Sync, Fix Grammar (Wand2), Share & Preferences Menu (•••) */}
        <div className="flex items-center gap-1.5 sm:gap-2 relative shrink-0">
          {/* Sync indicator on mobile */}
          <div className="sm:hidden">
            <SyncIndicator />
          </div>

          {/* Copy Entire Note Button */}
          <button
            type="button"
            onClick={handleCopyEntireNote}
            title="Copy entire note canvas to clipboard (Ctrl+A then Ctrl+C)"
            aria-label="Copy Note"
            className="h-7 px-2 sm:px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 text-xs font-medium flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
          >
            {copiedToast ? (
              <Check className="w-3 h-3 text-emerald-500" />
            ) : (
              <Copy className="w-3 h-3 text-zinc-500" />
            )}
            <span className="hidden sm:inline">
              {copiedToast ? "Copied Note!" : "Copy Note"}
            </span>
          </button>

          {/* Word-style Proofread / Spelling & Grammar Review Button */}
          <button
            type="button"
            onClick={() => {
              if (grammarDrawerOpen) {
                setGrammarDrawerOpen(false);
              } else {
                handleInspectGrammar();
              }
            }}
            disabled={isFixingGrammar}
            title="Review spelling & grammar suggestions (never auto-rewrites without your approval)"
            aria-label="Proofread"
            className={`h-7 px-2 sm:px-2.5 rounded-md border text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-50 shadow-2xs cursor-pointer ${
              grammarDrawerOpen
                ? "border-amber-400 dark:border-amber-600 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300"
                : "border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200"
            }`}
          >
            <CheckCheck className={`w-3 h-3 text-amber-500 ${isFixingGrammar ? "animate-pulse" : ""}`} />
            <span className="hidden sm:inline">
              {isFixingGrammar ? "Checking..." : "Proofread"}
            </span>
            {grammarDrawerOpen && grammarIssues.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                {grammarIssues.length}
              </span>
            )}
          </button>

          {/* Consolidated Share Button */}
          <button
            onClick={() => setSharePopoverOpen(true)}
            title="Share Document"
            aria-label="Share Document"
            className="h-7 px-2 sm:px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 text-xs font-medium flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer relative"
          >
            <Share2 className="w-3 h-3 text-zinc-500" />
            <span className="hidden sm:inline">Share</span>
            {page?.secretToken && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" title="Published to web" />
            )}
          </button>

          {/* Document Preferences Menu (••• Top-Right) */}
          <div className="relative">
            <button
              onClick={() => setPreferencesOpen(!preferencesOpen)}
              title="Document Preferences"
              aria-label="Document Preferences"
              className="h-7 w-7 flex items-center justify-center rounded-md border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors cursor-pointer shadow-2xs"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>

            {/* Click-outside backdrop to dismiss menu on tap anywhere */}
            {preferencesOpen && (
              <div
                className="fixed inset-0 z-20 cursor-default"
                onClick={() => setPreferencesOpen(false)}
              />
            )}

            {preferencesOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-64 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xl p-2.5 z-30 space-y-2.5 animate-in fade-in zoom-in-95 text-xs">
                {/* Private Note Toggle */}
                <div>
                  <div className="flex items-center justify-between px-2 py-1">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">Private Note</span>
                      <span className="text-[11px] text-zinc-500">Only visible to you in Personal Space</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleTogglePrivate}
                      className={`relative inline-flex h-4.5 w-8 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        page.isPrivate ? "bg-amber-500" : "bg-zinc-200 dark:bg-zinc-700"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                          page.isPrivate ? "translate-x-3.5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Lock Note Toggle */}
                <div className="pt-1.5 border-t border-zinc-100 dark:border-zinc-800">
                  <div className="flex items-center justify-between px-2 py-1">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <Lock className="w-3 h-3 text-rose-500" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">Lock Note</span>
                      </div>
                      <span className="text-[11px] text-zinc-500">Requires 4-digit PIN to open</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleLock}
                      className={`relative inline-flex h-4.5 w-8 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        page.isLocked ? "bg-rose-500" : "bg-zinc-200 dark:bg-zinc-700"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                          page.isLocked ? "translate-x-3.5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  {page.isLocked && (
                    <button
                      type="button"
                      onClick={() => {
                        sessionUnlockedPageIds.delete(page.id);
                        setUnlockedPageIds(new Set(sessionUnlockedPageIds));
                        setPreferencesOpen(false);
                      }}
                      className="w-full mt-1.5 px-2 py-1.5 rounded-lg text-left text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Lock Note Now</span>
                    </button>
                  )}
                </div>

                {/* Mobile Quick Actions: AI Copilot & Create Note */}
                {onOpenAiCopilot && (
                  <div className="sm:hidden pt-1.5 border-t border-zinc-100 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => {
                        setPreferencesOpen(false);
                        onOpenAiCopilot();
                      }}
                      className="w-full px-2 py-1.5 rounded-lg text-left font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Indunix AI Copilot</span>
                    </button>
                  </div>
                )}

                {onCreateNewPage && (
                  <div className="sm:hidden pt-1 border-t border-zinc-100 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => {
                        setPreferencesOpen(false);
                        onCreateNewPage();
                      }}
                      className="w-full px-2 py-1.5 rounded-lg text-left font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Create New Note</span>
                    </button>
                  </div>
                )}

                {/* Page Layout */}
                <div className="pt-1.5 border-t border-zinc-100 dark:border-zinc-800">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 px-2">Page Layout</span>
                  <div className="grid grid-cols-2 gap-1 mt-1">
                    <button
                      onClick={() => handleUpdatePreferences("centered")}
                      className={`px-2 py-1.5 rounded-lg text-left font-medium transition-colors cursor-pointer ${
                        layout === "centered"
                          ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-bold"
                          : "hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
                      }`}
                    >
                      Centered
                    </button>
                    <button
                      onClick={() => handleUpdatePreferences("full")}
                      className={`px-2 py-1.5 rounded-lg text-left font-medium transition-colors cursor-pointer ${
                        layout === "full"
                          ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-bold"
                          : "hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
                      }`}
                    >
                      Full Width
                    </button>
                  </div>
                </div>

                {/* Font Family */}
                <div className="pt-1.5 border-t border-zinc-100 dark:border-zinc-800">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 px-2">Font Family</span>
                  <div className="space-y-0.5 mt-1">
                    <button
                      onClick={() => handleUpdatePreferences(undefined, "sans")}
                      className={`w-full px-2 py-1 rounded-lg text-left font-sans flex items-center justify-between cursor-pointer ${
                        fontFamily === "sans"
                          ? "bg-zinc-100 dark:bg-zinc-800 font-bold text-zinc-900 dark:text-zinc-100"
                          : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                      }`}
                    >
                      <span>Sans (Inter)</span>
                      {fontFamily === "sans" && <Check className="w-3.5 h-3.5 text-zinc-500" />}
                    </button>
                    <button
                      onClick={() => handleUpdatePreferences(undefined, "serif")}
                      className={`w-full px-2 py-1 rounded-lg text-left font-serif flex items-center justify-between cursor-pointer ${
                        fontFamily === "serif"
                          ? "bg-zinc-100 dark:bg-zinc-800 font-bold text-zinc-900 dark:text-zinc-100"
                          : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                      }`}
                    >
                      <span>Serif</span>
                      {fontFamily === "serif" && <Check className="w-3.5 h-3.5 text-zinc-500" />}
                    </button>
                    <button
                      onClick={() => handleUpdatePreferences(undefined, "mono")}
                      className={`w-full px-2 py-1 rounded-lg text-left font-mono flex items-center justify-between cursor-pointer ${
                        fontFamily === "mono"
                          ? "bg-zinc-100 dark:bg-zinc-800 font-bold text-zinc-900 dark:text-zinc-100"
                          : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                      }`}
                    >
                      <span>Monospace</span>
                      {fontFamily === "mono" && <Check className="w-3.5 h-3.5 text-zinc-500" />}
                    </button>
                  </div>
                </div>

                {/* Font Size */}
                <div className="pt-1.5 border-t border-zinc-100 dark:border-zinc-800">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 px-2">Font Size</span>
                  <div className="grid grid-cols-2 gap-1 mt-1">
                    <button
                      onClick={() => handleUpdatePreferences(undefined, undefined, "small")}
                      className={`px-2 py-1 rounded-lg text-left font-medium transition-colors cursor-pointer ${
                        fontSize === "small"
                          ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-bold"
                          : "hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
                      }`}
                    >
                      Small
                    </button>
                    <button
                      onClick={() => handleUpdatePreferences(undefined, undefined, "normal")}
                      className={`px-2 py-1 rounded-lg text-left font-medium transition-colors cursor-pointer ${
                        fontSize === "normal"
                          ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-bold"
                          : "hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
                      }`}
                    >
                      Normal
                    </button>
                  </div>
                </div>

                {/* Auto-Correct */}
                <div className="pt-1.5 border-t border-zinc-100 dark:border-zinc-800">
                  <div className="flex items-center justify-between px-2 py-1">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">Auto-Correct</span>
                      <span className="text-[11px] text-zinc-500">Fix typos while typing</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAutoCorrectEnabled(!autoCorrectEnabled)}
                      className={`relative inline-flex h-4.5 w-8 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        autoCorrectEnabled ? "bg-zinc-900 dark:bg-zinc-100" : "bg-zinc-200 dark:bg-zinc-700"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white dark:bg-zinc-900 shadow-sm ring-0 transition duration-200 ease-in-out ${
                          autoCorrectEnabled ? "translate-x-3.5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Canvas Clipboard Options */}
                <div className="pt-1.5 border-t border-zinc-100 dark:border-zinc-800">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 px-2 block mb-1">
                    Canvas Clipboard
                  </span>
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        handleCopyEntireNote();
                        setPreferencesOpen(false);
                      }}
                      className="w-full px-2 py-1.5 rounded-lg text-left text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center justify-between cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <Copy className="w-3.5 h-3.5 text-zinc-400" />
                        <span>Copy Entire Note</span>
                      </div>
                      <span className="text-[10px] font-mono text-zinc-400">Ctrl+A C</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        selectAllCanvas();
                        setPreferencesOpen(false);
                      }}
                      className="w-full px-2 py-1.5 rounded-lg text-left text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center justify-between cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <CheckSquare className="w-3.5 h-3.5 text-zinc-400" />
                        <span>Select All Blocks</span>
                      </div>
                      <span className="text-[10px] font-mono text-zinc-400">Ctrl+A</span>
                    </button>
                  </div>
                </div>

                {/* Mobile Quick Actions: Copilot & New Page */}
                {(onOpenAiCopilot || onCreateNewPage) && (
                  <div className="pt-1.5 border-t border-zinc-100 dark:border-zinc-800 space-y-1 sm:hidden">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 px-2 block">Quick Actions</span>
                    {onOpenAiCopilot && (
                      <button
                        type="button"
                        onClick={() => {
                          setPreferencesOpen(false);
                          onOpenAiCopilot();
                        }}
                        className="w-full px-2 py-1.5 rounded-lg text-left text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors flex items-center gap-2 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Indunix AI Copilot</span>
                      </button>
                    )}
                    {onCreateNewPage && (
                      <button
                        type="button"
                        onClick={() => {
                          setPreferencesOpen(false);
                          onCreateNewPage();
                        }}
                        className="w-full px-2 py-1.5 rounded-lg text-left text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-2 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>New Document</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Notion-Style Full-Bleed Page Cover / Banner */}
      {coverUrl && (
        <div className="relative w-full h-40 sm:h-52 shrink-0 group/cover bg-zinc-100 dark:bg-zinc-900 border-b border-zinc-200/60 dark:border-zinc-800/60 select-none">
          {coverUrl.startsWith("gradient:") ? (
            <div
              className="w-full h-full"
              style={{ background: coverUrl.replace("gradient:", "") }}
            />
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={coverUrl}
              alt="Page cover"
              className="w-full h-full object-cover transition-all duration-150"
              style={{ objectPosition: `center ${coverPosition}%` }}
            />
          )}

          {/* Reposition Bar */}
          {isRepositioningCover && !coverUrl.startsWith("gradient:") && (
            <div className="absolute inset-x-0 bottom-3 flex items-center justify-center z-20 px-4">
              <div className="bg-zinc-900/90 text-white px-3 py-1.5 rounded-lg shadow-xl backdrop-blur-md flex items-center gap-3 text-xs">
                <span className="text-zinc-300 font-medium">Position</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={coverPosition}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setCoverPosition(val);
                    coverPositionRef.current = val;
                  }}
                  className="w-28 accent-white cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => {
                    setIsRepositioningCover(false);
                    handleUpdateCover(coverUrl, coverPosition);
                  }}
                  className="px-2 py-0.5 rounded bg-white text-zinc-900 font-semibold hover:bg-zinc-100 cursor-pointer"
                >
                  Save
                </button>
              </div>
            </div>
          )}

          {/* Cover Controls (Bottom-Right) */}
          {!isRepositioningCover && (
            <div className="absolute bottom-2.5 right-3 sm:right-6 flex items-center gap-1.5 opacity-90 sm:opacity-0 sm:group-hover/cover:opacity-100 transition-opacity z-10">
              <button
                type="button"
                onClick={() => setCoverPickerOpen(!coverPickerOpen)}
                className="px-2.5 py-1 rounded-md bg-white/90 dark:bg-zinc-900/90 hover:bg-white dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 text-[11px] font-medium shadow-sm border border-zinc-200/80 dark:border-zinc-700/80 backdrop-blur-xs cursor-pointer"
              >
                Change cover
              </button>
              {!coverUrl.startsWith("gradient:") && (
                <button
                  type="button"
                  onClick={() => setIsRepositioningCover(true)}
                  className="px-2.5 py-1 rounded-md bg-white/90 dark:bg-zinc-900/90 hover:bg-white dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 text-[11px] font-medium shadow-sm border border-zinc-200/80 dark:border-zinc-700/80 backdrop-blur-xs cursor-pointer"
                >
                  Reposition
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setCoverPickerOpen(false);
                  setIsRepositioningCover(false);
                  handleUpdateCover(null);
                }}
                className="px-2 py-1 rounded-md bg-white/90 dark:bg-zinc-900/90 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-zinc-600 dark:text-zinc-300 hover:text-rose-600 text-[11px] font-medium shadow-sm border border-zinc-200/80 dark:border-zinc-700/80 backdrop-blur-xs cursor-pointer"
                title="Remove cover"
              >
                Remove
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Canvas Document Area */}
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget && blocks.length > 0) {
            const lastBlock = blocks[blocks.length - 1];
            const lastEl = document.getElementById(`block-input-${lastBlock.id}`) as HTMLTextAreaElement | HTMLInputElement | null;
            if (lastEl) {
              lastEl.focus({ preventScroll: true });
              const len = lastEl.value.length;
              if ("setSelectionRange" in lastEl) {
                lastEl.setSelectionRange(len, len);
              }
              ensureBlockVisible(lastEl);
            }
          }
        }}
        className={`${containerWidth} ${sizeClass} mx-auto ${coverUrl ? "pt-5 sm:pt-6" : "pt-8 sm:pt-10"} space-y-4 transition-all duration-200 min-h-screen cursor-text`}
      >
        {/* Notion-Style Page Icon & Header Controls (Add icon / Add cover) */}
        <div className="group/header relative">
          {/* Page Emoji Icon */}
          {pageIcon && (
            <div className={`relative inline-block ${coverUrl ? "-mt-14 sm:-mt-16 mb-2" : "mb-2"}`}>
              <button
                type="button"
                onClick={() => setIconPickerOpen(!iconPickerOpen)}
                title="Change page icon"
                className="text-5xl sm:text-6xl leading-none p-1.5 rounded-xl hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer select-none drop-shadow-xs"
              >
                {pageIcon}
              </button>
            </div>
          )}

          {/* Subtle Notion Controls: Add icon / Add cover */}
          <div
            className={`flex items-center gap-1.5 mb-2 transition-opacity ${
              !coverUrl || !pageIcon
                ? "opacity-75 hover:opacity-100 focus-within:opacity-100"
                : "hidden"
            }`}
          >
            {!pageIcon && (
              <button
                type="button"
                onClick={() => setIconPickerOpen(!iconPickerOpen)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
              >
                <Smile className="w-3.5 h-3.5" />
                <span>Add icon</span>
              </button>
            )}
            {!coverUrl && (
              <button
                type="button"
                onClick={() => {
                  const randomPreset = COVER_PRESETS[Math.floor(Math.random() * COVER_PRESETS.length)];
                  handleUpdateCover(randomPreset.value, 50);
                  setCoverPickerOpen(true);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Add cover</span>
              </button>
            )}
          </div>

          {/* Icon Picker Popover */}
          {iconPickerOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setIconPickerOpen(false)} />
              <div className="absolute left-0 top-full mt-1 z-40 w-64 p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xl space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Choose Icon</span>
                  {pageIcon && (
                    <button
                      type="button"
                      onClick={() => handleUpdateIcon(null)}
                      className="text-[11px] text-rose-500 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {ICON_PRESETS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => handleUpdateIcon(emoji)}
                      className="h-9 w-9 flex items-center justify-center text-xl rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Cover / Banner Picker Popover */}
          {coverPickerOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setCoverPickerOpen(false)} />
              <div className="absolute left-0 top-0 mt-1 z-40 w-80 sm:w-96 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden text-xs">
                <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-100 dark:border-zinc-800">
                  <div className="flex items-center gap-1">
                    {(["gallery", "upload", "link"] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setCoverPickerTab(tab)}
                        className={`px-2.5 py-1 rounded-md font-medium capitalize transition-colors cursor-pointer ${
                          coverPickerTab === tab
                            ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                            : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        }`}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>
                  {coverUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        handleUpdateCover(null);
                        setCoverPickerOpen(false);
                      }}
                      className="text-[11px] text-rose-500 hover:underline cursor-pointer font-medium"
                    >
                      Remove
                    </button>
                  )}
                </div>

                <div className="p-3">
                  {coverPickerTab === "gallery" && (
                    <div className="grid grid-cols-3 gap-2">
                      {COVER_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            handleUpdateCover(preset.value, 50);
                            setCoverPickerOpen(false);
                          }}
                          title={preset.label}
                          className={`group relative h-12 rounded-lg overflow-hidden border transition-all cursor-pointer ${
                            coverUrl === preset.value
                              ? "border-blue-500 ring-2 ring-blue-500/30"
                              : "border-zinc-200 dark:border-zinc-800 hover:scale-[1.03]"
                          }`}
                        >
                          <div className="w-full h-full" style={{ background: preset.value.replace("gradient:", "") }} />
                          <span className="absolute inset-x-0 bottom-0 bg-black/45 text-white text-[10px] py-0.5 text-center opacity-0 group-hover:opacity-100 transition-opacity">
                            {preset.label}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {coverPickerTab === "upload" && (
                    <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600 rounded-xl p-6 cursor-pointer transition-colors bg-zinc-50/50 dark:bg-zinc-950/40">
                      <Upload className="w-5 h-5 text-zinc-400" />
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">Choose an image from your device</span>
                      <span className="text-[11px] text-zinc-400">PNG, JPG, WebP (auto-optimized)</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.[0]) {
                            handleCoverFileUpload(e.target.files[0]);
                          }
                        }}
                      />
                    </label>
                  )}

                  {coverPickerTab === "link" && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          value={coverLinkInput}
                          onChange={(e) => setCoverLinkInput(e.target.value)}
                          placeholder="Paste an image URL (https://...)..."
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                        <button
                          type="button"
                          disabled={!coverLinkInput.trim()}
                          onClick={() => {
                            if (coverLinkInput.trim()) {
                              handleUpdateCover(coverLinkInput.trim(), 50);
                              setCoverLinkInput("");
                              setCoverPickerOpen(false);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          Submit
                        </button>
                      </div>
                      <p className="text-[11px] text-zinc-400">Works with any direct image URL from the web.</p>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Document Title Input */}
        <textarea
          id="doc-title-input"
          value={title}
          rows={1}
          spellCheck={true}
          autoCorrect={autoCorrectEnabled ? "on" : "off"}
          autoCapitalize="sentences"
          lang="en-US"
          ref={(el) => registerTextarea("doc-title-input", el)}
          onInput={(e) => autoResizeTextarea(e.currentTarget)}
          onFocus={() => {
            if (isAllSelected || selectedBlockIds.size > 0) {
              clearSelection();
            }
            setFocusedBlockId(null);
          }}
          onChange={(e) => {
            handleTitleChange(e.target.value);
            autoResizeTextarea(e.currentTarget);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (blocks.length > 0) {
                const firstBlockEl = document.getElementById(`block-input-${blocks[0].id}`);
                if (firstBlockEl) firstBlockEl.focus();
                if (firstBlockEl) {
                  firstBlockEl.focus({ preventScroll: true });
                  ensureBlockVisible(firstBlockEl);
                }
              }
              return;
            }
            if (e.key === "ArrowDown" && blocks.length > 0) {
              const target = e.currentTarget;
              if (target.selectionEnd === target.value.length) {
                e.preventDefault();
                const firstBlockEl = document.getElementById(`block-input-${blocks[0].id}`);
                if (firstBlockEl) firstBlockEl.focus();
                if (firstBlockEl) {
                  firstBlockEl.focus({ preventScroll: true });
                  ensureBlockVisible(firstBlockEl);
                }
              }
            }
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
              const target = e.currentTarget;
              const isEntireTitleSelected =
                target.selectionStart === 0 && target.selectionEnd === target.value.length;
              const now = Date.now();
              const isQuickDoubleTap =
                lastCtrlARef.current &&
                lastCtrlARef.current.blockId === "doc-title" &&
                now - lastCtrlARef.current.time < 800;

              lastCtrlARef.current = { blockId: "doc-title", time: now };

              if (isEntireTitleSelected || isQuickDoubleTap || !title) {
                e.preventDefault();
                target.blur();
                selectAllCanvas();
                return;
              }
            }
          }}
          className={`w-full text-3xl sm:text-4xl font-bold tracking-tight bg-transparent text-zinc-900 dark:text-zinc-50 border-none outline-none resize-none overflow-hidden break-words whitespace-pre-wrap mb-6 leading-tight transition-all rounded-lg ${
            isAllSelected
              ? "bg-blue-500/10 dark:bg-blue-500/15 ring-2 ring-blue-500/30 px-2 py-1"
              : ""
          }`}
        />

        {/* Blocks Rendering */}
        <div className="space-y-2">
          {blocks.map((block, idx) => {
            const isSelected = isAllSelected || selectedBlockIds.has(block.id);
            return (
              <div
                key={block.id}
                onClick={(e) => handleBlockRowClick(block.id, idx, e)}
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  isDraggingMouseRef.current = true;
                  dragStartIndexRef.current = idx;
                  selectionAnchorIdxRef.current = idx;
                }}
                onMouseEnter={(e) => {
                  if (
                    isDraggingMouseRef.current &&
                    dragStartIndexRef.current !== null &&
                    (e.buttons & 1) === 1 &&
                    (idx !== dragStartIndexRef.current || selectedBlockIds.size > 0)
                  ) {
                    const activeEl = document.activeElement;
                    if (activeEl instanceof HTMLTextAreaElement || activeEl instanceof HTMLInputElement) {
                      activeEl.blur();
                    }
                    window.getSelection()?.removeAllRanges();
                    const start = Math.min(dragStartIndexRef.current, idx);
                    const end = Math.max(dragStartIndexRef.current, idx);
                    const rangeIds = new Set(blocks.slice(start, end + 1).map((b) => b.id));
                    setSelectedBlockIds(rangeIds);
                    setIsAllSelected(rangeIds.size === blocks.length);
                  }
                }}
                className={`group relative flex items-start rounded-xl p-1 -mx-1 transition-all ${
                  isSelected
                    ? "bg-blue-500/10 dark:bg-blue-500/15 ring-1 ring-blue-500/40 dark:ring-blue-500/50 shadow-2xs"
                    : ""
                }`}
              >
                {/* Block Action Handles */}
                <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute right-full top-1 pr-2 flex items-center z-10 select-none pointer-events-none group-hover:pointer-events-auto">
                  <div className="flex items-center gap-0.5 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xs p-0.5 rounded-md border border-zinc-200/80 dark:border-zinc-800/80 shadow-2xs">
                    <button
                      type="button"
                      onClick={() => setSlashMenuIndex(slashMenuIndex === idx ? null : idx)}
                      title="Add block below"
                      className="p-1 rounded text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopySingleBlock(block)}
                      title="Copy this block"
                      className="p-1 rounded text-zinc-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeBlock(block.id)}
                      title="Delete block"
                      className="p-1 rounded text-zinc-400 hover:text-rose-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

              {/* Block Content by Type */}
              <div className="flex-1 min-w-0">
                {block.type === "heading" && block.level === 1 && (
                  <textarea
                    id={`block-input-${block.id}`}
                    value={block.text || ""}
                    rows={1}
                    spellCheck={true}
                    autoCorrect={autoCorrectEnabled ? "on" : "off"}
                    autoCapitalize="sentences"
                    lang="en-US"
                    ref={(el) => registerTextarea(`block-input-${block.id}`, el)}
                    onInput={(e) => autoResizeTextarea(e.currentTarget)}
                    onFocus={() => handleFocusBlock(block.id)}
                    onBlur={() => setFocusedBlockId(null)}
                    onChange={(e) => {
                      handleBlockTextChange(block.id, e.target.value);
                      autoResizeTextarea(e.currentTarget);
                    }}
                    onKeyDown={(e) => handleKeyDown(e, block, idx)}
                    className="w-full text-2xl font-bold bg-transparent text-zinc-900 dark:text-zinc-50 outline-none resize-none overflow-hidden break-words whitespace-pre-wrap pt-4 pb-1 leading-snug"
                  />
                )}

                {block.type === "heading" && block.level === 2 && (
                  <textarea
                    id={`block-input-${block.id}`}
                    value={block.text || ""}
                    rows={1}
                    spellCheck={true}
                    autoCorrect={autoCorrectEnabled ? "on" : "off"}
                    autoCapitalize="sentences"
                    lang="en-US"
                    ref={(el) => registerTextarea(`block-input-${block.id}`, el)}
                    onInput={(e) => autoResizeTextarea(e.currentTarget)}
                    onFocus={() => handleFocusBlock(block.id)}
                    onBlur={() => setFocusedBlockId(null)}
                    onChange={(e) => {
                      handleBlockTextChange(block.id, e.target.value);
                      autoResizeTextarea(e.currentTarget);
                    }}
                    onKeyDown={(e) => handleKeyDown(e, block, idx)}
                    className="w-full text-xl font-semibold bg-transparent text-zinc-900 dark:text-zinc-100 outline-none resize-none overflow-hidden break-words whitespace-pre-wrap pt-3 pb-1 leading-snug"
                  />
                )}

                {block.type === "paragraph" && (
                  <textarea
                    id={`block-input-${block.id}`}
                    value={block.text || ""}
                    rows={1}
                    spellCheck={true}
                    autoCorrect={autoCorrectEnabled ? "on" : "off"}
                    autoCapitalize="sentences"
                    lang="en-US"
                    ref={(el) => registerTextarea(`block-input-${block.id}`, el)}
                    onInput={(e) => autoResizeTextarea(e.currentTarget)}
                    onFocus={() => handleFocusBlock(block.id)}
                    onBlur={() => setFocusedBlockId(null)}
                    onChange={(e) => {
                      handleBlockTextChange(block.id, e.target.value);
                      autoResizeTextarea(e.currentTarget);
                    }}
                    onKeyDown={(e) => handleKeyDown(e, block, idx)}
                    className="w-full text-sm bg-transparent text-zinc-800 dark:text-zinc-200 outline-none resize-none overflow-hidden break-words whitespace-pre-wrap leading-relaxed block"
                  />
                )}

                {block.type === "bullet" && (
                  <div className="flex items-start gap-2">
                    <span className="text-zinc-400 select-none mt-0.5">•</span>
                    <textarea
                      id={`block-input-${block.id}`}
                      value={block.text || ""}
                      rows={1}
                      spellCheck={true}
                      autoCorrect={autoCorrectEnabled ? "on" : "off"}
                      autoCapitalize="sentences"
                      lang="en-US"
                      ref={(el) => registerTextarea(`block-input-${block.id}`, el)}
                      onInput={(e) => autoResizeTextarea(e.currentTarget)}
                      onFocus={() => handleFocusBlock(block.id)}
                      onBlur={() => setFocusedBlockId(null)}
                      onChange={(e) => {
                        handleBlockTextChange(block.id, e.target.value);
                        autoResizeTextarea(e.currentTarget);
                      }}
                      onKeyDown={(e) => handleKeyDown(e, block, idx)}
                      className="w-full text-sm bg-transparent text-zinc-800 dark:text-zinc-200 outline-none resize-none overflow-hidden break-words whitespace-pre-wrap leading-relaxed"
                    />
                  </div>
                )}

                {block.type === "check" && (
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={Boolean(block.checked)}
                      onChange={() => handleToggleCheck(block.id)}
                      className="mt-1 rounded border-zinc-300 dark:border-zinc-700 text-zinc-900 focus:ring-0 cursor-pointer"
                    />
                    <textarea
                      id={`block-input-${block.id}`}
                      value={block.text || ""}
                      rows={1}
                      spellCheck={true}
                      autoCorrect={autoCorrectEnabled ? "on" : "off"}
                      autoCapitalize="sentences"
                      lang="en-US"
                      ref={(el) => registerTextarea(`block-input-${block.id}`, el)}
                      onInput={(e) => autoResizeTextarea(e.currentTarget)}
                      onFocus={() => handleFocusBlock(block.id)}
                      onBlur={() => setFocusedBlockId(null)}
                      onChange={(e) => {
                        handleBlockTextChange(block.id, e.target.value);
                        autoResizeTextarea(e.currentTarget);
                      }}
                      onKeyDown={(e) => handleKeyDown(e, block, idx)}
                      className={`w-full text-sm bg-transparent outline-none resize-none overflow-hidden break-words whitespace-pre-wrap leading-relaxed ${
                        block.checked
                          ? "line-through text-zinc-400 dark:text-zinc-500"
                          : "text-zinc-800 dark:text-zinc-200"
                      }`}
                    />
                  </div>
                )}

                {block.type === "callout" && (
                  <div className="p-3.5 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-start gap-2.5">
                    <Info className="w-4 h-4 text-zinc-400 mt-0.5 shrink-0" />
                    <textarea
                      id={`block-input-${block.id}`}
                      value={block.text || ""}
                      rows={1}
                      spellCheck={true}
                      autoCorrect={autoCorrectEnabled ? "on" : "off"}
                      autoCapitalize="sentences"
                      lang="en-US"
                      ref={(el) => registerTextarea(`block-input-${block.id}`, el)}
                      onInput={(e) => autoResizeTextarea(e.currentTarget)}
                      onFocus={() => handleFocusBlock(block.id)}
                      onBlur={() => setFocusedBlockId(null)}
                      onChange={(e) => {
                        handleBlockTextChange(block.id, e.target.value);
                        autoResizeTextarea(e.currentTarget);
                      }}
                      onKeyDown={(e) => handleKeyDown(e, block, idx)}
                      className="w-full text-xs font-medium bg-transparent text-zinc-800 dark:text-zinc-200 outline-none resize-none overflow-hidden break-words whitespace-pre-wrap leading-relaxed"
                    />
                  </div>
                )}

                {block.type === "quote" && (
                  <div className="border-l-4 border-zinc-300 dark:border-zinc-700 pl-4 py-1">
                    <textarea
                      id={`block-input-${block.id}`}
                      value={block.text || ""}
                      rows={1}
                      spellCheck={true}
                      autoCorrect={autoCorrectEnabled ? "on" : "off"}
                      autoCapitalize="sentences"
                      lang="en-US"
                      ref={(el) => registerTextarea(`block-input-${block.id}`, el)}
                      onInput={(e) => autoResizeTextarea(e.currentTarget)}
                      onFocus={() => handleFocusBlock(block.id)}
                      onBlur={() => setFocusedBlockId(null)}
                      onChange={(e) => {
                        handleBlockTextChange(block.id, e.target.value);
                        autoResizeTextarea(e.currentTarget);
                      }}
                      onKeyDown={(e) => handleKeyDown(e, block, idx)}
                      className="w-full text-sm italic bg-transparent text-zinc-600 dark:text-zinc-400 outline-none resize-none overflow-hidden break-words whitespace-pre-wrap leading-relaxed"
                    />
                  </div>
                )}

                {block.type === "code" && (
                  <div className="p-3 rounded-lg bg-zinc-950 border border-zinc-800">
                    <textarea
                      id={`block-input-${block.id}`}
                      value={block.text || ""}
                      rows={2}
                      spellCheck={false}
                      autoCorrect="off"
                      autoCapitalize="none"
                      ref={(el) => registerTextarea(`block-input-${block.id}`, el)}
                      onInput={(e) => autoResizeTextarea(e.currentTarget)}
                      onFocus={() => handleFocusBlock(block.id)}
                      onBlur={() => setFocusedBlockId(null)}
                      onChange={(e) => {
                        handleBlockTextChange(block.id, e.target.value);
                        autoResizeTextarea(e.currentTarget);
                      }}
                      onKeyDown={(e) => handleKeyDown(e, block, idx)}
                      className="w-full font-mono text-xs bg-transparent text-zinc-100 outline-none resize-none overflow-hidden break-words whitespace-pre-wrap leading-relaxed"
                    />
                  </div>
                )}

                {/* Interactive Task Block */}
                {block.type === "task" && (
                  <div className="w-full my-2.5">
                    {!block.taskId || activeTaskPickerBlockId === block.id ? (
                      <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 p-4 bg-zinc-50/70 dark:bg-zinc-900/50">
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center gap-2">
                            <CheckSquare className="w-4 h-4 text-blue-500" />
                            <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                              Embed Project Task Ticket
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveTaskPickerBlockId(null)}
                            className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="relative mb-2.5">
                          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
                          <input
                            type="text"
                            aria-label="Filter tickets by title or ID"
                            value={taskSearchQuery}
                            onChange={(e) => setTaskSearchQuery(e.target.value)}
                            className="w-full text-xs pl-8 pr-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                          />
                        </div>

                        <div className="max-h-48 overflow-y-auto space-y-1">
                          {availableTasks
                            .filter((t) => {
                              if (!taskSearchQuery.trim()) return true;
                              const q = taskSearchQuery.toLowerCase();
                              return t.title.toLowerCase().includes(q) || t.projectTaskId.toLowerCase().includes(q);
                            })
                            .slice(0, 15)
                            .map((t) => {
                              const stg = availableStages.find((s) => s.id === t.stageId);
                              return (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() => {
                                    const updated = blocks.map((b) => (b.id === block.id ? { ...b, taskId: t.id } : b));
                                    setBlocks(updated);
                                    setActiveTaskPickerBlockId(null);
                                    scheduleSave(title, updated);
                                  }}
                                  className="w-full p-2 rounded-lg text-left hover:bg-zinc-200/60 dark:hover:bg-zinc-800 flex items-center justify-between gap-2 text-xs transition-colors"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="font-mono text-[11px] font-bold text-zinc-500 shrink-0">
                                      {t.projectTaskId}
                                    </span>
                                    <span className="truncate text-zinc-800 dark:text-zinc-200 font-medium">
                                      {t.title}
                                    </span>
                                  </div>
                                  <span
                                    className="text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0"
                                    style={{
                                      backgroundColor: `${stg?.color || "#3b82f6"}20`,
                                      color: stg?.color || "#3b82f6",
                                    }}
                                  >
                                    {stg?.name || t.stage.replace(/_/g, " ")}
                                  </span>
                                </button>
                              );
                            })}
                          {availableTasks.length === 0 && (
                            <p className="text-xs text-zinc-400 p-2 text-center">No tasks found in this project.</p>
                          )}
                        </div>
                      </div>
                    ) : (() => {
                      const task = availableTasks.find((t) => t.id === block.taskId);
                      if (!task) {
                        return (
                          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-between text-xs text-zinc-400">
                            <span>Linked task ticket not found or removed.</span>
                            <button
                              type="button"
                              onClick={() => setActiveTaskPickerBlockId(block.id)}
                              className="text-blue-500 font-medium hover:underline cursor-pointer"
                            >
                              Select replacement
                            </button>
                          </div>
                        );
                      }

                      const stage = availableStages.find((s) => s.id === task.stageId) || {
                        name: task.stage.replace(/_/g, " "),
                        color: "#3b82f6",
                      };
                      const signoffs = task.signoffs || [];
                      const clearedCount = signoffs.filter((s) => s.cleared).length;
                      const isHovered = hoveredCardTaskId === task.id;

                      return (
                        <div
                          onMouseEnter={() => setHoveredCardTaskId(task.id)}
                          onMouseLeave={() => setHoveredCardTaskId(null)}
                          className="group/task relative rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 p-3 shadow-2xs hover:shadow-sm hover:border-zinc-300 dark:hover:border-zinc-700 transition-all select-none"
                        >
                          {/* Header Line: Key, Priority, and Direct Status Cycle Pill */}
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  task.priority === "URGENT"
                                    ? "bg-rose-500"
                                    : task.priority === "HIGH"
                                    ? "bg-amber-500"
                                    : task.priority === "MEDIUM"
                                    ? "bg-blue-500"
                                    : "bg-zinc-400"
                                }`}
                                title={`${task.priority} priority`}
                              />
                              <span className="font-mono text-xs font-bold text-zinc-600 dark:text-zinc-400">
                                {task.projectTaskId}
                              </span>
                            </div>

                            {/* Direct Status Pill (Clicking advances/cycles status directly) */}
                            <button
                              type="button"
                              onClick={(e) => cycleTaskStage(task.id, e)}
                              title="Click to advance status"
                              className="px-2 py-0.5 rounded-full text-[10px] font-bold transition-transform active:scale-95 flex items-center gap-1 cursor-pointer"
                              style={{
                                backgroundColor: `${stage.color}15`,
                                color: stage.color,
                                border: `1px solid ${stage.color}40`,
                              }}
                            >
                              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: stage.color }} />
                              <span>{stage.name}</span>
                            </button>
                          </div>

                          {/* Task Title */}
                          <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 leading-snug mb-2">
                            {task.title}
                          </h4>

                          {/* Card Footer Line */}
                          <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-zinc-100 dark:border-zinc-800/80 text-zinc-400">
                            <div className="flex items-center gap-2">
                              {signoffs.length > 0 && (
                                <span className="inline-flex items-center gap-1 font-semibold text-[10px] text-zinc-500 dark:text-zinc-400">
                                  <ShieldCheck className="w-3 h-3 text-emerald-500" />
                                  {clearedCount}/{signoffs.length} sign-offs
                                </span>
                              )}
                              {task.dueDate && (
                                <span className="text-[10px] text-zinc-400">
                                  Due {new Date(task.dueDate).toLocaleDateString([], { month: "short", day: "numeric" })}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingTask(task)}
                                className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100 flex items-center gap-0.5 cursor-pointer"
                              >
                                <span>Governance & Details</span>
                                <ChevronRight className="w-3 h-3" />
                              </button>
                            </div>
                          </div>

                          {/* Hover Details Popover */}
                          {isHovered && (
                            <div className="absolute right-2 top-full mt-1.5 z-30 w-64 p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xl space-y-1.5 animate-in fade-in zoom-in-95 pointer-events-none">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Governance Clearance</span>
                                <span className="text-[10px] font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                  {clearedCount}/{signoffs.length || 0}
                                </span>
                              </div>
                              <p className="text-[11px] text-zinc-600 dark:text-zinc-300 line-clamp-2">
                                {task.description || "No description provided for this ticket."}
                              </p>
                              <div className="text-[10px] text-zinc-400 pt-1 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
                                <span>By {task.creatorName || "Workspace member"}</span>
                                <span>Click pill to advance stage</span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {block.type === "image" && (
                  <div className="w-full my-3">
                    {!block.url ? (
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "copy";
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (e.dataTransfer.files?.[0]) {
                            handleImageUpload(e.dataTransfer.files[0], undefined, block.id);
                          }
                        }}
                        className="border-2 border-dashed border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600 rounded-2xl p-6 flex flex-col items-center justify-center gap-3 bg-zinc-50/50 dark:bg-zinc-900/30 transition-colors"
                      >
                        <div className="w-10 h-10 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-500">
                          <ImageIcon className="w-5 h-5" />
                        </div>
                        <div className="flex flex-col sm:flex-row items-center gap-2">
                          <label className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90 cursor-pointer flex items-center gap-1.5 shadow-xs">
                            <Upload className="w-3.5 h-3.5" />
                            <span>Upload Image</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                if (e.target.files?.[0]) {
                                  handleImageUpload(e.target.files[0], undefined, block.id);
                                }
                              }}
                            />
                          </label>
                          <span className="text-[11px] text-zinc-400">or drag &amp; drop, Ctrl+V paste, or embed link</span>
                        </div>
                        <div className="flex items-center gap-2 w-full max-w-sm mt-1">
                          <div className="relative flex-1">
                            <LinkIcon className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
                            <input
                              type="url"
                              value={block.text || ""}
                              onChange={(e) => handleBlockTextChange(block.id, e.target.value)}
                              placeholder="Paste image link (https://...)..."
                              className="w-full text-xs pl-8 pr-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (block.text?.trim()) {
                                applyImageUrl(block.text.trim(), undefined, block.id);
                              }
                            }}
                            disabled={!block.text?.trim()}
                            className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-40 cursor-pointer"
                          >
                            Embed
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        className={`group/img relative rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 mx-auto transition-all ${
                          block.width === "sm"
                            ? "max-w-sm"
                            : block.width === "md"
                            ? "max-w-xl"
                            : "w-full"
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={block.url}
                          alt={block.text || "Attached Picture"}
                          onClick={() => setPreviewImageUrl(block.url || null)}
                          className="w-full max-h-[600px] object-contain cursor-zoom-in"
                          loading="lazy"
                        />
                        <div className="absolute top-2 right-2 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center gap-1 bg-black/75 backdrop-blur-xs p-1 rounded-lg">
                          {/* Width Sizing Controls (Notion-style S / M / Full) */}
                          {(["sm", "md", "full"] as const).map((sz) => (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => handleUpdateImageWidth(block.id, sz)}
                              title={sz === "sm" ? "Small width" : sz === "md" ? "Medium width" : "Full width"}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase cursor-pointer transition-colors ${
                                (block.width || "full") === sz
                                  ? "bg-white text-zinc-900"
                                  : "text-zinc-300 hover:text-white hover:bg-white/10"
                              }`}
                            >
                              {sz === "full" ? "100%" : sz}
                            </button>
                          ))}
                          <div className="w-px h-3.5 bg-white/20 mx-0.5" />
                          <button
                            type="button"
                            onClick={() => setPreviewImageUrl(block.url || null)}
                            className="p-1 rounded text-zinc-300 hover:text-white hover:bg-white/10 cursor-pointer"
                            title="View full size"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                          </button>
                          <label className="p-1 rounded text-zinc-300 hover:text-white hover:bg-white/10 cursor-pointer" title="Replace image">
                            <Upload className="w-3.5 h-3.5" />
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                if (e.target.files?.[0]) {
                                  handleImageUpload(e.target.files[0], undefined, block.id);
                                }
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => removeBlock(block.id)}
                            className="p-1 rounded text-zinc-300 hover:text-rose-400 hover:bg-white/10 cursor-pointer"
                            title="Delete image"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="p-2 border-t border-zinc-100 dark:border-zinc-800/60 bg-white/50 dark:bg-zinc-950/50">
                          <input
                            type="text"
                            value={block.text || ""}
                            onChange={(e) => handleBlockTextChange(block.id, e.target.value)}
                            placeholder="Write a caption..."
                            className="w-full text-center text-xs text-zinc-500 dark:text-zinc-400 bg-transparent outline-none italic placeholder:text-zinc-400/60"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {block.type === "divider" && (
                  <hr className="border-t border-zinc-200 dark:border-zinc-800 my-4" />
                )}
              </div>

              {/* Slash Command Quick Popup */}
              {slashMenuIndex === idx && (
                <div className="absolute left-6 top-8 z-30 w-60 p-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xl space-y-0.5 animate-in fade-in duration-100">
                  {[
                    { type: "paragraph" as const, level: 1, label: "Text Paragraph", keywords: "text paragraph p", icon: <FileText className="w-3.5 h-3.5 text-zinc-400" /> },
                    { type: "image" as const, level: 1, label: "Image / Picture (/image)", keywords: "image picture photo img upload", icon: <ImageIcon className="w-3.5 h-3.5 text-emerald-500" /> },
                    { type: "task" as const, level: 1, label: "Project Task Ticket (/task)", keywords: "task ticket project", icon: <CheckSquare className="w-3.5 h-3.5 text-blue-500" />, highlight: "text-blue-600 dark:text-blue-400 font-medium" },
                    { type: "heading" as const, level: 1, label: "Heading 1", keywords: "h1 heading 1 title", icon: <Heading1 className="w-3.5 h-3.5 text-zinc-400" /> },
                    { type: "heading" as const, level: 2, label: "Heading 2", keywords: "h2 heading 2 subtitle", icon: <Heading2 className="w-3.5 h-3.5 text-zinc-400" /> },
                    { type: "check" as const, level: 1, label: "To-do List", keywords: "todo check checkbox list", icon: <CheckSquare className="w-3.5 h-3.5 text-zinc-400" /> },
                    { type: "bullet" as const, level: 1, label: "Bullet List", keywords: "bullet list ul", icon: <List className="w-3.5 h-3.5 text-zinc-400" /> },
                    { type: "callout" as const, level: 1, label: "Callout Box", keywords: "callout info box note", icon: <Info className="w-3.5 h-3.5 text-zinc-400" /> },
                    { type: "quote" as const, level: 1, label: "Quote", keywords: "quote blockquote", icon: <Quote className="w-3.5 h-3.5 text-zinc-400" /> },
                    { type: "code" as const, level: 1, label: "Code Snippet", keywords: "code snippet pre", icon: <Code className="w-3.5 h-3.5 text-zinc-400" /> },
                    { type: "divider" as const, level: 1, label: "Divider", keywords: "divider hr line separator", icon: <Divide className="w-3.5 h-3.5 text-zinc-400" /> },
                  ]
                    .filter((item) => {
                      if (!slashQuery) return true;
                      return item.label.toLowerCase().includes(slashQuery) || item.keywords.includes(slashQuery);
                    })
                    .map((item) => (
                      <button
                        key={`${item.type}-${item.level}`}
                        onClick={() => addBlock(item.type, item.level, idx)}
                        className={`w-full px-2.5 py-1.5 text-xs text-left rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer ${
                          item.highlight || "text-zinc-700 dark:text-zinc-300"
                        }`}
                      >
                        {item.icon}
                        <span>{item.label}</span>
                      </button>
                    ))}
                </div>
              )}
            </div>
          );
        })}
        </div>

        {/* Bottom Add Block Triggers */}
        <div className="pt-6 flex flex-wrap items-center gap-2">
          <button
            onClick={() => addBlock("paragraph")}
            className="text-xs px-3 py-1.5 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add block</span>
          </button>
          <button
            onClick={() => addBlock("task")}
            className="text-xs px-3 py-1.5 rounded-lg border border-dashed border-blue-300 dark:border-blue-900/60 hover:border-blue-500 text-blue-600 dark:text-blue-400 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>Embed task (/task)</span>
          </button>
          <button
            onClick={() => addBlock("image")}
            className="text-xs px-3 py-1.5 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Add picture</span>
          </button>
        </div>

        {/* Bottom Page Turn Controls (Book-like navigation) */}
        <div className="pt-6 border-t border-zinc-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrevSheet}
              disabled={currentSheetIndex === 0}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-600 dark:text-zinc-400 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Previous Page</span>
            </button>

            <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 px-1">
              Page {currentSheetIndex + 1} of {sheets.length}
            </span>

            {currentSheetIndex < sheets.length - 1 ? (
              <button
                type="button"
                onClick={handleNextSheet}
                className="text-xs px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-600 dark:text-zinc-400 flex items-center gap-1 transition-colors cursor-pointer"
              >
                <span>Next Page</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleAddSheet}
                className="text-xs px-2.5 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-900 font-medium flex items-center gap-1 transition-colors cursor-pointer shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Page ({sheets.length + 1})</span>
              </button>
            )}
          </div>

          <span className="text-[11px] text-zinc-400">
            {blocks.length} block{blocks.length === 1 ? "" : "s"} on this page
          </span>
        </div>

        {/* Dedicated Overscroll Spacer for Typewriter / Infinite Scroll Past Bottom Line */}
        <div
          onClick={() => {
            if (blocks.length > 0) {
              const lastBlock = blocks[blocks.length - 1];
              const lastEl = document.getElementById(`block-input-${lastBlock.id}`) as HTMLTextAreaElement | HTMLInputElement | null;
              if (lastEl) {
                lastEl.focus();
                lastEl.focus({ preventScroll: true });
                const len = lastEl.value.length;
                if ("setSelectionRange" in lastEl) {
                  lastEl.setSelectionRange(len, len);
                }
                ensureBlockVisible(lastEl);
              }
            }
          }}
          style={{ height: "85vh" }}
          className="w-full cursor-text pointer-events-auto"
          aria-hidden="true"
        />
      </div>

      {/* Embedded Task Governance Modal */}
      {editingTask && (
        <TaskGovernanceModal
          task={editingTask}
          stages={availableStages.filter((s) => s.projectId === editingTask.projectId)}
          comments={[]}
          currentRole="OWNER"
          currentUserId="current"
          currentUserName="Editor"
          onClose={() => {
            setEditingTask(null);
            loadProjectData();
          }}
          onTaskUpdated={() => {
            loadProjectData();
          }}
        />
      )}

      {/* Share Popover */}
      {sharePopoverOpen && page && (
        <SharePopover
          page={page}
          workspaceId={page.workspaceId || ""}
          onUpdatePage={handleUpdateFromSharePopover}
          onClose={() => setSharePopoverOpen(false)}
        />
      )}

      {/* Set Note Lock PIN Modal */}
      <SetNotePinModal
        isOpen={isSetPinModalOpen}
        onClose={() => setIsSetPinModalOpen(false)}
        onSuccess={handlePinSetSuccess}
        title="Set Note Lock PIN"
        description="Choose a 4-digit PIN to lock this note. Once set, this note can only be accessed with your PIN or via email recovery."
      />

      {/* Floating Canvas / Multi-Block Selection Action Bar */}
      {(isAllSelected || selectedBlockIds.size > 0) && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-zinc-900/95 dark:bg-zinc-100/95 text-white dark:text-zinc-900 px-4 py-2.5 rounded-full shadow-2xl backdrop-blur-md flex items-center gap-3 text-xs font-medium border border-zinc-700/50 dark:border-zinc-300/50 animate-in fade-in slide-in-from-bottom-3 duration-150">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
            <span>
              {isAllSelected
                ? `Entire note selected (${blocks.length} block${blocks.length === 1 ? "" : "s"})`
                : `${selectedBlockIds.size} block${selectedBlockIds.size > 1 ? "s" : ""} selected`}
            </span>
          </div>

          <div className="h-3.5 w-px bg-zinc-700 dark:bg-zinc-300" />

          <button
            type="button"
            onClick={isAllSelected ? handleCopyEntireNote : handleCopySelectedBlocks}
            className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-full font-semibold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-xs"
          >
            {copiedToast ? (
              <Check className="w-3.5 h-3.5 text-emerald-300" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedToast ? "Copied to Clipboard!" : "Copy (Ctrl+C)"}</span>
          </button>

          {!isAllSelected && (
            <button
              type="button"
              onClick={selectAllCanvas}
              className="px-2.5 py-1 hover:bg-white/10 dark:hover:bg-zinc-900/10 rounded-full transition-colors text-zinc-300 dark:text-zinc-600 hover:text-white dark:hover:text-zinc-900 cursor-pointer"
            >
              Select All
            </button>
          )}

          <button
            type="button"
            onClick={clearSelection}
            title="Deselect (Esc)"
            className="p-1 hover:bg-white/10 dark:hover:bg-zinc-900/10 rounded-full transition-colors text-zinc-400 dark:text-zinc-500 hover:text-white dark:hover:text-zinc-900 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Full-Screen Image Lightbox Preview */}
      {previewImageUrl && (
        <div
          onClick={() => setPreviewImageUrl(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8 animate-in fade-in duration-150"
        >
          <button
            type="button"
            onClick={() => setPreviewImageUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            title="Close preview"
          >
            <X className="w-5 h-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewImageUrl}
            alt="Full size preview"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[90vh] object-contain rounded-xl shadow-2xl"
          />
        </div>
      )}

      {/* Word-style Spelling & Grammar Review Drawer */}
      {grammarDrawerOpen && (
        <div className="fixed top-14 right-3 sm:right-6 z-40 w-[calc(100vw-1.5rem)] sm:w-96 max-h-[78vh] flex flex-col rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-2 duration-150">
          <div className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCheck className="w-4 h-4 text-amber-500 shrink-0" />
              <div className="min-w-0">
                <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  Spelling &amp; Grammar Review
                </h3>
                <p className="text-[11px] text-zinc-400 truncate">
                  {grammarIssues.length === 0
                    ? "All clear — no issues remaining"
                    : `${grammarIssues.length} suggestion${grammarIssues.length === 1 ? "" : "s"} to review`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleInspectGrammar}
                disabled={isFixingGrammar}
                className="px-2 py-1 rounded-md text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                Re-check
              </button>
              <button
                type="button"
                onClick={() => setGrammarDrawerOpen(false)}
                className="p-1 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                title="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {grammarIssues.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <div className="w-9 h-9 mx-auto rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-500">
                  <Check className="w-4 h-4" />
                </div>
                <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Your document looks great!
                </p>
                <p className="text-[11px] text-zinc-400">
                  {ignoredWordsForever.size > 0
                    ? `${ignoredWordsForever.size} word${ignoredWordsForever.size === 1 ? "" : "s"} in your Ignore Forever dictionary.`
                    : "Nothing flagged."}
                </p>
              </div>
            ) : (
              grammarIssues.map((issue) => (
                <div
                  key={issue.id}
                  className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/60 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleJumpToIssue(issue)}
                      className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      title="Jump to this location in note"
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          issue.ruleType === "spelling" ? "bg-rose-500" : "bg-blue-500"
                        }`}
                      />
                      <span>
                        {issue.targetType === "title"
                          ? "Title"
                          : `Block ${(issue.blockIndex ?? 0) + 1}`}
                      </span>
                      <span className="text-zinc-400 font-normal normal-case">• Jump to</span>
                    </button>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">
                      {issue.ruleType}
                    </span>
                  </div>

                  {/* Error in Context */}
                  <div
                    onClick={() => handleJumpToIssue(issue)}
                    className="text-xs text-zinc-600 dark:text-zinc-300 bg-white dark:bg-zinc-900 rounded-lg px-2.5 py-2 border border-zinc-200/60 dark:border-zinc-800/60 leading-relaxed cursor-pointer"
                  >
                    <span className="text-zinc-400">
                      {issue.contextBefore ? `...${issue.contextBefore}` : ""}
                    </span>
                    <span className="bg-rose-500/15 text-rose-600 dark:text-rose-400 font-semibold underline decoration-wavy decoration-rose-500 px-0.5 rounded">
                      {issue.original}
                    </span>
                    <span className="text-zinc-400">
                      {issue.contextAfter ? `${issue.contextAfter}...` : ""}
                    </span>
                  </div>

                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{issue.message}</p>

                  {/* Fix Suggestion Pills */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {issue.suggestions.map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        onClick={() => handleApplyGrammarFix(issue, sug)}
                        className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold transition-colors cursor-pointer shadow-2xs"
                      >
                        Fix → {sug}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => handleIgnoreGrammarOnce(issue.id)}
                      className="px-2 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-[11px] font-medium transition-colors cursor-pointer"
                    >
                      Ignore once
                    </button>
                    <button
                      type="button"
                      onClick={() => handleIgnoreGrammarForever(issue.original)}
                      className="px-2 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400 text-[11px] font-medium transition-colors cursor-pointer"
                      title={`Never flag "${issue.original}" again`}
                    >
                      Ignore forever
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 bg-zinc-900/95 dark:bg-zinc-100/95 text-white dark:text-zinc-900 px-4 py-2 rounded-xl shadow-xl flex items-center gap-2 text-xs font-semibold animate-in fade-in slide-in-from-top-2 duration-150 border border-zinc-800 dark:border-zinc-200 backdrop-blur-xs">
          <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
