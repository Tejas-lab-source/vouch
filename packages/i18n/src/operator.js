// @ts-check

/**
 * Who runs Vouch and how to reach them (DPDP: Data Fiduciary, grievance officer, contact). This is
 * the ONE place to change these details: the privacy notice in use (`2026-12-draft-5` onwards),
 * the grievance page, the privacy settings screens (web and mobile) and the landing page all read
 * it. Older notice versions keep their original text, because they are records of what members
 * agreed to.
 *
 * Phase 32 (owner, 2026-12-30): Vouch is run by an individual; there is no registered company yet.
 * When a company is registered, change `name`, `kind` and `address` here and publish a new notice
 * version (members accept it at their next sign-in).
 */
export const OPERATOR = Object.freeze({
  /** The person or company responsible for the data (the "Data Fiduciary"). */
  name: 'Tejas Sangvi',
  /** What kind of operator this is, in plain words. */
  kind: 'an individual (no registered company yet)',
  address: 'Noida, Uttar Pradesh, India',
  grievanceOfficer: 'Tejas Sangvi',
  /** Grievance and support email, shown publicly. */
  email: 'tejasannant@gmail.com',
  /**
   * Days contact data and verification records are kept after an account is deleted, where the law
   * requires it. Must equal the server's `LEGAL_RETENTION_DAYS` default (a test checks this).
   */
  legalRetentionDays: 180,
});

/** The operator in one sentence, for the notice: "Tejas Sangvi, an individual … , Noida, …". */
export const OPERATOR_LINE = `${OPERATOR.name}, ${OPERATOR.kind}, based in ${OPERATOR.address}`;
