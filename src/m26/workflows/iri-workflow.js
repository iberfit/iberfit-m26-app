import { scoreIriPerformance } from '../norms/iri-scoring.js';
import {measuredNumber} from './iri-report-measurements.js';
import { validateIriProfile } from './iri-profile.js';
import { coreDomainCoverage as firstSessionCoreDomainCoverage } from './iri-first-session.js';

const REQUIRED = [
  'clientId',
  'assessmentDate',
  'sexForNorms',
];
const NORM_ENGINE_VERSION = 'iri-norms-2026.10-v2';

function finite(value) {
  return measuredNumber(value)!==null;
}

function hasObjectiveMeasurement(value) {
  if (finite(value)) return measuredNumber(value) >= 0;
  if (!value || typeof value !== 'object') return false;
  return Object.values(value).some(hasObjectiveMeasurement);
}

function coreDomainCoverage(draft = {}) {
  const firstSessionSchema = String(draft.firstSessionSchema || '').trim();
  const modernFirstSession =
    firstSessionSchema === 'iberfit-iri-first-session-v1' &&
    draft.mobility &&
    draft.strengthAssessment &&
    draft.cardio;

  if (modernFirstSession) {
    const functional = firstSessionCoreDomainCoverage({
      mobility: draft.mobility,
      strength: draft.strengthAssessment,
      cardio: draft.cardio,
      bodyComposition: draft.bodyComposition,
    });
    return Object.freeze({
      ...functional,
      skipped: Object.freeze({
        bodyComposition: draft.bodyComposition?.skipped === true,
        mobility: draft.mobility?.skipped === true,
        strength: draft.strengthAssessment?.skipped === true,
        cardio: draft.cardio?.skipped === true,
      }),
    });
  }

  const bodySkipped = draft.bodyComposition?.skipped === true;
  const strengthSkipped = draft.strengthAssessment?.skipped === true || draft.strengthPatterns?.skipped === true;
  const cardioSkipped = draft.cardio?.skipped === true;
  const bodyMeasured = !bodySkipped && hasObjectiveMeasurement(draft.bodyComposition);
  const strengthMeasured = !strengthSkipped && hasObjectiveMeasurement(draft.strengthPatterns);
  const modernCardio=Boolean(draft.cardio&&typeof draft.cardio==='object'&&!Array.isArray(draft.cardio));
  const legacyCardioContract=!modernCardio&&finite(draft.stepFinalHr)&&finite(draft.stepOneMinuteHr);
  const cardioProtocol=String(draft.cardio?.protocol||'');
  const cardioFinalHr=draft.cardio?.finalHr??draft.stepFinalHr;
  const cardioRecoveryHr=draft.cardio?.oneMinuteHr??draft.stepOneMinuteHr;
  const modernCardioMeasured=draft.cardio?.valid===true&&(
    (cardioProtocol==='1msts-standard'&&
      Number(draft.cardio?.durationSeconds)===60&&
      finite(draft.cardio?.repetitions)) ||
    (cardioProtocol==='ymca-3min-standard'&&
      Number(draft.cardio?.durationSeconds)===180&&
      finite(draft.cardio?.stepHeightCm)&&
      Math.abs(Number(draft.cardio.stepHeightCm)-30.5)<=0.05&&
      Number(draft.cardio?.cadenceBpm)===96&&
      finite(cardioFinalHr)&&finite(cardioRecoveryHr)) ||
    (cardioProtocol==='iberfit-3min-adapted'&&
      Number(draft.cardio?.durationSeconds)===180&&
      finite(draft.cardio?.stepHeightCm)&&
      finite(draft.cardio?.cadenceBpm)&&
      finite(cardioFinalHr)&&finite(cardioRecoveryHr)) ||
    (cardioProtocol==='treadmill-3min-field'&&
      Number(draft.cardio?.durationSeconds)===180&&
      finite(draft.cardio?.speedKmh)&&finite(draft.cardio?.inclinePercent)&&
      finite(cardioFinalHr)&&finite(cardioRecoveryHr)&&
      Boolean(draft.cardio?.locomotionMode&&draft.cardio?.hrMethod&&draft.cardio?.recoveryMode))
  );
  const cardioMeasured=!cardioSkipped&&(legacyCardioContract||modernCardioMeasured);
  const states = Object.freeze({
    bodyComposition: bodyMeasured,
    strength: strengthMeasured,
    cardio: cardioMeasured,
  });
  const measured = Object.values(states).filter(Boolean).length;
  return Object.freeze({
    states,
    measured,
    required: 2,
    complete: measured >= 2,
    skipped: Object.freeze({bodyComposition:bodySkipped,strength:strengthSkipped,cardio:cardioSkipped}),
  });
}

export function computeDeltaFc(finalHr, oneMinuteHr) {
  if (!finite(finalHr) || !finite(oneMinuteHr)) {
    throw new Error('M26_IRI_HR_REQUIRED');
  }
  return measuredNumber(finalHr) - measuredNumber(oneMinuteHr);
}

export function validateIriDraft(draft = {}) {
  const errors = [];

  for (const key of REQUIRED) {
    if (
      draft[key] === null ||
      draft[key] === undefined ||
      draft[key] === '' ||
      (Array.isArray(draft[key]) && !draft[key].length)
    ) {
      errors.push(key);
    }
  }

  const coverage = coreDomainCoverage(draft);
  if (!coverage.complete) errors.push('coreDomains');

  if (!coverage.skipped.cardio) {
    const cardioFinalHr=draft.cardio?.finalHr??draft.stepFinalHr;
    const cardioRecoveryHr=draft.cardio?.oneMinuteHr??draft.stepOneMinuteHr;
    const modernCardio=Boolean(draft.cardio&&typeof draft.cardio==='object'&&!Array.isArray(draft.cardio));
    const legacyCardioContract=!modernCardio&&finite(draft.stepFinalHr)&&finite(draft.stepOneMinuteHr);
    if (legacyCardioContract) {
      if (computeDeltaFc(draft.stepFinalHr,draft.stepOneMinuteHr)<0) errors.push('deltaFc');
    } else if (draft.cardio?.protocol === '1msts-standard') {
      if (!finite(draft.cardio?.repetitions)) errors.push('cardioRepetitions');
      if (Number(draft.cardio?.durationSeconds) !== 60) errors.push('cardioDuration');
      if (draft.cardio?.valid !== true) errors.push('cardioValid');
      const hasFinal=finite(draft.stepFinalHr),hasRecovery=finite(draft.stepOneMinuteHr);
      if (hasFinal !== hasRecovery) errors.push('cardioHeartRatePair');
      if (hasFinal && hasRecovery && computeDeltaFc(draft.stepFinalHr,draft.stepOneMinuteHr)<0) errors.push('deltaFc');
    } else if (draft.cardio?.protocol === 'ymca-3min-standard') {
      if (Number(draft.cardio?.durationSeconds)!==180) errors.push('cardioDuration');
      if (!finite(draft.cardio?.stepHeightCm)||Math.abs(Number(draft.cardio.stepHeightCm)-30.5)>.05) errors.push('cardioStepHeight');
      if (Number(draft.cardio?.cadenceBpm)!==96) errors.push('cardioCadence');
      if (!finite(cardioFinalHr)||!finite(cardioRecoveryHr)) errors.push('cardioHeartRate');
      else if (computeDeltaFc(cardioFinalHr,cardioRecoveryHr)<0) errors.push('deltaFc');
      if (draft.cardio?.valid!==true) errors.push('cardioValid');
    } else if (draft.cardio?.protocol === 'iberfit-3min-adapted') {
      if (Number(draft.cardio?.durationSeconds)!==180) errors.push('cardioDuration');
      if (!finite(draft.cardio?.stepHeightCm)) errors.push('cardioStepHeight');
      if (!finite(draft.cardio?.cadenceBpm)) errors.push('cardioCadence');
      if (!finite(cardioFinalHr)||!finite(cardioRecoveryHr)) errors.push('cardioHeartRate');
      else if (computeDeltaFc(cardioFinalHr,cardioRecoveryHr)<0) errors.push('deltaFc');
      if (draft.cardio?.valid!==true) errors.push('cardioValid');
    } else if (draft.cardio?.protocol === 'treadmill-3min-field') {
      if (Number(draft.cardio?.durationSeconds)!==180) errors.push('cardioDuration');
      if (!finite(draft.cardio?.speedKmh)||!finite(draft.cardio?.inclinePercent)) errors.push('cardioTreadmillLoad');
      if (!draft.cardio?.locomotionMode||!draft.cardio?.hrMethod||!draft.cardio?.recoveryMode) errors.push('cardioTreadmillContext');
      if (!finite(cardioFinalHr)||!finite(cardioRecoveryHr)) errors.push('cardioHeartRate');
      else if (computeDeltaFc(cardioFinalHr,cardioRecoveryHr)<0) errors.push('deltaFc');
      if (draft.cardio?.valid!==true) errors.push('cardioValid');
    } else {
      errors.push('cardioProtocol');
    }
  }
  if (!coverage.skipped.strength && !hasObjectiveMeasurement(draft.strengthPatterns)) {
    errors.push('strengthPatterns');
  }
  if (!coverage.skipped.bodyComposition && !hasObjectiveMeasurement(draft.bodyComposition)) {
    errors.push('bodyComposition');
  }

  const profile = validateIriProfile(draft, draft.assessmentDate);
  errors.push(...profile.errors);

  return {
    ok: errors.length === 0,
    errors: Object.freeze([...new Set(errors)]),
    coverage,
  };
}

export function buildIriCommand(draft, revision = 0) {
  if (!draft?.id) throw new Error('M26_IRI_REMOTE_ENTITY_REQUIRED');

  const check = validateIriDraft(draft);
  if (!check.ok) {
    throw new Error(`M26_IRI_INVALID:${check.errors.join(',')}`);
  }

  const profile = validateIriProfile(draft, draft.assessmentDate);
  const coverage = check.coverage || coreDomainCoverage(draft);
  const normalized = { ...draft, ageYears: profile.ageYears };
  const scoring = scoreIriPerformance(normalized);

  if (!scoring.context.ok) {
    throw new Error(
      `M26_IRI_NORM_CONTEXT_INVALID:${scoring.context.errors.join(',')}`
    );
  }

  const normContextSnapshot = Object.freeze({
    assessmentDate: draft.assessmentDate,
    birthDate: draft.birthDate || null,
    ageYears: profile.ageYears,
    sexForNorms: draft.sexForNorms,
    normEngineVersion: NORM_ENGINE_VERSION,
  });

  return {
    type: 'IRI_COMPLETAR',
    entityType: 'iri',
    entityId: draft.id,
    clientId: draft.clientId,
    baseRevision: revision,
    payload: {
      patch: {
        ...structuredClone(normalized),
        deltaFc: coverage.skipped.cardio || !finite(draft.stepFinalHr) || !finite(draft.stepOneMinuteHr) ? null : computeDeltaFc(draft.stepFinalHr, draft.stepOneMinuteHr),
        evidenceCoverage: coverage,
        normContextSnapshot,
        normScoring: scoring,
        iriScoringSnapshot: scoring,
        score: scoring.global?.available ? scoring.global.score100 : null,
        classification: scoring.global?.available ? scoring.global.label : 'Cobertura insuficiente para nota global',
        dataQuality: scoring.global?.confidence || 'insufficient',
        normEngineVersion: NORM_ENGINE_VERSION,
      },
    },
  };
}

export function buildIriReportCommand(
  {
    clientId,
    assessmentId,
    reportId,
    visibility = 'coach',
    previewAccepted = true,
  },
  revision = 0
) {
  if (!clientId || !assessmentId || !reportId) {
    throw new Error('M26_IRI_REPORT_CONTEXT_REQUIRED');
  }
  if (!previewAccepted) throw new Error('M26_IRI_REPORT_PREVIEW_REQUIRED');

  return {
    type: 'INFORME_PUBLICAR',
    entityType: 'report',
    entityId: reportId,
    clientId,
    baseRevision: revision,
    previewAccepted: true,
    payload: {
      patch: {
        assessmentId,
        visibility,
        format: 'a4-premium',
        singleReport: true,
      },
    },
  };
}

export const __iriWorkflowInternals = Object.freeze({
  NORM_ENGINE_VERSION,
  finite,
  hasObjectiveMeasurement,
  coreDomainCoverage,
});
