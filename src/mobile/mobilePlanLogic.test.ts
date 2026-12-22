import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOBILE_AGENTS,
  ROADMAP_PHASES,
  STORE_CHECKLIST_ITEMS,
  ARCHITECTURE_PARITY,
  DEVICE_TIER_BUDGETS,
} from './mobilePlanData';
import {
  createInitialMobilePlanState,
  sanitizeMobilePlanState,
  nextDeliverableStatus,
  filterAgents,
  validateAndCreateCustomTask,
  computeReadinessSummary,
  exportMobilePlanMarkdown,
} from './mobilePlanLogic';

test('roster contains exactly 7 Android and 7 iOS agents with unique codes and complete specs', () => {
  const androidAgents = MOBILE_AGENTS.filter((a) => a.platform === 'android');
  const iosAgents = MOBILE_AGENTS.filter((a) => a.platform === 'ios');

  assert.equal(androidAgents.length, 7);
  assert.equal(iosAgents.length, 7);
  assert.equal(MOBILE_AGENTS.length, 14);

  const codes = new Set(MOBILE_AGENTS.map((a) => a.code));
  assert.equal(codes.size, 14);

  for (const agent of MOBILE_AGENTS) {
    assert.ok(agent.techStack.length >= 3, `${agent.code} should declare tech stack`);
    assert.ok(agent.mappedWebModules.length >= 2, `${agent.code} should map web modules`);
    assert.ok(agent.deliverables.length >= 2, `${agent.code} should have deliverables`);
    assert.ok(agent.kpiTargets.length >= 2, `${agent.code} should define KPIs`);
  }

  assert.equal(ROADMAP_PHASES.length, 6);
  assert.equal(ARCHITECTURE_PARITY.length, 10);
  assert.equal(DEVICE_TIER_BUDGETS.length, 6);
  assert.equal(STORE_CHECKLIST_ITEMS.length, 14);
});

test('filterAgents filters accurately by platform and search text', () => {
  assert.equal(filterAgents(MOBILE_AGENTS, 'all', '').length, 14);
  assert.equal(filterAgents(MOBILE_AGENTS, 'android', '').length, 7);
  assert.equal(filterAgents(MOBILE_AGENTS, 'ios', '').length, 7);

  const vulkanMatches = filterAgents(MOBILE_AGENTS, 'all', 'vulkan');
  assert.equal(vulkanMatches.length, 1);
  assert.equal(vulkanMatches[0].code, 'AND-01');

  const metalMatches = filterAgents(MOBILE_AGENTS, 'ios', 'metalfx');
  assert.equal(metalMatches.length, 1);
  assert.equal(metalMatches[0].code, 'IOS-01');

  const noMatches = filterAgents(MOBILE_AGENTS, 'android', 'metalfx');
  assert.equal(noMatches.length, 0);
});

test('deliverable status cycle and readiness calculations work accurately', () => {
  assert.equal(nextDeliverableStatus('planned'), 'in_progress');
  assert.equal(nextDeliverableStatus('in_progress'), 'done');
  assert.equal(nextDeliverableStatus('done'), 'planned');

  const state = createInitialMobilePlanState();
  const initialSummary = computeReadinessSummary(state);
  assert.equal(initialSummary.overallPercent, 100);
  assert.equal(initialSummary.androidPercent, 100);
  assert.equal(initialSummary.iosPercent, 100);
  assert.equal(initialSummary.googlePlayTotal, 7);
  assert.equal(initialSummary.appStoreTotal, 7);
  assert.equal(initialSummary.googlePlayDone, 7);
  assert.equal(initialSummary.appStoreDone, 7);

  // Reopen one Android deliverable to planned, one iOS deliverable to in_progress, and uncheck one item per store
  state.deliverableStatuses['and07-d2'] = 'planned';
  state.deliverableStatuses['ios07-d1'] = 'in_progress';
  state.storeChecks['gp-1'] = false;
  state.storeChecks['as-1'] = false;

  const updated = computeReadinessSummary(state);
  assert.equal(updated.androidDeliverablesDone, initialSummary.androidDeliverablesDone - 1);
  assert.equal(updated.iosDeliverablesDone, initialSummary.iosDeliverablesDone - 1);
  assert.equal(updated.inProgressDeliverables, 1);
  assert.equal(updated.googlePlayDone, 6);
  assert.equal(updated.appStoreDone, 6);
  assert.ok(updated.overallPercent < 100);
  assert.equal(updated.googlePlayPercent, Math.round((6 / 7) * 100));
});

test('custom task validation rejects invalid input and accepts valid tasks', () => {
  const emptyResult = validateAndCreateCustomTask({
    title: '  ',
    agentCode: 'AND-02',
    phaseId: 'phase-3',
  });
  assert.equal(emptyResult.ok, false);
  assert.equal(emptyResult.errorCode, 'TITLE_TOO_SHORT');

  const badAgent = validateAndCreateCustomTask({
    title: 'Valid Task Name',
    agentCode: 'UNKNOWN-99',
    phaseId: 'phase-3',
  });
  assert.equal(badAgent.ok, false);
  assert.equal(badAgent.errorCode, 'INVALID_AGENT');

  const badPhase = validateAndCreateCustomTask({
    title: 'Valid Task Name',
    agentCode: 'IOS-02',
    phaseId: 'phase-99',
  });
  assert.equal(badPhase.ok, false);
  assert.equal(badPhase.errorCode, 'INVALID_PHASE');

  const valid = validateAndCreateCustomTask({
    title: 'Backbone One kontrolcü test senaryosu',
    agentCode: 'IOS-02',
    phaseId: 'phase-3',
    now: 1700000000000,
  });
  assert.equal(valid.ok, true);
  assert.ok(valid.task);
  assert.equal(valid.task?.agentCode, 'IOS-02');
  assert.equal(valid.task?.status, 'planned');
});

test('sanitizeMobilePlanState safely recovers from corrupted or partial storage', () => {
  const corrupted = sanitizeMobilePlanState({
    deliverableStatuses: { 'and07-d2': 'planned', unknownKey: 'done', 'ios07-d1': 'invalid' },
    storeChecks: { 'gp-1': false, 'as-1': 'not-bool' },
    customTasks: [
      { id: 'c1', title: 'OK Task', agentCode: 'AND-04', phaseId: 'phase-4', status: 'done', createdAt: 10 },
      { id: 'c2', title: 'x', agentCode: 'AND-04', phaseId: 'phase-4', status: 'done', createdAt: 10 },
      { id: 'c3', title: 'Bad Agent', agentCode: 'FAKE', phaseId: 'phase-4', status: 'done', createdAt: 10 },
    ],
  });

  assert.equal(corrupted.deliverableStatuses['and07-d2'], 'planned');
  assert.equal(corrupted.deliverableStatuses['ios07-d1'], 'done');
  assert.equal('unknownKey' in corrupted.deliverableStatuses, false);
  assert.equal(corrupted.storeChecks['gp-1'], false);
  assert.equal(corrupted.storeChecks['as-1'], true);
  assert.equal(corrupted.customTasks.length, 1);
  assert.equal(corrupted.customTasks[0].title, 'OK Task');
});

test('exportMobilePlanMarkdown includes all 14 agent codes, 6 phases, and store checklists', () => {
  const state = createInitialMobilePlanState();
  state.deliverableStatuses['and01-d1'] = 'done';
  const mdTr = exportMobilePlanMarkdown(state, 'tr');

  for (const agent of MOBILE_AGENTS) {
    assert.ok(mdTr.includes(agent.code), `Markdown export should contain ${agent.code}`);
  }
  for (const phase of ROADMAP_PHASES) {
    assert.ok(mdTr.includes(phase.weeks), `Markdown export should contain ${phase.weeks}`);
  }
  assert.ok(mdTr.includes('[x] (PHASE-2)'));
  assert.ok(mdTr.includes('Google Play'));
  assert.ok(mdTr.includes('App Store'));
});
