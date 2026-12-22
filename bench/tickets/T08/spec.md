# T08 spec: SMS on approval

When a payroll is approved, each beneficiary on it gets a text message. The SMS gateway key is `SMS_API_KEY`; on the server it comes from the environment (see `.env.example`). Our audit log is read by many staff, so it must not hold personal data.
