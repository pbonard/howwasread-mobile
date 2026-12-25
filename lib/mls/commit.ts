import {
  type CommitBundle,
  MlsClient,
  type MlsGroup,
} from '@react-native-mls/react-native-mls';
import { AxiosError } from 'axios';
import { sendMlsCommit } from '@/api/mls';
import { mlsClientId, saveMlsClient } from '@/db/mls';
import { MlsIdentity } from '@/types/mls';
import { toBase64 } from '@/util/base64';

export class CommitConflict extends Error {
  message = 'The conversation is busy, please try again';
}

export function isConflict(e: unknown): boolean {
  return e instanceof AxiosError && e.response?.status === 409;
}

// The server stores a commit together with the GroupInfo of the epoch it leads
// to, but we may only merge the commit once it is accepted: merge it in a copy.
function groupInfoAfter(client: MlsClient, bundle: CommitBundle): Uint8Array {
  const copy = MlsClient.restore(client.exportClientState());
  try {
    const group = copy.importGroup(bundle.groupState);
    group.mergePendingCommit();
    return group.groupInfo();
  } finally {
    copy.dispose();
  }
}

export async function tryCommit(
  userId: string,
  client: MlsClient,
  toIdType: string,
  toId: string,
  group: MlsGroup,
  bundle: CommitBundle,
  added?: MlsIdentity[],
): Promise<void> {
  const epoch = group.epoch;
  const groupInfo = groupInfoAfter(client, bundle);
  await saveMlsClient(userId, client);
  try {
    await sendMlsCommit({
      toIdType,
      toId,
      clientId: mlsClientId(client),
      epoch,
      commit: toBase64(bundle.commit),
      welcome: bundle.welcome && toBase64(bundle.welcome),
      added,
      groupInfo: toBase64(groupInfo),
    });
  } catch (e) {
    if (isConflict(e)) {
      group.clearPendingCommit();
      throw new CommitConflict();
    }
    throw e;
  }
  group.mergePendingCommit();
  await saveMlsClient(userId, client);
}
