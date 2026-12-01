import type { BlockInstance } from "./model";

/** Declarative data only: a saved block can never introduce executable code. */
export type BlockParameter = {
  type: "number" | "color";
  label: string;
  default: number | string;
  min?: number;
  max?: number;
  integer?: boolean;
};

export type BlockDefinition = {
  id: string;
  version: 1;
  name: string;
  category: "caption" | "motion" | "audio" | "visual";
  description: string;
  preview: string;
  compatibleTargets: ("video" | "audio")[];
  durationRule: "clip";
  entitlement: "free";
  parameters: Record<string, BlockParameter>;
};

export const BLOCK_REGISTRY: readonly BlockDefinition[] = [
  {
    id: "caption-pop", version: 1, name: "Pop captions", category: "caption",
    description: "Show source captions with a gentle 120 ms scale animation. Requires timed captions.",
    preview: "Words that move with your story", compatibleTargets: ["video"], durationRule: "clip", entitlement: "free",
    parameters: {
      color: { type: "color", label: "Color", default: "#FFFFFF" },
      size: { type: "number", label: "Size", default: 40, min: 12, max: 200 },
      x: { type: "number", label: "Horizontal position", default: .5, min: 0, max: 1 },
      y: { type: "number", label: "Vertical position", default: .86, min: 0, max: 1 },
    },
  },
  {
    id: "punch-in", version: 1, name: "Punch in", category: "motion",
    description: "Enlarge the selected visual without changing its source footage.",
    preview: "115%", compatibleTargets: ["video"], durationRule: "clip", entitlement: "free",
    parameters: { scale: { type: "number", label: "Zoom", default: 1.15, min: 1, max: 3 } },
  },
  {
    id: "audio-fade", version: 1, name: "Audio fade", category: "audio",
    description: "Fade the beginning and end of this clip's audio. Ramps shorten to half the clip when necessary.",
    preview: "↗ ─ ↘", compatibleTargets: ["video", "audio"], durationRule: "clip", entitlement: "free",
    parameters: { seconds: { type: "number", label: "Fade seconds", default: .3, min: .01, max: 10 } },
  },
  {
    id: "grayscale", version: 1, name: "Black & white", category: "visual",
    description: "Remove color from the selected video or image without changing captions or titles.",
    preview: "Black & white", compatibleTargets: ["video"], durationRule: "clip", entitlement: "free",
    parameters: {},
  },
  {
    id: "visual-fade", version: 1, name: "Visual fade", category: "visual",
    description: "Fade the picture in and out over the layers below. Captions and audio stay unchanged.",
    preview: "Fade in · fade out", compatibleTargets: ["video"], durationRule: "clip", entitlement: "free",
    parameters: { frames: { type: "number", label: "Fade length (frames)", default: 9, min: 1, max: 300, integer: true } },
  },
];

export function getBlock(id: string): BlockDefinition {
  const block = BLOCK_REGISTRY.find(value => value.id === id);
  if (!block) throw new Error(`Unsupported edit block: ${id}.`);
  return block;
}

export function createBlock(blockId: string, parameters: Record<string, number | string | boolean> = {}, id: string = crypto.randomUUID()): BlockInstance {
  const definition = getBlock(blockId);
  const values = Object.fromEntries(Object.entries(definition.parameters).map(([key, value]) => [key, value.default]));
  const instance: BlockInstance = { id, blockId, version: 1, parameters: { ...values, ...parameters } };
  validateBlock(instance);
  return instance;
}

export function validateBlock(instance: BlockInstance): void {
  const definition = getBlock(instance.blockId);
  if (Object.keys(instance).some(key => !["id", "blockId", "version", "parameters"].includes(key))) throw new Error("Unsupported edit block properties.");
  if (instance.version !== definition.version || typeof instance.id !== "string" || !instance.id || instance.id.length > 100) throw new Error("Invalid edit block version or identifier.");
  if (!instance.parameters || typeof instance.parameters !== "object" || Array.isArray(instance.parameters)) throw new Error("Invalid edit block parameters.");
  for (const key of Object.keys(instance.parameters)) if (!Object.hasOwn(definition.parameters, key)) throw new Error(`Unknown ${definition.name} setting: ${key}.`);
  for (const [key, spec] of Object.entries(definition.parameters)) {
    const value = Object.hasOwn(instance.parameters, key) ? instance.parameters[key] : spec.default;
    if (spec.type === "color") {
      if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`Choose a valid color for ${definition.name}.`);
    } else if (typeof value !== "number" || !Number.isFinite(value) || value < spec.min! || value > spec.max! || (spec.integer && !Number.isInteger(value))) {
      throw new Error(`${definition.name}: ${spec.label} must be ${spec.integer ? "a whole number " : ""}between ${spec.min} and ${spec.max}.`);
    }
  }
}
