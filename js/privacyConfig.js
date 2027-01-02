// Activate only after the operator, documents, hosting and SQL rollout are approved.
export const PRIVACY_CONFIG = Object.freeze({
  enabled: false,
  version: null,
  operator: null,
  policyUrl: null,
  consentUrl: null,
});

export function privacyReady(config = PRIVACY_CONFIG) {
  return config.enabled === true && typeof config.version === 'string'
    && /^[a-zA-Z0-9._-]{1,80}$/.test(config.version)
    && ['name', 'address', 'email'].every(key => typeof config.operator?.[key] === 'string' && config.operator[key].trim())
    && [config.policyUrl, config.consentUrl].every(path => typeof path === 'string'
      && /^\.\/legal\/[a-zA-Z0-9._-]+\.html$/.test(path));
}

export function registrationConsent(checked, config = PRIVACY_CONFIG) {
  if (!privacyReady(config)) return null;
  if (checked !== true) throw new Error('Подтвердите отдельное согласие на обработку персональных данных.');
  return { pd_consent_given: true, pd_consent_version: config.version };
}
