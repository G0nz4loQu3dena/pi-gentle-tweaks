import assert from "node:assert/strict";
import test from "node:test";
import { deflateSync } from "node:zlib";
import { getImageDimensions } from "@earendil-works/pi-tui";
import { createReadToolDefinition, SessionManager } from "@earendil-works/pi-coding-agent";
import images from "../extensions/qs-images.ts";

// Generate valid PNG fixtures without disk state or another dependency.
function png(width: number, height: number, noise = false) {
 const chunk = (name: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(name), data]);
  let crc = 0xffffffff;
  for (const byte of body) { crc ^= byte; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  const header = Buffer.alloc(4); header.writeUInt32BE(data.length);
  const tail = Buffer.alloc(4); tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([header, body, tail]);
 };
 const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
 const rows = Buffer.alloc((width * 3 + 1) * height);
 let seed = 7;
 for (let y = 0; y < height; y++) for (let x = 1; x <= width * 3; x++) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  rows[y * (width * 3 + 1) + x] = noise ? seed >>> 24 : 120;
 }
 return { type: "image", data: Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]).toString("base64"), mimeType: "image/png" };
}
function harness(t: any, env: Record<string, string> = {}) {
 for (const key of ["GENTLE_PI_AGENTS_CHILD", "QS_IMAGE_MAX_SIDE", "QS_IMAGE_KEEP_TURNS"]) {
  const old = process.env[key]; delete process.env[key];
  t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
 }
 Object.assign(process.env, env);
 const hooks = new Map<string, Function>();
 images({ on: (name: string, fn: Function) => hooks.set(name, fn) } as any);
 return { hooks, result: async (content: any[], toolName = "read") => (await hooks.get("tool_result")!({ content, toolName, input: { path: "slide.png" } }, {}))?.content ?? content,
 context: async (messages: any[]) => (await hooks.get("context")?.({ messages }, {}))?.messages ?? messages };
}
function history(image: any) {
 return Array.from({length: 12}, (_, i) => [
  { role: "user", content: [{type: "text", text: `turn ${i}`}], timestamp: i },
  { role: "assistant", content: [{type: "toolCall", id: `c${i}`, name: "read", arguments: {path: `slide-${i}.png`}}] },
  { role: "toolResult", toolCallId: `c${i}`, toolName: "read", content: [image], details: {}, isError: false },
 ]).flat();
}
for (const noise of [false, true]) test(`large PNG resizes and selects correct MIME (noise=${noise})`, async t => {
 const h = harness(t); const original = png(2000,1129,noise); const content = [original];
 const result = await h.result(content);
 assert.ok(result[0].data !== original.data, "large image bytes must change");
 assert.deepEqual(getImageDimensions(result[0].data,result[0].mimeType), {widthPx:1280,heightPx:723});
 assert.equal(result[0].mimeType, noise ? "image/jpeg" : "image/png");
 assert.equal(result[1].text, "(image resized from 2000×1129 to 1280×723)");
 assert.equal(content[0],original);
});
test("small images, corrupt images and ordinary tool text pass through", async t => {
 const h = harness(t);
 for (const content of [[png(100,50)], [{type:"image",data:"broken",mimeType:"image/png"}], [{type:"text",text:"unchanged"}]]) assert.equal(await h.result(content),content);
});
test("prune keeps exactly last three user turns; input/session entries unchanged", async t => {
 const h = harness(t); const messages = history(png(2000,1129)); const snapshot = JSON.stringify(messages);
 const session = SessionManager.inMemory("/image-test");
 for (const message of messages) session.appendMessage(message as Parameters<typeof session.appendMessage>[0]);
 const entriesBefore = JSON.stringify(session.getEntries());
 const result = await h.context(session.buildSessionContext().messages);
 assert.equal(JSON.stringify(session.getEntries()), entriesBefore);
 for (let i=0;i<12;i++) assert.deepEqual(result[i*3+2].content[0], i<9 ? {type:"text",text:`[image omitted from context: slide-${i}.png 2000×1129 — re-read the file to see it again]`} : messages[i*3+2].content[0]);
 assert.equal(JSON.stringify(messages),snapshot);
 const imageTokens = (w:number,h:number) => w*h/750;
 assert.equal(imageTokens(2000,1129),3010.6666666666665);
 console.log(JSON.stringify({slideBefore:imageTokens(2000,1129),slideAfter:imageTokens(1280,723),historyBefore:12*imageTokens(2000,1129),pruneOnlyAfter:3*imageTokens(2000,1129),resizeAndPruneAfter:3*imageTokens(1280,723)}));
});
test("off switches preserve images and history", async t => {
 const h=harness(t,{QS_IMAGE_MAX_SIDE:"0",QS_IMAGE_KEEP_TURNS:"0"}); const content=[png(2000,1129)]; const messages=history(content[0]);
 assert.equal(await h.result(content),content); assert.equal(await h.context(messages),messages);
});
test("child sessions resize other tool results but never prune", async t => {
 const h=harness(t,{GENTLE_PI_AGENTS_CHILD:"1"}); const image=png(2000,1129); const messages=history(image);
 assert.deepEqual(getImageDimensions((await h.result([image],"screenshot"))[0].data,"image/png"),{widthPx:1280,heightPx:723});
 assert.equal(await h.context(messages),messages);
});
test("native read result reaches the resize hook without changing read text/details", async t => {
 const h=harness(t); const image=png(2000,1129);
 const read=createReadToolDefinition("/image-test", {operations: {
  access: async () => {}, readFile: async () => Buffer.from(image.data,"base64"), detectImageMimeType: async () => "image/png",
 }});
 const result=await read.execute("read-image",{path:"slide.png"},undefined,undefined,{} as any);
 const snapshot=JSON.stringify(result);
 const content=await h.result(result.content);
 const output=content.find((block:any)=>block.type==="image");
 assert.deepEqual(getImageDimensions(output.data,output.mimeType),{widthPx:1280,heightPx:723});
 for (const block of result.content.filter(block=>block.type==="text")) assert.ok(content.includes(block));
 assert.equal(JSON.stringify(result),snapshot);
});
test("configured bounds and user attachment/source fallback", async t => {
 const h=harness(t,{QS_IMAGE_MAX_SIDE:"640",QS_IMAGE_KEEP_TURNS:"1"});
 const result=await h.result([png(2000,1129)]);
 assert.deepEqual(getImageDimensions(result[0].data,result[0].mimeType),{widthPx:640,heightPx:361});
 const messages=[{role:"user",content:[png(100,50)]},{role:"user",content:"next"}];
 assert.equal((await h.context(messages))[0].content[0].text,"[image omitted from context: user attachment 100×50 — re-read the file to see it again]");
});

for(const [width,height,outWidth,outHeight] of [[1281,10,1280,10],[700,1281,699,1280],[1280,700,1280,700]])test(`image boundary ${width}×${height}`,async t=>{
 const h=harness(t), original=png(width,height), content=[original], snapshot=JSON.stringify(content);
 const result=await h.result(content);
 assert.deepEqual(getImageDimensions(result[0].data,result[0].mimeType),{widthPx:outWidth,heightPx:outHeight});
 if(width===outWidth&&height===outHeight)assert.equal(result,content);
 else assert.equal(result[1].text,`(image resized from ${width}×${height} to ${outWidth}×${outHeight})`);
 assert.equal(JSON.stringify(content),snapshot);
});
test("keep-turns 1 prunes only older turns without mutating hook input JSON",async t=>{
 const h=harness(t,{QS_IMAGE_KEEP_TURNS:"1"}),messages=history(png(100,50)),snapshot=JSON.stringify(messages);
 const result=await h.context(messages);
 for(let i=0;i<12;i++)assert.deepEqual(result[i*3+2].content[0],i<11?{type:"text",text:`[image omitted from context: slide-${i}.png 100×50 — re-read the file to see it again]`}:messages[i*3+2].content[0]);
 assert.equal(JSON.stringify(messages),snapshot);
});
test("child registers only tool_result",t=>{
 const h=harness(t,{GENTLE_PI_AGENTS_CHILD:"1"});
 assert.deepEqual([...h.hooks.keys()],["tool_result"]);
});
