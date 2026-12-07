import { resizeImage, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getImageDimensions } from "@earendil-works/pi-tui";

function setting(name: string, fallback: number): number {
 const value = process.env[name];
 if (value === undefined || !/^\d+$/.test(value)) return fallback;
 const parsed = Number(value);
 return Number.isSafeInteger(parsed) ? parsed : fallback;
}

/** Tool-result policy is independent of quiet rendering and also runs in children.
 * Pi's existing Photon worker owns decoding, aspect ratio, PNG/JPEG selection and
 * cleanup. No additional backend, file cache or session entries are needed.
 */
export default function images(pi: ExtensionAPI): void {
 pi.on("tool_result", async event => {
  const maxSide = setting("QS_IMAGE_MAX_SIDE", 1280);
  if (maxSide === 0) return;
  const content: typeof event.content = [];
  let changed = false;
  for (const block of event.content) {
   if (block.type !== "image") { content.push(block); continue; }
   try {
    const dims = getImageDimensions(block.data, block.mimeType);
    if (dims && Math.max(dims.widthPx, dims.heightPx) <= maxSide) { content.push(block); continue; }
    const resized = await resizeImage(Buffer.from(block.data, "base64"), block.mimeType, {
     maxWidth: maxSide, maxHeight: maxSide, jpegQuality: 80,
     // This policy changes dimensions, not the host's separate payload budget.
     maxBytes: Number.POSITIVE_INFINITY,
    });
    if (resized?.wasResized) {
     content.push({ ...block, data: resized.data, mimeType: resized.mimeType }, {
      type: "text", text: `(image resized from ${resized.originalWidth}×${resized.originalHeight} to ${resized.width}×${resized.height})`,
     });
     changed = true;
     continue;
    }
   } catch { /* Unavailable codecs, corrupt input and backend errors pass through. */ }
   content.push(block);
  }
  if (changed) return { content };
 });

 if (process.env.GENTLE_PI_AGENTS_CHILD === "1") return;
 pi.on("context", event => {
  const keepTurns = setting("QS_IMAGE_KEEP_TURNS", 3);
  if (keepTurns === 0) return;
  let remaining = keepTurns;
  let cutoff = 0;
  for (let i = event.messages.length - 1; i >= 0; i--) {
   if (event.messages[i].role === "user" && --remaining === 0) { cutoff = i; break; }
  }
  if (cutoff === 0) return;
  const sources = new Map<string, string>();
  let changed = false;
  const messages = event.messages.map((message, index) => {
   if (message.role === "assistant") {
    for (const block of message.content) {
     if (block.type !== "toolCall") continue;
     const args = block.arguments;
     const source = args.path ?? args.file_path ?? args.file ?? args.url;
     sources.set(block.id, typeof source === "string" ? source : block.name);
    }
   }
   if (index >= cutoff || !("content" in message) || !Array.isArray(message.content)) return message;
   const source = message.role === "toolResult" ? sources.get(message.toolCallId) ?? message.toolName : message.role === "user" ? "user attachment" : message.role;
   let replaced = false;
   const content = message.content.map(block => {
    if (block.type !== "image") return block;
    let size = "unknown dimensions";
    try {
     const dims = getImageDimensions(block.data, block.mimeType);
     if (dims) size = `${dims.widthPx}×${dims.heightPx}`;
    } catch { /* Unknown formats still get a recoverable source placeholder. */ }
    replaced = true;
    return { type: "text" as const, text: `[image omitted from context: ${source} ${size} — re-read the file to see it again]` };
   });
   if (!replaced) return message;
   changed = true;
   // Preserve the discriminated message union; only image blocks became text.
   return { ...message, content } as typeof message;
  });
  if (changed) return { messages };
 });
}
