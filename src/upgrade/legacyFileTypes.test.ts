import { describe, expect, it } from 'vitest';
import { RESTORE_FILE_ACCEPT } from './legacyFileTypes';

describe('RESTORE_FILE_ACCEPT', () => {
  it('takes a backup exported by 3.1 (.qd) and one exported by 3.0 (.qcli)', () => {
    const accepted = RESTORE_FILE_ACCEPT.split(',');
    expect(accepted).toContain('.qd');
    expect(accepted).toContain('.qcli');
  });
});
