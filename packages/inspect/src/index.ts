export { toViz, toVizMachine } from "./structure/structure.ts";
export type { VizInput } from "./structure/structure.ts";
export { fuzz, shrink } from "./fuzz/fuzz.ts";
export type { CorpusEntry, FuzzOptions, FuzzResult, FuzzStop, LostMessage } from "./fuzz/fuzz.ts";
export { eventCatalog, execute } from "./fuzz/run.ts";
export type {
  FuzzTarget,
  MissingPayload,
  Observation,
  RunError,
  SeenChild,
  Trace,
} from "./fuzz/run.ts";
export type { LiteralPool } from "./fuzz/mutate.ts";
export { fuzzedMachine } from "./fuzz/to-viz.ts";
export { coverageGoal, withTestCoverage } from "./fuzz/coverage.ts";
export { branchDistance, branchDistanceGuide, guidance, literalPool } from "./fuzz/guided.ts";
export { annotateMachine } from "./ast/annotate/annotate.ts";
export type { HandlerSite } from "./ast/annotate/annotate.ts";
export type { AnalysisSource } from "./ast/program.ts";
export { inspect, inspectModule, vizDocument } from "./inspect/inspect.ts";
export type {
  FuzzSettings,
  Inspected,
  InspectedModule,
  InspectTarget,
  ModuleOptions,
} from "./inspect/inspect.ts";
export type {
  AnyExpectations,
  ContextMatch,
  Expectations,
  StateExpectations,
} from "./gate/expectations.ts";
export { machineBrief } from "./gate/brief.ts";
export { inspectFile } from "./inspect/load.ts";
export type { FileOptions } from "./inspect/load.ts";
export { designErrors, expectNoDesignErrors, unreachableStates } from "./gate/gate.ts";
export { analyzeModule } from "./ast/annotate/annotate.ts";
export type { ModuleAnalysis } from "./ast/annotate/annotate.ts";
export type { MachineExport } from "./ast/discover.ts";
export {
  expectAllStatesReached,
  expectReached,
  missedReach,
  reachedStates,
} from "./structure/reach.ts";
export type { ReachExpectation, ReachTransition } from "./structure/reach.ts";
