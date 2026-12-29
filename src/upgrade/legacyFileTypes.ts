/**
 * The file types a vault restore accepts: `.qd`, what the export writes, and `.qcli`, what servers before 3.1 wrote
 * (the content format did not change). Export only ever writes `.qd`. This is the only place the old extension remains.
 */
export const RESTORE_FILE_ACCEPT = '.qd,.qcli,application/json';
