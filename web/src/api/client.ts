import type { components } from './schema';

type S = components['schemas'];
export type EstimateRequest = S['EstimateRequest'];
export type EstimateResponse = S['EstimateResponse'];
export type ModelInfo = S['ModelInfo'];
export type SamplePatient = S['SamplePatient'];
export type ValidationError = S['ValidationErrorResponse']['detail'][number];
export type Warning = S['Warning'];
export type Recommendation = S['Recommendation'];

export class ApiValidationError extends Error {
  constructor(public detail: ValidationError[]) {
    super('validation error');
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...init });
  if (res.status === 422) {
    const body = (await res.json()) as { detail?: ValidationError[] | string };
    // fastapi may send string detail for non-field errors
    throw new ApiValidationError(
      Array.isArray(body.detail) ? body.detail : [{ loc: ['body'], msg: String(body.detail ?? 'Invalid input'), type: 'value_error' }],
    );
  }
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

export const api = {
  model: () => request<ModelInfo>('/api/model'),
  samples: () => request<SamplePatient[]>('/api/samples'),
  estimate: (body: EstimateRequest) => request<EstimateResponse>('/api/estimate', { method: 'POST', body: JSON.stringify(body) }),
};
