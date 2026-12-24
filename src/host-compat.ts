// Where omp differs from pi for this bridge: its pi-ai shim lacks two exports (read through namespaces, since a missing
// named import fails the whole extension load), and its compiled binary resolves no bare package from extension files.
import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as piAi from "@earendil-works/pi-ai";
import * as piAiCompat from "@earendil-works/pi-ai/compat";
import type { SimpleStreamOptions, ToolCall, ToolCallArgumentsStream as PiToolCallArgumentsStream } from "@earendil-works/pi-ai";

const isObject = (value: unknown): value is ToolCall["arguments"] => typeof value === "object" && value !== null && !Array.isArray(value);

/** The part of pi's `ToolCallArgumentsStream` the bridge uses, over the JSON parsers both hosts export. */
export class LocalToolCallArgumentsStream {
	text = "";

	append(delta: string): ToolCall["arguments"] {
		this.text += delta;
		const partial: unknown = piAi.parseStreamingJson(this.text);
		return isObject(partial) ? partial : {};
	}

	/** A finished call never keeps a partial prefix: text that is not one JSON object yields `{}` and the error. */
	finish(): Pick<ToolCall, "arguments" | "argumentsError"> {
		if (!this.text.trim()) return { arguments: {} };
		try {
			const parsed: unknown = piAi.parseJsonWithRepair(this.text);
			if (!isObject(parsed)) throw new Error("Tool arguments must be a JSON object");
			return { arguments: parsed };
		} catch (error) {
			return { arguments: {}, argumentsError: `${error instanceof Error ? error.message : String(error)}\n\nReceived arguments:\n${this.text}` };
		}
	}
}

export type ArgumentsStream = Pick<PiToolCallArgumentsStream, "text" | "append" | "finish">;
export const ToolCallArgumentsStream: new () => ArgumentsStream =
	piAi.ToolCallArgumentsStream ?? LocalToolCallArgumentsStream;

/** omp fills its one api registry from `pi.registerProvider`, so there the second registration has nowhere to go. */
export const registerApiProvider: typeof piAiCompat.registerApiProvider = piAiCompat.registerApiProvider ?? (() => {});

/** A side call that is not the conversation's next turn: pi's `cacheRetention: "none"`, or omp's `oneOff` flag. omp
 *  runs two compaction summaries at once through the provider, where treating them as turns discards one. */
export function isOneOffCall(options: (SimpleStreamOptions & { oneOff?: boolean }) | undefined): boolean {
	return options?.cacheRetention === "none" || options?.oneOff === true;
}

/** Whether this session's model registry already carries the provider: pi answers with `getProvider`, omp has no such
 *  method and lists the provider's models instead. */
export function registryHasProvider(registry: object, provider: string): boolean {
	const r = registry as { getProvider?(id: string): unknown; getProviderModels?(id: string): unknown[] };
	return r.getProvider ? Boolean(r.getProvider(provider)) : Boolean(r.getProviderModels?.(provider).length);
}

/** Real directory of an installed package, found by walking `node_modules` up from this file. Static imports work
 *  under omp, but `require.resolve`, `import.meta.resolve` and `Bun.resolveSync` all fail there. */
export function packageDir(name: string): string | undefined {
	for (let dir = dirname(fileURLToPath(import.meta.url)); ; dir = dirname(dir)) {
		const candidate = join(dir, "node_modules", name);
		if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
		if (dir === dirname(dir)) return undefined;
	}
}
