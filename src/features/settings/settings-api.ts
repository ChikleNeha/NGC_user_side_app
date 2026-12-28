import { api, type Language } from '@/lib/api';

/**
 * Settings contracts. No OpenAPI file was available in Phase 2; shapes are UNVERIFIED
 * assumptions from spec §5.3 (update_preferences) and §12.2, recorded in progress.md.
 */

export interface PreferencesUpdate {
  language?: Language;
  discreet_messages?: boolean;
}

export interface PreferencesResponse {
  language?: Language;
  discreet_messages?: boolean;
}

export type DataRequestType = 'access' | 'correction' | 'deletion';

export async function updatePreferences(body: PreferencesUpdate): Promise<PreferencesResponse> {
  return api.patch<PreferencesResponse>('/v1/me/preferences', body, { maxRetries: 0 });
}

export async function createDataRequest(type: DataRequestType): Promise<void> {
  await api.post('/v1/me/data_requests', { type }, { maxRetries: 0 });
}
