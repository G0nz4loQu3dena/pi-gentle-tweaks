import assert from "node:assert/strict";
import test from "node:test";
import { __testing } from "../extensions/gentle-ai.ts";

// These tests assert that the composed main-agent prompt (built by buildGentlePrompt)
// does not encourage Rioplatense voseo in neutral mode, and does include the expected
// Peruvian tú instruction and voseo prohibition in gentleman mode.

test("neutral mode composed prompt does not instruct to use voseo", () => {
	const prompt = __testing.buildGentlePrompt("neutral");
	// The neutral prompt must never tell the model to USE voseo
	assert.doesNotMatch(
		prompt,
		/answer in natural Rioplatense Spanish with voseo/i,
		"neutral prompt must not instruct to use Rioplatense voseo",
	);
	assert.doesNotMatch(
		prompt,
		/uses natural Rioplatense voseo/i,
		"neutral prompt must not describe voseo as the language mode to use",
	);
});

test("neutral mode composed prompt has no positive voseo/Rioplatense instruction and includes explicit prohibition", () => {
	const prompt = __testing.buildGentlePrompt("neutral");
	// Any sentence that affirmatively tells the model to use voseo or natural Rioplatense
	// must be absent. The prohibition line ("Do NOT use voseo") is the only allowed voseo
	// mention. We match patterns that indicate a positive directive by requiring the word
	// "use" (or its inflections) in proximity to "voseo" or "Rioplatense" WITHOUT a
	// preceding negation — concretely, lines that start/contain "use", "uses", or "with voseo".
	assert.doesNotMatch(
		prompt,
		/\bwith voseo\b/i,
		"neutral prompt must not contain 'with voseo' (positive directive)",
	);
	assert.doesNotMatch(
		prompt,
		/\buse(?:s)? (?:natural )?Rioplatense\b/i,
		"neutral prompt must not instruct to use Rioplatense",
	);
	// The prohibition line must remain present so the model knows NOT to use voseo
	assert.match(
		prompt,
		/Do NOT use voseo/i,
		"neutral prompt must explicitly prohibit voseo",
	);
});

test("gentleman mode composed prompt prohibits voseo and Argentine slang", () => {
	const prompt = __testing.buildGentlePrompt("gentleman");
	assert.match(
		prompt,
		/never voseo or Argentine slang/i,
		"gentleman prompt must prohibit voseo and Argentine slang",
	);
});

test("gentleman mode composed prompt selects Peruvian Spanish with tú", () => {
	const prompt = __testing.buildGentlePrompt("gentleman");
	assert.match(
		prompt,
		/Peruvian Spanish with tú/i,
		"gentleman prompt must select Peruvian Spanish with tú",
	);
});

test("neutral mode composed prompt explicitly states active mode is neutral", () => {
	const prompt = __testing.buildGentlePrompt("neutral");
	assert.match(
		prompt,
		/Current persona mode: neutral/i,
		"neutral prompt must state active mode is neutral",
	);
});

test("gentleman mode composed prompt explicitly states active mode is gentleman", () => {
	const prompt = __testing.buildGentlePrompt("gentleman");
	assert.match(
		prompt,
		/Current persona mode: gentleman/i,
		"gentleman prompt must state active mode is gentleman",
	);
});

test("neutral mode composed prompt explicitly forbids voseo conjugations", () => {
	const prompt = __testing.buildGentlePrompt("neutral");
	// The neutral persona prompt must explicitly forbid voseo conjugation forms
	assert.match(
		prompt,
		/Do NOT use voseo/i,
		"neutral prompt must explicitly forbid voseo",
	);
});

test("neutral and gentleman modes produce different language-boundary text", () => {
	const neutralPrompt = __testing.buildGentlePrompt("neutral");
	const gentlemanPrompt = __testing.buildGentlePrompt("gentleman");

	// The language-boundary section must differ between modes
	assert.notEqual(
		neutralPrompt,
		gentlemanPrompt,
		"neutral and gentleman prompts must differ",
	);

	// Neutral must not include a positive instruction to use Rioplatense
	assert.doesNotMatch(
		neutralPrompt,
		/answer in natural Rioplatense/i,
		"neutral prompt must not contain positive 'natural Rioplatense' language instruction",
	);

	// Gentleman must contain the Peruvian instruction (P14 PD-57: once, in the persona bullet)
	assert.match(
		gentlemanPrompt,
		/When the user writes Spanish, answer in natural Peruvian Spanish with tú, never voseo or Argentine slang\./,
		"gentleman prompt must contain the natural Peruvian persona instruction",
	);
});
