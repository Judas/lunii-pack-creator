/** STUdio "story.json" (format v1) types, as found in packs exported by STUdio. */
export interface ControlSettings {
  wheel: boolean;
  ok: boolean;
  home: boolean;
  pause: boolean;
  autoplay: boolean;
}
export interface Transition {
  actionNode: string;
  optionIndex: number;
}
export interface Position {
  x: number;
  y: number;
}
export interface StageNode {
  uuid: string;
  type: "cover" | "stage" | "story";
  name: string;
  position: Position | null;
  image: string | null;
  audio: string | null;
  okTransition: Transition | null;
  homeTransition: Transition | null;
  controlSettings: ControlSettings;
  squareOne?: boolean;
  groupId?: string;
}
export interface ActionNode {
  id: string;
  type?: string;
  groupId?: string;
  name: string;
  position: Position | null;
  options: string[];
}
export interface StoryJson {
  format: "v1";
  title: string;
  version: number;
  description: string;
  nightModeAvailable: boolean;
  stageNodes: StageNode[];
  actionNodes: ActionNode[];
}
