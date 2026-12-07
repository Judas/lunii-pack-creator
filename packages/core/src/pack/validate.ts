import type { StageNode, StoryJson, Transition } from "./story-json.ts";

/** Returns a list of problems; empty means the graph is consistent. */
export function validateStory(story: StoryJson, assetNames?: Set<string>): string[] {
  const errors: string[] = [];
  const stages = new Map(story.stageNodes.map((s) => [s.uuid, s]));
  const actions = new Map(story.actionNodes.map((a) => [a.id, a]));
  if (stages.size !== story.stageNodes.length) errors.push("duplicate stage uuid");
  if (actions.size !== story.actionNodes.length) errors.push("duplicate action id");

  const squareOnes = story.stageNodes.filter((s) => s.squareOne);
  if (squareOnes.length !== 1) errors.push(`expected exactly 1 squareOne node, found ${squareOnes.length}`);

  const checkTransition = (s: StageNode, label: string, t: Transition | null) => {
    if (!t) return;
    const a = actions.get(t.actionNode);
    if (!a) return errors.push(`${s.name}: ${label} points to missing action ${t.actionNode}`);
    if (t.optionIndex < 0 || t.optionIndex >= a.options.length)
      errors.push(`${s.name}: ${label} option ${t.optionIndex} out of range (${a.options.length})`);
  };
  for (const s of story.stageNodes) {
    checkTransition(s, "ok", s.okTransition);
    checkTransition(s, "home", s.homeTransition);
    if (!s.audio) errors.push(`${s.name}: no audio`);
    if (assetNames) {
      for (const f of [s.image, s.audio]) if (f && !assetNames.has(f)) errors.push(`${s.name}: missing asset ${f}`);
    }
  }
  for (const a of story.actionNodes) {
    if (a.options.length === 0) errors.push(`action ${a.id} has no options`);
    for (const o of a.options) if (!stages.has(o)) errors.push(`action ${a.id} points to missing stage ${o}`);
  }
  return errors;
}

/** Resolves a transition to the stage it lands on (for tests and previews). */
export function follow(story: StoryJson, t: Transition | null): StageNode | undefined {
  if (!t) return undefined;
  const a = story.actionNodes.find((x) => x.id === t.actionNode);
  const id = a?.options[t.optionIndex];
  return story.stageNodes.find((s) => s.uuid === id);
}
