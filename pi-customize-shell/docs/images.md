# Lighter image context

`extensions/qs-images.ts` loads automatically with this package. It works independently
of quiet tool rendering: the `tool_result` hook processes images from `read`, nested
codemode reads, screenshots, MCP tools and other tool results, including child sessions.
No new dependency or generated runtime module is required.

## Resize

The longest side is capped at 1280 pixels, preserving aspect ratio and never
upscaling. Pi's public `resizeImage` utility uses its existing Photon (Rust/WASM)
worker, tries PNG and JPEG quality 80, and chooses the smaller encoding. The MIME
label follows the output bytes. A changed image is accompanied by, for example:

`(image resized from 2000×1129 to 1280×723)`

Small images stay byte-for-byte unchanged. Backend failures and corrupt images
pass through unchanged. This hook does not read files, alter source images or
rewrite historical images. New resized results are saved normally by Pi.

Pi already has `images.autoResize: true`, but its default limit is 2000×2000,
not an equivalent configurable 1280 setting. We reuse its utility rather than
change user settings or implement another codec. Pi's own subsequent normalization,
provider-specific image limits and read-tool preprocessing still apply independently.

## Prune (primary sessions only)

Immediately before a model request, the `context` hook replaces images from turns
older than the most recent three **user messages** with text:

`[image omitted from context: slide.png 2000×1129 — re-read the file to see it again]`

Tool call arguments supply the filename (`path`, `file_path`, `file`, or `url`);
otherwise the tool name is used. User images use `user attachment`. Dimensions are
those of the image actually in history (thus 1280×723 for newly resized slides);
unrecognized/corrupt formats use `unknown dimensions`. Other message blocks and
metadata remain unchanged. The hook creates replacement messages only for the
model request: saved session entries, UI history, exports and source files remain
intact. Re-reading a file makes its image available again in the current turn.
Children (`GENTLE_PI_AGENTS_CHILD=1`) resize but do not prune.

## Configuration

Set environment variables before launching Pi (inherited by children):

| Variable | Default | Disable |
|---|---:|---|
| `QS_IMAGE_MAX_SIDE` | `1280` | `0` disables this package's resize hook |
| `QS_IMAGE_KEEP_TURNS` | `3` | `0` disables context pruning |

Values must be nonnegative safe integers; invalid values use the default. The
switches are independent. They do not disable Pi's own `images.autoResize` or
provider image restrictions. To disable both package policies, set both to `0`.
No settings files are changed.

## Reproducible estimate

`tests/image-context.test.ts` generates PNG fixtures in memory and exercises the
registered hooks. Using the requested estimate `width × height / 750` (not actual
provider billing):

| Image contribution | Before | After |
|---|---:|---:|
| One 2000×1129 slide → 1280×723 | 3010.67 | 1233.92 |
| 12 slides, one per user turn, pruning only | 36128 | 9032 |
| Same history, resize + last-three-turn pruning | 36128 | 3701.76 |

These are image-only context estimates; ordinary conversation text and the nine
short omission placeholders add text tokens. The synthetic history has 12 user
turns; images all produced in a single recent turn would all remain available.
