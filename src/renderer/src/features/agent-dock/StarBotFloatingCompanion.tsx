import { ATTACHMENT_LIMITS, INPUT_LIMITS } from "@starbot/contracts/input-limits";
import type {
  AgentDockDragPhase,
  AgentDockSnapEdge,
  AttachmentDataInput,
  DraftAttachment,
  StarBotCompanionInfo,
  StarBotCompanionModelChoice,
} from "@starbot/contracts/ipc";
import { Check, FileText, Film, Image as ImageIcon, Mic, Send, Sparkles, Volume2, VolumeX, X } from "@starbot/ui";
import type { AgentDockVoice } from "@starbot/ui/features/agent-dock/AgentDock";
import { AgentAvatar, type ZodiacCuteEmote } from "@starbot/ui/features/agents/AgentAvatar";
import {
  type KawaiiCue,
  type KawaiiCueOptions,
  playKawaiiCue as playRawKawaiiCue,
} from "@starbot/ui/features/agents/starbot-kawaii-audio";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { isCompanionVoiceMuted, toggleCompanionVoiceMuted } from "./companion-voice-mute";
import "./starbot-floating-companion.css";

function playCompanionCue(cue: KawaiiCue, options?: KawaiiCueOptions): void {
  if (isCompanionVoiceMuted()) return;
  void playRawKawaiiCue(cue, options);
}

export type CompanionSubPanel = "bots" | "models" | "usage" | "context" | "drop-compose" | null;

interface StagedDropItem {
  draft: DraftAttachment;
  thumbUrl: string | null;
}

export interface StarBotFloatingCompanionProps {
  bots: readonly StarBotCompanionInfo[];
  activeBotId: string | null;
  modelChoices: readonly StarBotCompanionModelChoice[];
  sizePercent?: number | undefined;
  expandSide?: "left" | "right" | undefined;
  anchorX?: number | undefined;
  anchorY?: number | undefined;
  stageWidth?: number | undefined;
  stageHeight?: number | undefined;
  dockedEdge?: AgentDockSnapEdge | null | undefined;
  inWindow?: boolean | undefined;
  closePanelNonce?: number | undefined;
  onPanelOpenChange?: ((open: boolean) => void) | undefined;
  onFileDragOverChange?: ((over: boolean) => void) | undefined;
  voice: AgentDockVoice;
  onSelectBot: (agentId: string) => void;
  onImportDroppedFiles?: ((files: AttachmentDataInput[]) => Promise<DraftAttachment[]>) | undefined;
  onDiscardAttachment?: ((attachmentId: string) => Promise<void>) | undefined;
  onSendVoiceText: (
    agentId: string,
    text: string,
    attachmentDraftIds?: string[],
    stagedAttachments?: DraftAttachment[],
  ) => Promise<void>;
  onSwitchModel: (agentId: string, provider: string, model: string) => void;
  onStarBotChat: (agentId: string) => void;
  onResizeSizePercent?: ((sizePercent: number) => void) | undefined;
  onHide?: (() => void) | undefined;
  onDrag?: ((phase: AgentDockDragPhase) => void) | undefined;
  onVoiceStateChange?:
    | ((state: {
        active: boolean;
        phase?: "preparing" | "requesting" | "recording" | "transcribing";
        elapsedSeconds?: number;
        liveText?: string;
        levels?: number[];
        agentId?: string | null;
      }) => void)
    | undefined;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${Math.round(bytes)} B`;
}

function fileCategoryOf(name: string, mimeType: string): "image" | "video" | "audio" | "doc" {
  const mime = mimeType.toLowerCase();
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "svg", "heic", "bmp", "avif"].includes(ext)) {
    return "image";
  }
  if (mime.startsWith("video/") || ["mp4", "mov", "mkv", "webm", "avi", "m4v"].includes(ext)) {
    return "video";
  }
  if (mime.startsWith("audio/") || ["mp3", "wav", "m4a", "aac", "ogg", "flac", "opus", "amr"].includes(ext)) {
    return "audio";
  }
  return "doc";
}

function hasDraggedFiles(event: DragEvent): boolean {
  const dt = event.dataTransfer;
  if (!dt) return false;
  if (dt.files && dt.files.length > 0) return true;
  if (dt.items && [...dt.items].some((item) => item.kind === "file")) return true;
  return [...(dt.types ?? [])].includes("Files");
}

function formatCompactTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`;
  return String(Math.round(n));
}

function imageMimeFromName(name: string, fallbackMime: string): string {
  const mime = fallbackMime.toLowerCase();
  if (mime.startsWith("image/")) return mime;
  const ext = name.toLowerCase().split(".").pop() ?? "";
  switch (ext) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "bmp":
      return "image/bmp";
    case "svg":
      return "image/svg+xml";
    case "avif":
      return "image/avif";
    default:
      return "application/octet-stream";
  }
}

async function createImageThumbDataUrl(bytes: Uint8Array, mimeType: string, name: string): Promise<string | null> {
  const resolvedMime = imageMimeFromName(name, mimeType);
  if (!resolvedMime.startsWith("image/") || resolvedMime === "image/heic" || resolvedMime === "image/heif") {
    return null;
  }
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: resolvedMime,
  });
  return await new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

function revokeThumbUrl(url: string | null): void {
  if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
}

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function StarBotFloatingCompanion(props: StarBotFloatingCompanionProps) {
  const [hovered, setHovered] = createSignal(false);
  const [activePanel, setActivePanel] = createSignal<CompanionSubPanel>(null);
  const [modelSourceTab, setModelSourceTab] = createSignal<"local" | "api">("local");
  const [selectedProviderLabel, setSelectedProviderLabel] = createSignal<string | null>(null);
  const [waitingReplyForBotId, setWaitingReplyForBotId] = createSignal<string | null>(null);
  const [baselineReplyId, setBaselineReplyId] = createSignal<string | null>(null);
  const [shownReply, setShownReply] = createSignal<{
    agentId: string;
    agentName: string;
    replyId: string | null;
    text: string;
    streaming: boolean;
    completedNotice?: boolean;
  } | null>(null);
  const [dismissedReplyKey, setDismissedReplyKey] = createSignal<string | null>(null);
  const [replyBubbleHovered, setReplyBubbleHovered] = createSignal(false);
  const [windowPos, setWindowPos] = createSignal({ x: 32, y: 80 });
  const [inWindowDockedEdge, setInWindowDockedEdge] = createSignal<AgentDockSnapEdge | null>(null);
  const [draggingNow, setDraggingNow] = createSignal(false);
  const [suppressHoverUntilLeave, setSuppressHoverUntilLeave] = createSignal(false);
  const [voiceDraftText, setVoiceDraftText] = createSignal("");
  const [voiceError, setVoiceError] = createSignal<string | null>(null);
  const [dragDizzy, setDragDizzy] = createSignal(false);
  const [celebratePhase, setCelebratePhase] = createSignal<"burst" | "starry" | null>(null);
  const [thinkingPillVisible, setThinkingPillVisible] = createSignal(false);
  const [localSizePercent, setLocalSizePercent] = createSignal(Math.max(70, Math.min(140, props.sizePercent ?? 100)));
  const [fileDragOver, setFileDragOver] = createSignal(false);
  const [stagedDrops, setStagedDrops] = createSignal<StagedDropItem[]>([]);
  const [dropTargetBotId, setDropTargetBotId] = createSignal<string | null>(null);
  const [dropPromptText, setDropPromptText] = createSignal("");
  const [dropStaging, setDropStaging] = createSignal(false);
  const [dropSending, setDropSending] = createSignal(false);
  const [dropError, setDropError] = createSignal<string | null>(null);
  const [dropVoiceActive, setDropVoiceActive] = createSignal(false);

  let fileDragDepth = 0;
  let dropTextareaRef: HTMLTextAreaElement | undefined;
  let hoverLeaveTimer: ReturnType<typeof setTimeout> | undefined;
  let errorTimer: ReturnType<typeof setTimeout> | undefined;
  let dizzyTimer: ReturnType<typeof setTimeout> | undefined;
  let celebrateBurstTimer: ReturnType<typeof setTimeout> | undefined;
  let celebrateEndTimer: ReturnType<typeof setTimeout> | undefined;
  let replyAutoDismissTimer: ReturnType<typeof setTimeout> | undefined;
  let thinkingPillTimer: ReturnType<typeof setTimeout> | undefined;
  let prevTrackedBotId: string | null = null;
  let prevBotWorking = false;
  let prevBotReplyId: string | null = null;
  let dragPointerId: number | null = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let lastDragX = 0;
  let lastDragDir = 0;
  let dragShakeFlips = 0;
  let lastDragFlipAt = 0;
  let dragMoved = false;
  let winStartRight = 32;
  let winStartBottom = 80;

  onCleanup(() => {
    clearTimeout(hoverLeaveTimer);
    clearTimeout(errorTimer);
    clearTimeout(dizzyTimer);
    clearTimeout(celebrateBurstTimer);
    clearTimeout(celebrateEndTimer);
    clearTimeout(replyAutoDismissTimer);
    clearTimeout(thinkingPillTimer);
    for (const item of stagedDrops()) {
      revokeThumbUrl(item.thumbUrl);
    }
  });

  createEffect(
    () => props.sizePercent,
    (pct) => {
      if (pct !== undefined && Number.isFinite(pct)) {
        setLocalSizePercent(Math.max(70, Math.min(140, Math.round(pct))));
      }
    },
  );

  function applySizePercent(next: number): void {
    const clamped = Math.max(70, Math.min(140, Math.round(next)));
    setLocalSizePercent(clamped);
    props.onResizeSizePercent?.(clamped);
  }

  function triggerCompletionCelebration(): void {
    clearTimeout(celebrateBurstTimer);
    clearTimeout(celebrateEndTimer);
    setCelebratePhase("burst");
    playCompanionCue("mascot-happy", { subtle: true });
    celebrateBurstTimer = setTimeout(() => {
      setCelebratePhase("starry");
    }, 2_400);
    celebrateEndTimer = setTimeout(() => {
      setCelebratePhase(null);
    }, 6_600);
  }

  function scheduleReplyAutoDismiss(): void {
    clearTimeout(replyAutoDismissTimer);
    replyAutoDismissTimer = setTimeout(() => {
      if (replyBubbleHovered()) return;
      const cur = shownReply();
      if (cur && !cur.streaming) {
        setShownReply(null);
      }
    }, 12_000);
  }

  const currentBot = createMemo<StarBotCompanionInfo | null>(() => {
    const all = props.bots;
    if (all.length === 0) return null;
    return all.find((b) => b.agent.id === props.activeBotId) ?? all[0] ?? null;
  });

  const isRecording = () =>
    props.voice.phase === "preparing" ||
    props.voice.phase === "requesting" ||
    props.voice.phase === "recording" ||
    props.voice.phase === "transcribing";

  const isThinking = createMemo(() => {
    const bot = currentBot();
    if (!bot) return false;
    return bot.working || waitingReplyForBotId() === bot.agent.id;
  });

  // Pop up the top thinking pill briefly (2.6s) when thinking begins, then auto-hide so only the thinking animation stays
  createEffect(
    () => ({ thinking: isThinking(), botId: currentBot()?.agent.id ?? null }),
    (curr, prev) => {
      clearTimeout(thinkingPillTimer);
      if (curr.thinking && curr.botId) {
        if (!prev?.thinking || prev.botId !== curr.botId) {
          setThinkingPillVisible(true);
          thinkingPillTimer = setTimeout(() => {
            setThinkingPillVisible(false);
          }, 2_600);
        }
      } else {
        setThinkingPillVisible(false);
      }
    },
  );

  // Sync voice recording state to Dynamic Island via main renderer
  createEffect(
    () => ({
      phase: props.voice.phase,
      elapsed: props.voice.elapsedSeconds,
      liveText: props.voice.liveText,
      levels: props.voice.levels,
      botId: currentBot()?.agent.id ?? null,
    }),
    (st) => {
      if (!props.onVoiceStateChange) return;
      if (st.phase === "idle") {
        props.onVoiceStateChange({ active: false });
      } else {
        props.onVoiceStateChange({
          active: true,
          phase: st.phase,
          elapsedSeconds: st.elapsed,
          liveText: st.liveText,
          levels: st.levels.slice(-10),
          agentId: st.botId,
        });
      }
    },
  );

  // Watch working -> completed transitions AND incoming/streaming replies on the active companion bot
  createEffect(
    () => {
      const bot = currentBot();
      if (!bot) return null;
      return {
        botId: bot.agent.id,
        botName: bot.agent.name,
        working: bot.working,
        replyId: bot.latestReplyId,
        replyText: bot.latestReplyText,
        waitingId: waitingReplyForBotId(),
        baseId: baselineReplyId(),
      };
    },
    (state) => {
      if (!state) return;
      const { botId, botName, working, replyId, replyText, waitingId, baseId } = state;
      const sameBot = prevTrackedBotId === botId;
      const wasWorking = sameBot && prevBotWorking;
      const hadNewReplySincePrev = sameBot && Boolean(replyId && replyId !== prevBotReplyId && replyText);

      // Update tracked state immediately
      prevTrackedBotId = botId;
      prevBotWorking = working;
      prevBotReplyId = replyId;

      // While actively working, stop any old celebration and clear stale completed bubble from a previous turn
      if (working) {
        if (!wasWorking) {
          clearTimeout(celebrateBurstTimer);
          clearTimeout(celebrateEndTimer);
          clearTimeout(replyAutoDismissTimer);
          setCelebratePhase(null);
          if (shownReply()?.agentId === botId && !shownReply()?.streaming) {
            setShownReply(null);
          }
        }
        // If triggered via companion voice send and live text is already streaming, show streaming preview
        if (waitingId === botId && replyText && replyId && replyId !== baseId) {
          const key = `${botId}:${replyId}`;
          if (dismissedReplyKey() !== key) {
            setShownReply({
              agentId: botId,
              agentName: botName,
              replyId,
              text: replyText,
              streaming: true,
              completedNotice: false,
            });
          }
        }
        return;
      }

      // Transitioned from working -> finished (whether triggered from desktop chat, mobile, script, or voice!)
      const finishedFromVoice = waitingId === botId && Boolean(replyText && replyId && replyId !== baseId);
      const finishedTask = wasWorking || finishedFromVoice || (hadNewReplySincePrev && !working);
      if (finishedTask) {
        if (waitingId === botId) setWaitingReplyForBotId(null);
        const key = `${botId}:${replyId ?? "done"}`;
        if (dismissedReplyKey() !== key) {
          setShownReply({
            agentId: botId,
            agentName: botName,
            replyId,
            text: replyText || "新回复已生成，点击前往对话查看完整内容。",
            streaming: false,
            completedNotice: true,
          });
          scheduleReplyAutoDismiss();
        }
        triggerCompletionCelebration();
        return;
      }

      // Keep already-shown reply bubble in sync if its final text settles slightly after completion
      const currentShown = shownReply();
      if (currentShown && currentShown.agentId === botId && replyText) {
        if (currentShown.replyId === replyId || currentShown.replyId === null) {
          setShownReply({
            ...currentShown,
            agentName: botName,
            replyId,
            text: replyText,
            streaming: false,
          });
        }
      }
    },
  );

  const currentDockedEdge = createMemo<AgentDockSnapEdge | null>(() =>
    props.inWindow ? inWindowDockedEdge() : (props.dockedEdge ?? null),
  );

  createEffect(
    () => currentDockedEdge(),
    (edge, prev) => {
      if (draggingNow() && edge !== null && prev === null) {
        playCompanionCue("tap", { subtle: true });
      }
    },
  );

  const isInteracting = createMemo(
    () =>
      !draggingNow() &&
      ((hovered() && !suppressHoverUntilLeave()) || activePanel() !== null || isRecording() || fileDragOver()),
  );
  const arcVisible = () => isInteracting() && !fileDragOver() && activePanel() !== "drop-compose";
  const isHalfHiddenResting = createMemo(() => currentDockedEdge() !== null && !isInteracting());
  const expandLeft = createMemo(() => {
    if (props.inWindow) {
      const edge = inWindowDockedEdge();
      if (edge === "left") return false;
      if (edge === "right") return true;
      const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
      return windowPos().x <= vw * 0.55;
    }
    return (props.expandSide ?? "left") === "left";
  });

  // Notify Electron helper window when a popover card opens/closes so clicking outside on desktop blurs & auto-closes it!
  createEffect(
    () => activePanel() !== null,
    (open) => {
      props.onPanelOpenChange?.(open);
      if (!open) return;
      const onPointerDown = (event: PointerEvent) => {
        if (activePanel() === "drop-compose") return;
        const target = event.target;
        if (target instanceof Element && target.closest(".starbot-companion-card, .starbot-arc-btn")) return;
        if (event.button === 2 && target instanceof Element && target.closest(".starbot-companion-orb")) return;
        setActivePanel(null);
      };
      const onWindowBlur = () => {
        // Keep drop-compose open if user clicks Finder to drag additional files in!
        if (activePanel() === "drop-compose") return;
        setActivePanel(null);
        setHovered(false);
      };
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          if (activePanel() === "drop-compose") void cancelDropCompose();
          else setActivePanel(null);
        }
      };
      document.addEventListener("pointerdown", onPointerDown, true);
      window.addEventListener("blur", onWindowBlur);
      window.addEventListener("keydown", onKeyDown);
      return () => {
        document.removeEventListener("pointerdown", onPointerDown, true);
        window.removeEventListener("blur", onWindowBlur);
        window.removeEventListener("keydown", onKeyDown);
      };
    },
  );

  createEffect(
    () => props.closePanelNonce ?? 0,
    (nonce, prev) => {
      if (prev !== undefined && nonce !== prev) {
        if (activePanel() === "drop-compose" && (stagedDrops().length > 0 || dropStaging() || dropVoiceActive())) {
          return;
        }
        setActivePanel(null);
        setHovered(false);
      }
    },
  );

  const groupedBySource = createMemo(() => {
    const bot = currentBot();
    const build = (source: "local" | "api") => {
      const groups = new Map<
        string,
        { key: string; provider: string; providerLabel: string; items: StarBotCompanionModelChoice[] }
      >();
      for (const choice of props.modelChoices) {
        const itemSource = choice.source ?? "local";
        if (itemSource !== source) continue;
        const pretty = choice.providerLabel || choice.provider.charAt(0).toUpperCase() + choice.provider.slice(1);
        let group = groups.get(pretty);
        if (!group) {
          group = { key: pretty, provider: choice.provider, providerLabel: pretty, items: [] };
          groups.set(pretty, group);
        }
        group.items.push(choice);
      }
      const list = [...groups.values()];
      if (bot) {
        list.sort(
          (a, b) =>
            Number(b.items.some((i) => i.provider === bot.provider && i.model === bot.model)) -
            Number(a.items.some((i) => i.provider === bot.provider && i.model === bot.model)),
        );
      }
      return list;
    };
    return { local: build("local"), api: build("api") };
  });

  // Sync default source tab ("local" vs "api") and active provider chip when opening the model panel
  createEffect(
    () => ({ open: activePanel() === "models", bot: currentBot(), bySource: groupedBySource() }),
    ({ open, bot, bySource }) => {
      if (!open) return;
      const inApi =
        bot && bySource.api.find((g) => g.items.some((i) => i.provider === bot.provider && i.model === bot.model));
      const inLocal =
        bot && bySource.local.find((g) => g.items.some((i) => i.provider === bot.provider && i.model === bot.model));
      const nextSource: "local" | "api" = inApi
        ? "api"
        : inLocal
          ? "local"
          : bySource.local.length > 0
            ? "local"
            : "api";
      setModelSourceTab(nextSource);
      const activeGroup = (nextSource === "api" ? inApi : inLocal) ?? bySource[nextSource][0] ?? null;
      setSelectedProviderLabel(activeGroup?.key ?? null);
    },
  );

  const visibleProviderGroups = createMemo(() => groupedBySource()[modelSourceTab()]);

  const activeProviderGroup = createMemo(() => {
    const list = visibleProviderGroups();
    if (list.length === 0) return null;
    const wanted = selectedProviderLabel();
    return list.find((g) => g.key === wanted) ?? list[0] ?? null;
  });

  // Scale ONLY the 3D clay mascot character (70%->48px, 100%->69px, 140%->96px; ~50px-100px visible diameter)
  // while keeping the 4 orbital action buttons strictly fixed-size (30px) in a snug, non-overlapping arc.
  const sizeRatio = createMemo(() => {
    const pct = Math.max(70, Math.min(140, localSizePercent()));
    return (pct - 70) / 70;
  });

  const botDiameter = createMemo(() => Math.round(48 + sizeRatio() * 48));
  const botRadius = createMemo(() => Math.max(24, Math.round(botDiameter() / 2)));
  const orbitalRadius = createMemo(() => Math.max(56, Math.round(botDiameter() / 2 + 25)));
  const sideCardOffset = createMemo(() => orbitalRadius() + 24);

  const stageW = createMemo(() => props.stageWidth ?? 860);
  const stageH = createMemo(() => props.stageHeight ?? 560);
  const rawAnchorX = createMemo(() => props.anchorX ?? Math.round(stageW() / 2));
  const rawAnchorY = createMemo(() => props.anchorY ?? Math.round(stageH() / 2));

  const effectiveAnchor = createMemo(() => ({
    x: rawAnchorX(),
    y: rawAnchorY(),
  }));

  const cardShiftY = createMemo(() => {
    if (props.inWindow) return 0;
    const y = effectiveAnchor().y;
    const h = stageH();
    const halfCard = activePanel() === "drop-compose" ? 212 : 166;
    const minCardCenter = halfCard;
    const maxCardCenter = Math.max(minCardCenter, h - halfCard);
    if (y < minCardCenter) return Math.round(minCardCenter - y);
    if (y > maxCardCenter) return Math.round(maxCardCenter - y);
    return 0;
  });

  // Top-centered status/reply bubbles sit symmetrically right above the mascot; flip below only near top edge
  const topBubbleBelow = createMemo(() => {
    if (currentDockedEdge() === "top") return true;
    if (props.inWindow) {
      const vh = typeof window !== "undefined" ? window.innerHeight : 720;
      return vh - windowPos().y - botDiameter() < 120;
    }
    return effectiveAnchor().y < botRadius() + 124;
  });

  // Keep centered top bubbles 100% inside helper window horizontally when mascot rests near screen left/right edge
  const topBubbleShiftX = createMemo(() => {
    const halfWidth = shownReply()?.agentId === currentBot()?.agent.id ? 132 : 108;
    const margin = 12;
    if (props.inWindow) {
      const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
      const centerX = vw - windowPos().x - botRadius();
      if (centerX - halfWidth < margin) return Math.round(margin - (centerX - halfWidth));
      if (centerX + halfWidth > vw - margin) return Math.round(vw - margin - (centerX + halfWidth));
      return 0;
    }
    const x = effectiveAnchor().x;
    const w = stageW();
    if (x - halfWidth < margin) return Math.round(margin - (x - halfWidth));
    if (x + halfWidth > w - margin) return Math.round(w - margin - (x + halfWidth));
    return 0;
  });

  // 4 smooth orbital arc buttons that adapt their arc angle to available vertical space so the mascot
  // NEVER has to jump away from the mouse near screen edges, while avoiding top/bottom bubbles.
  // Hide & size-scaling live in the right-click context menu on the mascot.
  const orbitalButtons = createMemo(() => {
    const baseStep = 35 - sizeRatio() * 6;
    const below = topBubbleBelow();
    const radius = orbitalRadius();
    const leftSide = expandLeft();
    const desiredCenter = leftSide ? (below ? 210 : 150) : below ? -30 : 30;

    let spaceAbove = effectiveAnchor().y;
    let spaceBelow = stageH() - effectiveAnchor().y;
    if (props.inWindow) {
      const vh = typeof window !== "undefined" ? window.innerHeight : 720;
      const docked = inWindowDockedEdge();
      const effectiveBottom =
        isInteracting() && docked === "bottom"
          ? 0
          : isInteracting() && docked === "top"
            ? vh - botDiameter()
            : windowPos().y;
      spaceBelow = effectiveBottom + botRadius();
      spaceAbove = vh - spaceBelow;
    }

    const edgePad = 22;
    const maxSin = Math.max(-0.95, Math.min(1, (spaceBelow - edgePad) / radius));
    const minSin = Math.min(0.95, Math.max(-1, -(spaceAbove - edgePad) / radius));
    const asinDeg = (v: number) => (Math.asin(Math.max(-1, Math.min(1, v))) * 180) / Math.PI;
    const angleLower = leftSide ? 180 - asinDeg(maxSin) : asinDeg(minSin);
    const angleUpper = leftSide ? 180 - asinDeg(minSin) : asinDeg(maxSin);
    const availableSpan = Math.max(88, angleUpper - angleLower);
    const step = Math.min(baseStep, Math.max(22, availableSpan / 4));
    const halfSpan = step * 2;
    const centerDeg = Math.min(angleUpper - halfSpan, Math.max(angleLower + halfSpan, desiredCenter));

    const anglesDeg = leftSide
      ? [centerDeg - step * 2, centerDeg - step, centerDeg, centerDeg + step, centerDeg + step * 2]
      : [centerDeg + step * 2, centerDeg + step, centerDeg, centerDeg - step, centerDeg - step * 2];
    const muted = isCompanionVoiceMuted();
    const specs = [
      { id: "bots" as const, label: "切换星友", delayMs: 0 },
      { id: "voice" as const, label: isRecording() ? "点击结束并发送" : "录音快聊", delayMs: 32 },
      { id: "models" as const, label: "切换模型", delayMs: 64 },
      { id: "usage" as const, label: "模型与上下文用量", delayMs: 96 },
      { id: "mute" as const, label: muted ? "语音播报已关 · 点击开启" : "关闭语音播报", delayMs: 128 },
    ];
    return specs.map((spec, idx) => {
      const deg = anglesDeg[idx] ?? 180;
      const rad = (deg * Math.PI) / 180;
      return {
        ...spec,
        tx: Math.round(Math.cos(rad) * radius),
        ty: Math.round(Math.sin(rad) * radius),
      };
    });
  });

  function enterHover(): void {
    clearTimeout(hoverLeaveTimer);
    if (draggingNow() || suppressHoverUntilLeave()) return;
    const wasOpen = arcVisible();
    setHovered(true);
    if (!wasOpen) {
      playCompanionCue("orbital-bloom", { subtle: true });
    }
  }

  function leaveHover(): void {
    clearTimeout(hoverLeaveTimer);
    setSuppressHoverUntilLeave(false);
    hoverLeaveTimer = setTimeout(() => {
      setHovered(false);
    }, 240);
  }

  let dragCleanupListeners: (() => void) | null = null;
  let dragCaptureTarget: HTMLElement | null = null;

  function abortActiveDrag(notifyEnd: boolean): void {
    const wasMoved = dragMoved;
    const prevId = dragPointerId;
    dragPointerId = null;
    dragMoved = false;
    setDraggingNow(false);
    dragCleanupListeners?.();
    dragCleanupListeners = null;
    if (dragCaptureTarget && prevId !== null) {
      try {
        if (dragCaptureTarget.hasPointerCapture(prevId)) {
          dragCaptureTarget.releasePointerCapture(prevId);
        }
      } catch {}
    }
    dragCaptureTarget = null;
    if (notifyEnd && wasMoved) {
      props.onDrag?.("end");
    }
  }

  onCleanup(() => {
    abortActiveDrag(false);
  });

  function handleOrbPointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    // Clear any stale drag state before starting a fresh press.
    abortActiveDrag(true);
    dragPointerId = e.pointerId;
    dragStartX = e.screenX;
    dragStartY = e.screenY;
    lastDragX = e.screenX;
    lastDragDir = 0;
    dragShakeFlips = 0;
    dragMoved = false;
    winStartRight = windowPos().x;
    winStartBottom = windowPos().y;
    const el = e.currentTarget as HTMLElement;
    dragCaptureTarget = el;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {}
    const onGlobalRelease = (ev: Event) => {
      if (ev instanceof PointerEvent && dragPointerId !== null && ev.pointerId !== dragPointerId) return;
      abortActiveDrag(true);
    };
    window.addEventListener("pointerup", onGlobalRelease, true);
    window.addEventListener("pointercancel", onGlobalRelease, true);
    window.addEventListener("blur", onGlobalRelease);
    dragCleanupListeners = () => {
      window.removeEventListener("pointerup", onGlobalRelease, true);
      window.removeEventListener("pointercancel", onGlobalRelease, true);
      window.removeEventListener("blur", onGlobalRelease);
    };
  }

  function handleOrbPointerMove(e: PointerEvent): void {
    if (dragPointerId !== e.pointerId) return;
    // CRITICAL: If the left mouse button is NOT physically held down, immediately terminate the drag.
    // On macOS non-activating floating panels, pointerup can be dropped by OS transitions; without this guard,
    // hovering with buttons === 0 would treat pointermove as an active drag and push the mascot away from the cursor!
    if ((e.buttons & 1) === 0) {
      abortActiveDrag(true);
      return;
    }
    const dx = e.screenX - dragStartX;
    const dy = e.screenY - dragStartY;
    if (!dragMoved && Math.hypot(dx, dy) > 5) {
      dragMoved = true;
      setDraggingNow(true);
      setActivePanel(null);
      props.onDrag?.("start");
    }
    if (!dragMoved) return;
    // Detect rapid left-right shake while dragging to trigger adorable dizzy-swirl!
    const stepX = e.screenX - lastDragX;
    if (Math.abs(stepX) >= 14) {
      const dir = Math.sign(stepX);
      const now = performance.now();
      if (lastDragDir !== 0 && dir !== lastDragDir) {
        dragShakeFlips = now - lastDragFlipAt < 380 ? dragShakeFlips + 1 : 1;
        lastDragFlipAt = now;
        if (dragShakeFlips >= 3) {
          dragShakeFlips = 0;
          setDragDizzy(true);
          playCompanionCue("mascot-dizzy", { subtle: true });
          clearTimeout(dizzyTimer);
          dizzyTimer = setTimeout(() => setDragDizzy(false), 2_200);
        }
      }
      lastDragDir = dir;
      lastDragX = e.screenX;
    }
    if (props.inWindow) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const r = botRadius();
      const rawRight = winStartRight - dx;
      const rawBottom = winStartBottom - dy;
      setInWindowDockedEdge(null);
      const nextRight = Math.min(Math.max(0, vw - r * 2), Math.max(0, rawRight));
      const nextBottom = Math.min(Math.max(0, vh - r * 2), Math.max(0, rawBottom));
      setWindowPos({ x: nextRight, y: nextBottom });
    } else {
      props.onDrag?.("move");
    }
  }

  function handleOrbPointerCancel(e: PointerEvent): void {
    if (dragPointerId !== e.pointerId) return;
    abortActiveDrag(true);
  }

  function handleOrbLostPointerCapture(e: PointerEvent): void {
    if (dragPointerId !== e.pointerId) return;
    abortActiveDrag(true);
  }

  function handleOrbPointerUp(e: PointerEvent): void {
    if (dragPointerId !== e.pointerId) return;
    const wasMoved = dragMoved;
    abortActiveDrag(false);
    if (wasMoved) {
      props.onDrag?.("end");
      return;
    }
    setSuppressHoverUntilLeave(false);
    // Single tap on the floating bot: if reply bubble is open, open chat; otherwise toggle arc/chat
    const bot = currentBot();
    if (!bot) return;
    if (activePanel() === "drop-compose") {
      dropTextareaRef?.focus();
      return;
    }
    if (activePanel() !== null) {
      playCompanionCue("drawer-close", { subtle: true });
      setActivePanel(null);
    } else {
      const opening = !hovered();
      setHovered(opening);
      playCompanionCue(opening ? "orbital-bloom" : "drawer-close", { subtle: true });
    }
  }

  const dropTargetBot = createMemo<StarBotCompanionInfo | null>(() => {
    const id = dropTargetBotId();
    return props.bots.find((b) => b.agent.id === id) ?? currentBot();
  });

  function clearStagedDropsLocal(discardServerDrafts: boolean): void {
    const items = stagedDrops();
    for (const item of items) {
      revokeThumbUrl(item.thumbUrl);
      if (discardServerDrafts) void props.onDiscardAttachment?.(item.draft.id);
    }
    setStagedDrops([]);
  }

  async function cancelDropCompose(): Promise<void> {
    if (dropVoiceActive() && props.voice.phase !== "idle") {
      props.voice.onCancel();
    }
    setDropVoiceActive(false);
    clearStagedDropsLocal(true);
    setDropPromptText("");
    setDropError(null);
    setDropStaging(false);
    setDropSending(false);
    setActivePanel(null);
    playCompanionCue("drawer-close", { subtle: true });
  }

  function removeStagedDrop(attachmentId: string): void {
    const target = stagedDrops().find((item) => item.draft.id === attachmentId);
    revokeThumbUrl(target?.thumbUrl ?? null);
    setStagedDrops((prev) => prev.filter((item) => item.draft.id !== attachmentId));
    void props.onDiscardAttachment?.(attachmentId);
    playCompanionCue("tap", { subtle: true });
  }

  function markDropThumbFailed(attachmentId: string): void {
    setStagedDrops((prev) =>
      prev.map((item) => {
        if (item.draft.id !== attachmentId || item.thumbUrl === null) return item;
        revokeThumbUrl(item.thumbUrl);
        return { ...item, thumbUrl: null };
      }),
    );
  }

  function handleFileDragEnter(event: DragEvent): void {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    fileDragDepth += 1;
    if (!fileDragOver()) {
      setFileDragOver(true);
      props.onFileDragOverChange?.(true);
    }
  }

  function handleFileDragOver(event: DragEvent): void {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    if (!fileDragOver()) {
      setFileDragOver(true);
      props.onFileDragOverChange?.(true);
    }
  }

  function handleFileDragLeave(event: DragEvent): void {
    if (!fileDragOver()) return;
    event.stopPropagation();
    fileDragDepth = Math.max(0, fileDragDepth - 1);
    if (fileDragDepth === 0 || event.relatedTarget === null) {
      fileDragDepth = 0;
      setFileDragOver(false);
      props.onFileDragOverChange?.(false);
    }
  }

  async function handleFilesDropped(event: DragEvent): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    fileDragDepth = 0;
    setFileDragOver(false);
    props.onFileDragOverChange?.(false);

    const bot = dropTargetBot() ?? currentBot();
    if (!bot) return;

    const dt = event.dataTransfer;
    const rawFiles = Array.from(dt?.files ?? []);
    const plainText = (dt?.getData("text/plain") || "").trim();
    if (rawFiles.length === 0 && !plainText) return;

    if (activePanel() !== "drop-compose") {
      setDropTargetBotId(bot.agent.id);
      setDropError(null);
      setActivePanel("drop-compose");
      playCompanionCue("drawer-open", { subtle: true });
    } else {
      playCompanionCue("tap", { subtle: true });
    }

    if (rawFiles.length === 0 && plainText) {
      setDropPromptText((prev) => (prev.trim() ? `${prev}\n${plainText}` : plainText));
      requestAnimationFrame(() => dropTextareaRef?.focus());
      return;
    }

    if (!props.onImportDroppedFiles) {
      setDropError("当前环境暂不支持文件导入");
      return;
    }

    const remainingSlots = Math.max(0, INPUT_LIMITS.attachments - stagedDrops().length);
    if (remainingSlots <= 0) {
      setDropError(`最多可同时添加 ${INPUT_LIMITS.attachments} 个文件`);
      return;
    }

    const candidates = rawFiles.slice(0, remainingSlots);
    const oversized = candidates.filter((f) => f.size > ATTACHMENT_LIMITS.fileBytes);
    const validFiles = candidates.filter((f) => f.size <= ATTACHMENT_LIMITS.fileBytes);
    if (oversized.length > 0) {
      setDropError(
        `已跳过超过 ${Math.round(ATTACHMENT_LIMITS.fileBytes / (1024 * 1024))}MB 的文件：${oversized[0]?.name ?? ""}`,
      );
    } else {
      setDropError(null);
    }
    if (validFiles.length === 0) return;

    setDropStaging(true);
    try {
      const payload: AttachmentDataInput[] = await Promise.all(
        validFiles.map(async (file) => ({
          name: file.name || "attachment",
          mimeType: file.type || "application/octet-stream",
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      );
      const imported = await props.onImportDroppedFiles(payload);
      const nextItems: StagedDropItem[] = await Promise.all(
        imported.map(async (draft, idx) => {
          const srcPayload = payload[idx];
          const isImg = fileCategoryOf(draft.name, draft.mimeType) === "image";
          const thumbUrl =
            isImg && srcPayload
              ? await createImageThumbDataUrl(srcPayload.bytes, draft.mimeType || srcPayload.mimeType, draft.name)
              : null;
          return {
            draft,
            thumbUrl,
          };
        }),
      );
      setStagedDrops((prev) => [...prev, ...nextItems]);
      requestAnimationFrame(() => dropTextareaRef?.focus());
    } catch (error) {
      setDropError(error instanceof Error ? error.message : "文件导入失败，请重试");
    } finally {
      setDropStaging(false);
    }
  }

  function handleDropVoiceToggle(): void {
    const bot = dropTargetBot();
    if (!bot) return;
    if (props.voice.phase === "recording") {
      playCompanionCue("tap", { subtle: true });
      props.voice.onSend();
      return;
    }
    if (props.voice.phase !== "idle") {
      props.voice.onCancel();
      setDropVoiceActive(false);
      return;
    }
    playCompanionCue("tap", { subtle: true });
    setDropError(null);
    setDropVoiceActive(true);
    const basePrompt = dropPromptText().trim();
    props.voice.onStart({
      seatKey: bot.agent.id,
      draft: () => "",
      setDraft: (val) => {
        const next = val.trim();
        if (!next) return;
        setDropPromptText(basePrompt ? `${basePrompt}\n${next}` : next);
      },
      send: (text) => {
        setDropVoiceActive(false);
        const trimmed = text.trim();
        if (trimmed) {
          setDropPromptText(basePrompt ? `${basePrompt}\n${trimmed}` : trimmed);
        }
        requestAnimationFrame(() => dropTextareaRef?.focus());
      },
      focus: () => dropTextareaRef?.focus(),
      showError: (msg) => {
        setDropVoiceActive(false);
        setDropError(msg);
      },
    });
  }

  async function handleSendDropCompose(): Promise<void> {
    if (dropSending() || dropStaging()) return;
    const bot = dropTargetBot();
    if (!bot) return;
    if (dropVoiceActive() && props.voice.phase !== "idle") {
      props.voice.onCancel();
      setDropVoiceActive(false);
    }
    const items = stagedDrops();
    const text = dropPromptText().trim();
    if (items.length === 0 && !text) return;

    setDropSending(true);
    setDropError(null);
    try {
      const drafts = items.map((item) => item.draft);
      const draftIds = drafts.map((d) => d.id);
      if (bot.agent.id !== currentBot()?.agent.id) {
        props.onSelectBot(bot.agent.id);
      }
      setWaitingReplyForBotId(bot.agent.id);
      setBaselineReplyId(bot.latestReplyId);
      setDismissedReplyKey(null);
      await props.onSendVoiceText(bot.agent.id, text, draftIds, drafts);
      playCompanionCue("message-send", { subtle: true });
      clearStagedDropsLocal(false);
      setDropPromptText("");
      setActivePanel(null);
      setHovered(false);
    } catch (error) {
      setWaitingReplyForBotId(null);
      setDropError(error instanceof Error ? error.message : "发送失败，请重试");
    } finally {
      setDropSending(false);
    }
  }

  function handleToggleVoice(): void {
    const bot = currentBot();
    if (!bot) return;
    setActivePanel(null);
    if (props.voice.phase === "recording") {
      // Stop recording -> auto transcribe & send directly to bot!
      playCompanionCue("message-send", { subtle: true });
      setWaitingReplyForBotId(bot.agent.id);
      setBaselineReplyId(bot.latestReplyId);
      setDismissedReplyKey(null);
      props.voice.onSend();
      return;
    }
    if (props.voice.phase !== "idle") {
      props.voice.onCancel();
      return;
    }
    playCompanionCue("tap", { subtle: true });
    setVoiceDraftText("");
    setVoiceError(null);
    const targetBotId = bot.agent.id;
    const baselineId = bot.latestReplyId;
    props.voice.onStart({
      seatKey: targetBotId,
      draft: () => voiceDraftText(),
      setDraft: (val) => setVoiceDraftText(val),
      send: (text) => {
        const trimmed = text.trim();
        if (!trimmed) return;
        setWaitingReplyForBotId(targetBotId);
        setBaselineReplyId(baselineId);
        setDismissedReplyKey(null);
        void props.onSendVoiceText(targetBotId, trimmed);
      },
      focus: () => {},
      showError: (msg) => {
        setWaitingReplyForBotId(null);
        clearTimeout(errorTimer);
        setVoiceError(msg);
        errorTimer = setTimeout(() => setVoiceError(null), 3_200);
      },
    });
  }

  function handleToggleVoiceMute(): void {
    const nextMuted = toggleCompanionVoiceMuted();
    if (!nextMuted) playCompanionCue("toggle-on", { subtle: true });
  }

  function handleArcClick(id: "bots" | "voice" | "models" | "usage" | "mute"): void {
    if (id === "voice") {
      handleToggleVoice();
      return;
    }
    if (id === "mute") {
      handleToggleVoiceMute();
      return;
    }
    playCompanionCue("drawer-open", { subtle: true });
    setActivePanel((prev) => (prev === id ? null : id));
  }

  return (
    <Show when={currentBot()}>
      {(bot) => {
        const usage = () => bot().usage;
        const contextPct = () =>
          usage().contextWindowTokens > 0
            ? Math.min(100, Math.round((usage().contextUsedTokens / usage().contextWindowTokens) * 100))
            : 0;

        return (
          <div
            class={`starbot-companion-stage${props.inWindow ? " is-in-window" : " is-screen-stage"}${draggingNow() ? " is-dragging" : ""}`}
            style={{
              ...(props.inWindow
                ? {
                    right: `${
                      isInteracting() && inWindowDockedEdge() === "right"
                        ? 0
                        : isInteracting() && inWindowDockedEdge() === "left"
                          ? window.innerWidth - botDiameter()
                          : windowPos().x
                    }px`,
                    bottom: `${
                      isInteracting() && inWindowDockedEdge() === "bottom"
                        ? 0
                        : isInteracting() && inWindowDockedEdge() === "top"
                          ? window.innerHeight - botDiameter()
                          : windowPos().y
                    }px`,
                  }
                : {}),
              "--bot-size": `${botDiameter()}px`,
              "--card-offset": `${sideCardOffset()}px`,
              "--card-shift-y": `${cardShiftY()}px`,
              "--bubble-shift-x": `${topBubbleShiftX()}px`,
            }}
          >
            <div
              class={`starbot-companion-anchor is-side-${expandLeft() ? "left" : "right"}${topBubbleBelow() ? " is-bubble-below" : ""}${isHalfHiddenResting() ? ` is-edge-half is-edge-${currentDockedEdge()}` : ""}`}
              style={
                props.inWindow
                  ? undefined
                  : {
                      left: `${effectiveAnchor().x}px`,
                      top: `${effectiveAnchor().y}px`,
                    }
              }
              onMouseEnter={enterHover}
              onMouseLeave={leaveHover}
            >
              {/* Invisible edge hover bridge so sliding out from a screen edge never drops pointer hover */}
              <Show when={isInteracting() && currentDockedEdge() !== null}>
                <span
                  class={`starbot-companion-edge-bridge is-bridge-${currentDockedEdge()}`}
                  data-companion-hit="true"
                  aria-hidden="true"
                />
              </Show>
              {/* 4 Circular Orbital Arc Action Buttons */}
              <div
                class={`starbot-companion-arc${arcVisible() ? " is-open" : ""}${activePanel() !== null ? " has-open-panel" : ""}`}
                data-companion-hit="true"
              >
                <For each={orbitalButtons()}>
                  {(btn) => {
                    const selected = () =>
                      (btn.id === "voice" && isRecording()) ||
                      (btn.id === "mute" && isCompanionVoiceMuted()) ||
                      (btn.id !== "voice" && btn.id !== "mute" && activePanel() === btn.id);
                    return (
                      <button
                        type="button"
                        data-companion-hit="true"
                        class={`starbot-arc-btn is-${btn.id}${selected() ? " is-active" : ""}${btn.id === "mute" && isCompanionVoiceMuted() ? " is-muted" : ""}`}
                        style={{
                          "--arc-x": `${btn.tx}px`,
                          "--arc-y": `${btn.ty}px`,
                          "--arc-delay": `${btn.delayMs}ms`,
                        }}
                        title={btn.label}
                        aria-label={btn.label}
                        onClick={() => handleArcClick(btn.id)}
                      >
                        <Show when={btn.id === "bots"}>
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            aria-hidden="true"
                          >
                            <path d="M16 3h5v5" />
                            <path d="M8 21H3v-5" />
                            <path d="M21 3l-7 7" />
                            <path d="M3 21l7-7" />
                          </svg>
                        </Show>
                        <Show when={btn.id === "voice"}>
                          <Mic aria-hidden="true" />
                        </Show>
                        <Show when={btn.id === "models"}>
                          <Sparkles aria-hidden="true" />
                        </Show>
                        <Show when={btn.id === "usage"}>
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            aria-hidden="true"
                          >
                            <path d="M12 20V10" />
                            <path d="M18 20V4" />
                            <path d="M6 20v-6" />
                          </svg>
                        </Show>
                        <Show when={btn.id === "mute"}>
                          <Show when={isCompanionVoiceMuted()} fallback={<Volume2 aria-hidden="true" />}>
                            <VolumeX aria-hidden="true" />
                          </Show>
                        </Show>
                        <span class="starbot-arc-tooltip">{btn.label}</span>
                      </button>
                    );
                  }}
                </For>
              </div>

              {/* Floating Sub-Panels: Switch Bot / Switch Model / Usage Telemetry */}
              <Show when={activePanel() === "bots"}>
                <div class="starbot-companion-card" data-companion-hit="true">
                  <div class="starbot-companion-card-head">
                    <span>切换悬浮星友</span>
                    <button
                      type="button"
                      class="starbot-companion-card-close"
                      onClick={() => setActivePanel(null)}
                      aria-label="关闭"
                    >
                      <X />
                    </button>
                  </div>
                  <div class="starbot-companion-list">
                    <For each={props.bots}>
                      {(item) => {
                        const isCur = () => item.agent.id === bot().agent.id;
                        return (
                          <button
                            type="button"
                            class={`starbot-companion-row${isCur() ? " is-current" : ""}`}
                            onClick={() => {
                              playCompanionCue("tab-switch", { subtle: true });
                              props.onSelectBot(item.agent.id);
                              setActivePanel(null);
                            }}
                          >
                            <span class="starbot-companion-row-avatar">
                              <AgentAvatar agent={item.agent} motion="hover" mood={item.mood} />
                            </span>
                            <span class="starbot-companion-row-meta">
                              <strong>{item.agent.name}</strong>
                              <small>{item.modelLabel}</small>
                            </span>
                            <Show when={isCur()}>
                              <span class="starbot-companion-row-check">
                                <Check />
                              </span>
                            </Show>
                          </button>
                        );
                      }}
                    </For>
                  </div>
                </div>
              </Show>

              <Show when={activePanel() === "models"}>
                <div class="starbot-companion-card is-models" data-companion-hit="true">
                  <div class="starbot-companion-card-head">
                    <span>切换模型 · {bot().agent.name}</span>
                    <button
                      type="button"
                      class="starbot-companion-card-close"
                      onClick={() => setActivePanel(null)}
                      aria-label="关闭"
                    >
                      <X />
                    </button>
                  </div>
                  {/* Step 1: Filter by provider access mode (Local vs API) */}
                  <div class="starbot-model-source-tabs" role="tablist" aria-label="模型接入方式">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={modelSourceTab() === "local"}
                      class={`starbot-model-source-tab${modelSourceTab() === "local" ? " is-active" : ""}`}
                      onClick={() => {
                        playCompanionCue("tab-switch", { subtle: true });
                        setModelSourceTab("local");
                        setSelectedProviderLabel(groupedBySource().local[0]?.key ?? null);
                      }}
                    >
                      <span>本机模型</span>
                      <small>{groupedBySource().local.length}</small>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={modelSourceTab() === "api"}
                      class={`starbot-model-source-tab${modelSourceTab() === "api" ? " is-active" : ""}`}
                      onClick={() => {
                        playCompanionCue("tab-switch", { subtle: true });
                        setModelSourceTab("api");
                        setSelectedProviderLabel(groupedBySource().api[0]?.key ?? null);
                      }}
                    >
                      <span>API 模型</span>
                      <small>{groupedBySource().api.length}</small>
                    </button>
                  </div>
                  {/* Step 2: Select specific provider chip within chosen category */}
                  <Show when={visibleProviderGroups().length > 0}>
                    <div class="starbot-provider-chips" role="listbox" aria-label="服务商筛选">
                      <For each={visibleProviderGroups()}>
                        {(group) => {
                          const isSelected = () => activeProviderGroup()?.key === group.key;
                          const hasBotModel = () =>
                            group.items.some((i) => i.provider === bot().provider && i.model === bot().model);
                          return (
                            <button
                              type="button"
                              class={`starbot-provider-chip${isSelected() ? " is-active" : ""}${hasBotModel() ? " has-current" : ""}`}
                              onClick={() => {
                                playCompanionCue("tap", { subtle: true });
                                setSelectedProviderLabel(group.key);
                              }}
                            >
                              {group.providerLabel}
                            </button>
                          );
                        }}
                      </For>
                    </div>
                  </Show>
                  {/* Step 3: Clean focused model list for selected provider */}
                  <div class="starbot-companion-list">
                    <Show
                      when={activeProviderGroup()}
                      fallback={
                        <div class="starbot-companion-empty">
                          {modelSourceTab() === "api"
                            ? "暂未接入 API 模型，可在「设置 → 模型中心」添加"
                            : "暂未扫描到可用本机模型"}
                        </div>
                      }
                    >
                      {(group) => (
                        <div class="starbot-model-group-items">
                          <For each={group().items}>
                            {(choice) => {
                              const isCur = () => choice.provider === bot().provider && choice.model === bot().model;
                              return (
                                <button
                                  type="button"
                                  class={`starbot-companion-row is-model-row${isCur() ? " is-current" : ""}`}
                                  onClick={() => {
                                    playCompanionCue("tab-switch", { subtle: true });
                                    props.onSwitchModel(bot().agent.id, choice.provider, choice.model);
                                    setActivePanel(null);
                                  }}
                                >
                                  <span class="starbot-companion-row-meta">
                                    <strong>{choice.label}</strong>
                                  </span>
                                  <Show when={isCur()}>
                                    <span class="starbot-companion-row-check">
                                      <Check />
                                    </span>
                                  </Show>
                                </button>
                              );
                            }}
                          </For>
                        </div>
                      )}
                    </Show>
                  </div>
                </div>
              </Show>

              <Show when={activePanel() === "usage"}>
                <div class="starbot-companion-card is-usage" data-companion-hit="true">
                  <div class="starbot-companion-card-head">
                    <span>用量看板 · {bot().agent.name}</span>
                    <button
                      type="button"
                      class="starbot-companion-card-close"
                      onClick={() => setActivePanel(null)}
                      aria-label="关闭"
                    >
                      <X />
                    </button>
                  </div>
                  <div class="starbot-usage-section">
                    <div class="starbot-usage-row-top">
                      <span>对话上下文用量</span>
                      <strong>{contextPct()}%</strong>
                    </div>
                    <div class="starbot-usage-bar">
                      <i style={{ width: `${Math.max(3, contextPct())}%` }} />
                    </div>
                    <div class="starbot-usage-sub">
                      <span>
                        {formatCompactTokens(usage().contextUsedTokens)} /{" "}
                        {formatCompactTokens(usage().contextWindowTokens)} tokens
                        {usage().contextEstimated ? " (预估)" : ""}
                      </span>
                      <span>{usage().messageCount} 条消息</span>
                    </div>
                  </div>
                  <div class="starbot-usage-section">
                    <div class="starbot-usage-row-top">
                      <span>模型用量</span>
                      <strong>{bot().modelLabel}</strong>
                    </div>
                    <Show
                      when={usage().quotaPercentUsed !== null}
                      fallback={
                        <div class="starbot-usage-sub">
                          <span>本会话共 {usage().turnCount} 轮回复</span>
                          <span>额度正常</span>
                        </div>
                      }
                    >
                      {(pct) => (
                        <>
                          <div class="starbot-usage-bar is-quota">
                            <i style={{ width: `${Math.max(3, Math.min(100, Math.round(pct())))}%` }} />
                          </div>
                          <div class="starbot-usage-sub">
                            <span>窗口配额已用 {Math.round(pct())}%</span>
                            <span>{usage().turnCount} 轮回复</span>
                          </div>
                        </>
                      )}
                    </Show>
                  </div>
                </div>
              </Show>

              {/* Right-Click Quick Context Menu (Scale & Hide) */}
              <Show when={activePanel() === "context"}>
                <div class="starbot-companion-card is-context" data-companion-hit="true">
                  <div class="starbot-companion-card-head">
                    <span>星友快捷菜单</span>
                    <button
                      type="button"
                      class="starbot-companion-card-close"
                      onClick={() => setActivePanel(null)}
                      aria-label="关闭"
                    >
                      <X />
                    </button>
                  </div>
                  <div class="starbot-context-scale">
                    <div class="starbot-context-scale-head">
                      <span>大小比例</span>
                      <strong>{localSizePercent()}%</strong>
                    </div>
                    <input
                      type="range"
                      class="starbot-context-slider"
                      min={70}
                      max={140}
                      step={5}
                      value={localSizePercent()}
                      aria-label="调整悬浮星友大小比例"
                      onInput={(e) => {
                        applySizePercent(Number(e.currentTarget.value));
                      }}
                    />
                    <div class="starbot-context-presets">
                      {(
                        [
                          { label: "小", pct: 75 },
                          { label: "标准", pct: 100 },
                          { label: "大", pct: 130 },
                        ] as const
                      ).map((preset) => (
                        <button
                          type="button"
                          class={`starbot-context-preset${Math.abs(localSizePercent() - preset.pct) <= 3 ? " is-active" : ""}`}
                          onClick={() => {
                            playCompanionCue("tap", { subtle: true });
                            applySizePercent(preset.pct);
                          }}
                        >
                          {preset.label} {preset.pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                  <div class="starbot-context-actions">
                    <button
                      type="button"
                      class={`starbot-context-action is-voice-toggle${isCompanionVoiceMuted() ? " is-muted" : ""}`}
                      onClick={() => {
                        handleToggleVoiceMute();
                      }}
                    >
                      <Show when={isCompanionVoiceMuted()} fallback={<Volume2 aria-hidden="true" />}>
                        <VolumeX aria-hidden="true" />
                      </Show>
                      <span>{isCompanionVoiceMuted() ? "语音播报：已关闭（点击开启）" : "关闭语音播报"}</span>
                    </button>
                    <button
                      type="button"
                      class="starbot-context-action"
                      onClick={() => {
                        playCompanionCue("tab-switch", { subtle: true });
                        setActivePanel(null);
                        props.onStarBotChat(bot().agent.id);
                      }}
                    >
                      打开当前对话
                    </button>
                    <Show when={props.onHide}>
                      <button
                        type="button"
                        class="starbot-context-action is-danger"
                        onClick={() => {
                          setActivePanel(null);
                          setHovered(false);
                          playCompanionCue("drawer-close", { subtle: true });
                          props.onHide?.();
                        }}
                      >
                        隐藏悬浮星友
                      </button>
                    </Show>
                  </div>
                </div>
              </Show>

              {/* Drop-to-Confirm File & Prompt Composer Popup */}
              <Show when={activePanel() === "drop-compose"}>
                <div
                  class={`starbot-companion-card is-drop-compose${fileDragOver() ? " is-drag-over" : ""}`}
                  data-companion-hit="true"
                  onDragEnter={handleFileDragEnter}
                  onDragOver={handleFileDragOver}
                  onDragLeave={handleFileDragLeave}
                  onDrop={(e) => void handleFilesDropped(e)}
                >
                  <div class="starbot-companion-card-head">
                    <span class="starbot-drop-head-title">
                      投喂给 · {dropTargetBot()?.agent.name ?? bot().agent.name}
                    </span>
                    <button
                      type="button"
                      class="starbot-companion-card-close"
                      onClick={() => void cancelDropCompose()}
                      aria-label="关闭"
                    >
                      <X />
                    </button>
                  </div>

                  {/* Quick target bot chips when multiple bots exist */}
                  <Show when={props.bots.length > 1}>
                    <div class="starbot-drop-bot-chips" role="listbox" aria-label="选择接收星友">
                      <For each={props.bots}>
                        {(item) => {
                          const selected = () => (dropTargetBot()?.agent.id ?? bot().agent.id) === item.agent.id;
                          return (
                            <button
                              type="button"
                              class={`starbot-drop-bot-chip${selected() ? " is-active" : ""}`}
                              onClick={() => {
                                playCompanionCue("tap", { subtle: true });
                                setDropTargetBotId(item.agent.id);
                              }}
                            >
                              {item.agent.name}
                            </button>
                          );
                        }}
                      </For>
                    </div>
                  </Show>

                  {/* Staged dropped files / images / audio / video */}
                  <div class="starbot-drop-files">
                    <For each={stagedDrops()}>
                      {(item) => {
                        const cat = fileCategoryOf(item.draft.name, item.draft.mimeType);
                        return (
                          <div class="starbot-drop-file-row" title={item.draft.name}>
                            <span class={`starbot-drop-file-thumb is-${cat}${item.thumbUrl ? " has-preview" : ""}`}>
                              <Show
                                when={item.thumbUrl}
                                fallback={
                                  <Show
                                    when={cat === "image"}
                                    fallback={
                                      <Show
                                        when={cat === "video"}
                                        fallback={
                                          <Show when={cat === "audio"} fallback={<FileText />}>
                                            <Mic />
                                          </Show>
                                        }
                                      >
                                        <Film />
                                      </Show>
                                    }
                                  >
                                    <ImageIcon />
                                  </Show>
                                }
                              >
                                {(url) => (
                                  <img
                                    src={url()}
                                    alt=""
                                    draggable={false}
                                    onError={() => markDropThumbFailed(item.draft.id)}
                                  />
                                )}
                              </Show>
                            </span>
                            <span class="starbot-drop-file-meta">
                              <strong>{item.draft.name}</strong>
                              <small>
                                {cat === "image"
                                  ? "图片"
                                  : cat === "video"
                                    ? "视频"
                                    : cat === "audio"
                                      ? "音频"
                                      : "文件"}{" "}
                                · {formatFileSize(item.draft.size)}
                              </small>
                            </span>
                            <button
                              type="button"
                              class="starbot-drop-file-remove"
                              aria-label="移除文件"
                              onClick={() => removeStagedDrop(item.draft.id)}
                            >
                              <X />
                            </button>
                          </div>
                        );
                      }}
                    </For>
                    <Show when={dropStaging()}>
                      <div class="starbot-drop-staging-row">
                        <span class="starbot-thinking-dots" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                        <span>正在导入文件…</span>
                      </div>
                    </Show>
                  </div>

                  {/* Prompt input textarea (type OR voice transcribe) */}
                  <textarea
                    ref={dropTextareaRef}
                    class="starbot-drop-textarea"
                    rows={3}
                    value={dropPromptText()}
                    placeholder="输入要求，或点语音转写…"
                    onInput={(e) => setDropPromptText(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
                        e.preventDefault();
                        void handleSendDropCompose();
                      }
                    }}
                  />

                  {/* Live voice recording / transcription feedback */}
                  <Show when={dropVoiceActive() && isRecording()}>
                    <div class="starbot-drop-voice-live">
                      <span class="starbot-companion-rec-dot" />
                      <span>
                        {props.voice.phase === "transcribing"
                          ? "正在转写文字…"
                          : props.voice.liveText || `录音中 ${formatTimer(props.voice.elapsedSeconds)}…`}
                      </span>
                    </div>
                  </Show>

                  <Show when={dropError()}>{(msg) => <div class="starbot-drop-error">{msg()}</div>}</Show>

                  {/* Footer: Voice Transcribe + Cancel + Send */}
                  <div class="starbot-drop-footer">
                    <button
                      type="button"
                      class={`starbot-drop-voice-btn${dropVoiceActive() && isRecording() ? " is-recording" : ""}`}
                      onClick={handleDropVoiceToggle}
                      disabled={dropSending()}
                      title={dropVoiceActive() && isRecording() ? "点击停止并转写到输入框" : "按一下开始录音并转写"}
                    >
                      <Mic />
                      <span>
                        {dropVoiceActive() && props.voice.phase === "transcribing"
                          ? "转写中…"
                          : dropVoiceActive() && isRecording()
                            ? `停止 ${formatTimer(props.voice.elapsedSeconds)}`
                            : "语音转写"}
                      </span>
                    </button>
                    <div class="starbot-drop-footer-right">
                      <button
                        type="button"
                        class="starbot-drop-cancel-btn"
                        disabled={dropSending()}
                        onClick={() => void cancelDropCompose()}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        class="starbot-drop-send-btn"
                        disabled={
                          dropStaging() || dropSending() || (stagedDrops().length === 0 && !dropPromptText().trim())
                        }
                        onClick={() => void handleSendDropCompose()}
                      >
                        <Send />
                        <span>{dropSending() ? "发送中…" : "发送"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </Show>

              {/* Magnetic Drop Hint Pill while dragging files over the floating bot */}
              <Show when={fileDragOver() && activePanel() !== "drop-compose"}>
                <div class="starbot-companion-drop-pill" data-companion-hit="true">
                  <Sparkles />
                  <span>松手投喂给 {bot().agent.name}</span>
                </div>
              </Show>

              {/* Live Recording Status Pill right above floating bot */}
              <Show when={isRecording() && activePanel() === null}>
                <button
                  type="button"
                  data-companion-hit="true"
                  class="starbot-companion-rec-pill"
                  onClick={handleToggleVoice}
                  title="点击结束录音并自动发送"
                >
                  <span class="starbot-companion-rec-dot" />
                  <span class="starbot-companion-rec-copy">
                    <strong>
                      {props.voice.phase === "transcribing"
                        ? "正在转文字发送…"
                        : `录音中 ${formatTimer(props.voice.elapsedSeconds)} · 点击发送`}
                    </strong>
                    <Show when={props.voice.liveText}>
                      <small>{props.voice.liveText}</small>
                    </Show>
                  </span>
                </button>
              </Show>

              {/* Top-Centered Thinking Pill (brief 2.6s peek when thinking begins, then pure thinking animation) */}
              <Show
                when={
                  !isRecording() &&
                  activePanel() === null &&
                  isThinking() &&
                  thinkingPillVisible() &&
                  shownReply()?.agentId !== bot().agent.id
                }
              >
                <div
                  role="button"
                  tabIndex={0}
                  class="starbot-companion-thinking-pill"
                  data-companion-hit="true"
                  title="点击查看实时对话进度"
                  onClick={() => {
                    playCompanionCue("tab-switch", { subtle: true });
                    props.onStarBotChat(bot().agent.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      props.onStarBotChat(bot().agent.id);
                    }
                  }}
                >
                  <span class="starbot-thinking-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>{bot().agent.name} 正在思考…</span>
                </div>
              </Show>

              {/* Top-Centered Completion & Reply Preview Bubble (Click to jump straight into chat!) */}
              <Show
                when={
                  !isRecording() &&
                  activePanel() === null &&
                  (shownReply()?.agentId === bot().agent.id ? shownReply() : null)
                }
              >
                {(reply) => (
                  <div
                    role="button"
                    tabIndex={0}
                    data-companion-hit="true"
                    class={`starbot-companion-reply-bubble${reply().completedNotice && !reply().streaming ? " is-completed-notice" : ""}`}
                    onMouseEnter={() => {
                      setReplyBubbleHovered(true);
                      clearTimeout(replyAutoDismissTimer);
                    }}
                    onMouseLeave={() => {
                      setReplyBubbleHovered(false);
                      if (!reply().streaming) scheduleReplyAutoDismiss();
                    }}
                    onClick={() => {
                      playCompanionCue("tab-switch", { subtle: true });
                      if (reply().replyId) {
                        setDismissedReplyKey(`${reply().agentId}:${reply().replyId}`);
                      }
                      setShownReply(null);
                      props.onStarBotChat(reply().agentId);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setShownReply(null);
                        props.onStarBotChat(reply().agentId);
                      }
                    }}
                  >
                    <div class="starbot-companion-reply-head">
                      <span class="starbot-companion-reply-author">
                        <Show
                          when={reply().completedNotice && !reply().streaming}
                          fallback={
                            <>
                              {reply().agentName}
                              <Show when={reply().streaming}>
                                <em> · 输出中…</em>
                              </Show>
                            </>
                          }
                        >
                          <span class="starbot-reply-done-badge" aria-hidden="true">
                            ✦
                          </span>
                          <span>思考已完成，已发送到对话</span>
                        </Show>
                      </span>
                      <div class="starbot-companion-reply-head-actions">
                        <button
                          type="button"
                          class={`starbot-companion-reply-dismiss${isCompanionVoiceMuted() ? " is-muted" : ""}`}
                          title={isCompanionVoiceMuted() ? "语音播报已关闭 · 点击开启" : "关闭语音播报"}
                          aria-label={isCompanionVoiceMuted() ? "开启语音播报" : "关闭语音播报"}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleVoiceMute();
                          }}
                        >
                          <Show when={isCompanionVoiceMuted()} fallback={<Volume2 aria-hidden="true" />}>
                            <VolumeX aria-hidden="true" />
                          </Show>
                        </button>
                        <button
                          type="button"
                          class="starbot-companion-reply-dismiss"
                          aria-label="收起提示"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (reply().replyId) {
                              setDismissedReplyKey(`${reply().agentId}:${reply().replyId}`);
                            }
                            setWaitingReplyForBotId(null);
                            setShownReply(null);
                          }}
                        >
                          <X />
                        </button>
                      </div>
                    </div>
                    <p class="starbot-companion-reply-body">{reply().text}</p>
                    <div class="starbot-companion-reply-foot">
                      <span>{reply().agentName}</span>
                      <span>点击查看完整对话 ↗</span>
                    </div>
                  </div>
                )}
              </Show>

              {/* Error Toast if voice fails */}
              <Show when={voiceError() && !isRecording()}>
                {(err) => (
                  <div class="starbot-companion-error-pill" data-companion-hit="true">
                    {err()}
                  </div>
                )}
              </Show>

              {/* Single Floating Bot Avatar Character */}
              <div
                data-companion-hit="true"
                draggable={false}
                class={`starbot-companion-orb${isRecording() ? " is-recording" : ""}${isThinking() ? " is-thinking" : ""}${!isThinking() && celebratePhase() !== null ? " is-completed" : ""}${fileDragOver() ? " is-drop-target" : ""}`}
                onDragStart={(e) => e.preventDefault()}
                onPointerDown={handleOrbPointerDown}
                onPointerMove={handleOrbPointerMove}
                onPointerUp={handleOrbPointerUp}
                onPointerCancel={handleOrbPointerCancel}
                onLostPointerCapture={handleOrbLostPointerCapture}
                onDragEnter={handleFileDragEnter}
                onDragOver={handleFileDragOver}
                onDragLeave={handleFileDragLeave}
                onDrop={(e) => void handleFilesDropped(e)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  playCompanionCue("drawer-open", { subtle: true });
                  setActivePanel((prev) => (prev === "context" ? null : "context"));
                }}
                title={
                  isHalfHiddenResting()
                    ? `${bot().agent.name}（半隐藏贴边 · 靠近展开，可拖入文件，右键调大小或隐藏）`
                    : `${bot().agent.name}（拖入文件即可确认发送 · 按住全屏拖动，右键调大小或隐藏）`
                }
              >
                <span class="starbot-companion-aura" aria-hidden="true" />
                <span class="starbot-companion-avatar">
                  <AgentAvatar
                    agent={bot().agent}
                    motion="hover"
                    followPointer
                    mood={isThinking() ? "working" : celebratePhase() !== null ? "responded" : bot().mood}
                    cuteEmote={
                      (fileDragOver()
                        ? "curious-peek"
                        : isRecording()
                          ? "music-groove"
                          : dragDizzy()
                            ? "dizzy-swirl"
                            : isThinking()
                              ? "curious-peek"
                              : celebratePhase() === "burst"
                                ? "combo-hearts"
                                : celebratePhase() === "starry"
                                  ? "starry-eyes"
                                  : null) satisfies ZodiacCuteEmote | null
                    }
                  />
                </span>
              </div>
            </div>
          </div>
        );
      }}
    </Show>
  );
}
