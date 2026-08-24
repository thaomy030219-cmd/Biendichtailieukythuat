export interface TriageDelays {
    staggerDelayMs: number;
    recoveryBatchDelayMs: number;
    diagnosisBatchDelayMs: number;
}

export const DEFAULT_TRIAGE_DELAYS: TriageDelays = { staggerDelayMs: 2500, recoveryBatchDelayMs: 3000, diagnosisBatchDelayMs: 2000 };

import { OPENROUTER_FREE_MODELS } from '../../../constants';

// Nguồn dữ liệu thật nằm ở constants.ts (OPENROUTER_FREE_MODELS) để các module service
// (rescueModels/aiValidation/streamTranslate/...) dùng chung, không phải import ngược từ UI.
export const FREE_MODELS = OPENROUTER_FREE_MODELS;
