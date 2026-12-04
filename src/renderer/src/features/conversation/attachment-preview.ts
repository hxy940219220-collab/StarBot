import { attachmentMimeTypeForName } from "@starbot/contracts/attachment-files";
import { type AttachmentSummary, type FilePreview, filePreviewKindForFile } from "@starbot/contracts/ipc";
import { sourceText } from "@starbot/i18n/source";
import { currentText } from "@starbot/ui/text";

const URL_PREVIEW_KINDS = new Set<FilePreview["previewKind"]>(["image", "pdf", "audio", "video"]);

const attachmentUnavailable = () => sourceText("error.attachment.unavailable");

const LOCAL_ATTACHMENT_URL = /^starbot-attachment:/u;

const REMOTE_ATTACHMENT_PROTOCOL = "starbot-remote-attachment:";

const LEGACY_ATTACHMENT_SCHEME = /^openbot-(attachment|remote-attachment):/iu;

export function normalizeAttachmentUrl(url: string): string {
  return url.replace(LEGACY_ATTACHMENT_SCHEME, "starbot-$1:");
}

export function remoteAttachmentUrlWith(url: string, flag: "preview" | "open"): string {
  const normalized = normalizeAttachmentUrl(url);
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== REMOTE_ATTACHMENT_PROTOCOL) return normalized;
    parsed.searchParams.set(flag, "1");
    return parsed.toString();
  } catch {
    return normalized;
  }
}

export function openedAttachmentUrl(url: string | null | undefined): string | null {
  return url ? remoteAttachmentUrlWith(url, "open") : null;
}

export async function attachmentFilePreview(attachment: AttachmentSummary): Promise<FilePreview> {
  const mimeType = attachment.mimeType || attachmentMimeTypeForName(attachment.name);
  const previewKind = filePreviewKindForFile(attachment.name, mimeType);
  const base = { name: attachment.name, size: attachment.size, mimeType };
  const previewUrl = attachment.previewUrl ? normalizeAttachmentUrl(attachment.previewUrl) : null;
  if (previewKind === "none" || !previewUrl) return { ...base, previewKind: "none", bytes: null };
  if (URL_PREVIEW_KINDS.has(previewKind)) {
    if (LOCAL_ATTACHMENT_URL.test(previewUrl)) await assertAttachmentAvailable(previewUrl);
    return { ...base, previewKind, bytes: null };
  }
  const response = await fetch(remoteAttachmentUrlWith(previewUrl, "open"));
  if (response.status === 404) throw new Error(attachmentUnavailable());
  if (!response.ok) throw new Error(currentText().t("attachment.previewUnavailable"));
  return { ...base, previewKind, bytes: new Uint8Array(await response.arrayBuffer()) };
}

async function assertAttachmentAvailable(url: string): Promise<void> {
  const response = await fetch(url).catch(() => null);
  void response?.body?.cancel();
  if (response?.status === 404) throw new Error(attachmentUnavailable());
}
