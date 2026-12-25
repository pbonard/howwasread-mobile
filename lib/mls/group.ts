import {
  MlsClient,
  MlsError,
  type MlsGroup,
  utf8Decode,
} from '@react-native-mls/react-native-mls';
import { getMlsCommits } from '@/api/mls';
import { storageKey } from '@/constants';
import { mlsClientId, saveMlsClient } from '@/db/mls';
import { getKVStore, removeKVStore, setKVStore } from '@/db/storage';
import { groupIdOf } from '@/lib/mls/ids';
import { fromBase64 } from '@/util/base64';

const COMMITS_PAGE = 100;

function findGroup(client: MlsClient, groupId: string) {
  try {
    return client.loadGroup(groupId);
  } catch (e) {
    if (MlsError.is(e, 'GROUP_NOT_FOUND')) {
      return undefined;
    }
    throw e;
  }
}

export async function dropGroup(
  userId: string,
  client: MlsClient,
  group: MlsGroup,
): Promise<undefined> {
  const groupId = utf8Decode(group.groupId);
  client.deleteGroup(groupId);
  removeKVStore(storageKey.MLS_JOINING_PREFIX + groupId);
  await saveMlsClient(userId, client);
  return undefined;
}

export async function openGroup(
  userId: string,
  client: MlsClient,
  toIdType: string,
  toId: string,
): Promise<MlsGroup | undefined> {
  const groupId = groupIdOf(userId, toIdType, toId);
  const group = findGroup(client, groupId);
  const clientId = mlsClientId(client);
  if (
    !group ||
    // If it equals our client id, the app died or lost the network while joining
    // (joinExternal in join.ts), so the server may not have our join and nobody
    // could read what we send.
    getKVStore(storageKey.MLS_JOINING_PREFIX + groupId) !== clientId
  ) {
    return group;
  }
  const joinEpoch = group.epoch - 1;
  const [c] = await getMlsCommits(toIdType, toId, joinEpoch);
  if (c?.epoch !== joinEpoch || c.fromClientId !== clientId) {
    return dropGroup(userId, client, group);
  }
  removeKVStore(storageKey.MLS_JOINING_PREFIX + groupId);
  return group;
}

// Old epochs' keys are deleted after a few commits, so to read a message stop at
// its epoch (until) instead of going to the latest one.
export async function syncGroup(
  userId: string,
  client: MlsClient,
  toIdType: string,
  toId: string,
  group: MlsGroup,
  until = Infinity,
): Promise<MlsGroup | undefined> {
  const clientId = mlsClientId(client);
  while (true) {
    const commits = await getMlsCommits(toIdType, toId, group.epoch);
    // The app died or lost the network while sending our commit (tryCommit in
    // commit.ts) and the server never got it. Drop it, or it blocks the next one.
    if (commits.length === 0 && group.hasPendingCommit) {
      group.clearPendingCommit();
    }
    for (const c of commits) {
      if (group.epoch >= until) {
        return group;
      }
      try {
        if (c.fromClientId === clientId && group.hasPendingCommit) {
          group.mergePendingCommit();
        } else {
          if (group.hasPendingCommit) {
            group.clearPendingCommit();
          }
          const r = group.processMessage(fromBase64(c.commit));
          // Quitting a chat doesn't drop the MLS group. It is dropped here, by the
          // commit of another user who removed us (reconcileMembers in members.ts).
          if (r.type === 'commit' && r.removedSelf) {
            return dropGroup(userId, client, group);
          }
        }
      } catch (e) {
        console.warn('mls: cannot apply commit, dropping the group', e);
        setKVStore(
          storageKey.MLS_LOST_LEAF_PREFIX + utf8Decode(group.groupId),
          String(group.ownIndex),
        );
        return dropGroup(userId, client, group);
      }
      await saveMlsClient(userId, client);
    }
    if (commits.length < COMMITS_PAGE) {
      return group;
    }
  }
}
