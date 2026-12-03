import clickShowsProgress from "./rules/click-shows-progress.js";
import effectReturnsCleanupOnly from "./rules/effect-returns-cleanup-only.js";
import noEmDashInUi from "./rules/no-em-dash-in-ui.js";
import noEyebrow from "./rules/no-eyebrow.js";
import noFilterAfterTake from "./rules/no-filter-after-take.js";
import noImportCycle from "./rules/no-import-cycle.js";
import noRenderWaitTimer from "./rules/no-render-wait-timer.js";
import noSleepInTests from "./rules/no-sleep-in-tests.js";
import preferKindDiscriminant from "./rules/prefer-kind-discriminant.js";
import statusOnStateMachine from "./rules/status-on-state-machine.js";

export default {
  meta: { name: "mikecann-lint" },
  rules: {
    "click-shows-progress": clickShowsProgress,
    "effect-returns-cleanup-only": effectReturnsCleanupOnly,
    "no-em-dash-in-ui": noEmDashInUi,
    "no-eyebrow": noEyebrow,
    "no-filter-after-take": noFilterAfterTake,
    "no-import-cycle": noImportCycle,
    "no-render-wait-timer": noRenderWaitTimer,
    "no-sleep-in-tests": noSleepInTests,
    "prefer-kind-discriminant": preferKindDiscriminant,
    "status-on-state-machine": statusOnStateMachine,
  },
};
