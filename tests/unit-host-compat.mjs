/**
 * The argument parser used on hosts whose pi-ai has no ToolCallArgumentsStream: a truncated call must not
 * come out as a runnable partial command.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const { LocalToolCallArgumentsStream } = await import("../src/host-compat.js");

const feed = (...deltas) => {
	const stream = new LocalToolCallArgumentsStream();
	const partials = deltas.map((delta) => stream.append(delta));
	return { partials, final: stream.finish() };
};

describe("host-compat argument stream", () => {
	it("shows partial arguments while streaming and parses the finished text", () => {
		const { partials, final } = feed('{"command":"ec', 'ho hi"}');
		assert.deepEqual(partials, [{ command: "ec" }, { command: "echo hi" }]);
		assert.deepEqual(final, { arguments: { command: "echo hi" } });
	});

	it("drops a truncated prefix and reports it", () => {
		const { final } = feed('{"command":"rm -rf /tmp/foo');
		assert.deepEqual(final.arguments, {});
		assert.match(final.argumentsError, /Received arguments:/);
	});

	it("keeps arguments an object when the text is not one", () => {
		for (const raw of ["[1, 2]", "123", '"hello"', "null"]) {
			const { partials, final } = feed(raw);
			assert.deepEqual(partials, [{}]);
			assert.match(final.argumentsError, /must be a JSON object/);
		}
	});
});

describe("host-compat packageDir", () => {
	it("finds an installed dependency and says nothing for an absent one", async () => {
		const { packageDir } = await import("../src/host-compat.js");
		assert.match(packageDir("@anthropic-ai/claude-agent-sdk"), /claude-agent-sdk$/);
		assert.equal(packageDir("@anthropic-ai/no-such-package"), undefined);
	});
});

describe("omp context shape", () => {
	it("joins a list of prompt sections and leaves a string prompt alone", async () => {
		const { toBridgeContext } = await import("../src/transcript.js");
		const messages = [{ role: "user", content: "hi", timestamp: 1 }];
		assert.equal(toBridgeContext({ systemPrompt: ["one", "two"], messages }).systemPrompt, "one\n\ntwo");
		assert.equal(toBridgeContext({ systemPrompt: [], messages }).systemPrompt, undefined);
		assert.equal(toBridgeContext({ systemPrompt: "one", messages }).systemPrompt, "one");
	});
});

describe("one-off calls", () => {
	it("isolates pi and omp side calls and leaves turns on the session path", async () => {
		const { isOneOffCall } = await import("../src/host-compat.js");
		assert.equal(isOneOffCall({ cacheRetention: "none" }), true);
		assert.equal(isOneOffCall({ oneOff: true, sessionId: "s" }), true);
		assert.equal(isOneOffCall({ sessionId: "s" }), false);
		assert.equal(isOneOffCall(undefined), false);
	});
});

describe("registry provider check", () => {
	it("answers on pi and omp registries", async () => {
		const { registryHasProvider } = await import("../src/host-compat.js");
		const known = (id) => id === "claude-bridge";
		const pi = { getProvider: (id) => (known(id) ? {} : undefined) };
		const omp = { getProviderModels: (id) => (known(id) ? [{}] : []) };
		for (const registry of [pi, omp]) {
			assert.equal(registryHasProvider(registry, "claude-bridge"), true);
			assert.equal(registryHasProvider(registry, "other"), false);
		}
	});
});
