// @ts-check
// The shared text rules, re-exported so the application layer reaches them through this
// module's own domain (the boundary rules allow only own domain and contracts there).
export { checkProfileText } from '@vouch/domain/text-safety';
