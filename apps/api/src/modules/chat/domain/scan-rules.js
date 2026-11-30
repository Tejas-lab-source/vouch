// @ts-check
// Moved to the shared @vouch/domain package (Phase 15B, ADR 0042), unchanged, so chat and the
// club feed use the same rules (ids and versions keep their precision history).
export { SCAN_RULES, scanMessage } from '@vouch/domain/text-safety';
