import {
  MlsClient,
  type MlsGroup,
  utf8Decode,
} from '@react-native-mls/react-native-mls';
import {
  getMlsEpoch,
  getMlsGroupInfo,
  getMlsWelcome,
  sendMlsCommit,
} from '@/api/mls';
import { storageKey } from '@/constants';
import { mlsClientId, saveMlsClient } from '@/db/mls';
import { getKVStore, removeKVStore, setKVStore } from '@/db/storage';
import { CommitConflict, isConflict, tryCommit } from '@/lib/mls/commit';
import { registerClient } from '@/lib/mls/device';
import { dropGroup, openGroup, syncGroup } from '@/lib/mls/group';
import { groupIdOf } from '@/lib/mls/ids';
import { fromBase64, toBase64 } from '@/util/base64';

export async function joinFromWelcome(
  userId: string,
  client: MlsClient,
  toIdType: string,
  toId: string,
  until?: number,
): Promise<MlsGroup | undefined> {
  const w = await getMlsWelcome(toIdType, toId, mlsClientId(client));
  if (!w) {
    return undefined;
  }
  let group: MlsGroup;
  try {
    group = client.joinGroup(fromBase64(w.welcome)).group;
  } catch (e) {
    console.warn('mls: cannot join from welcome', e);
    return undefined;
  }
  removeKVStore(storageKey.MLS_JOINING_PREFIX + utf8Decode(group.groupId));
  await saveMlsClient(userId, client);
  return syncGroup(userId, client, toIdType, toId, group, until);
}

function joinWithGroupInfo(
  client: MlsClient,
  groupId: string,
  groupInfo: Uint8Array,
) {
  const lostLeaf = getKVStore(storageKey.MLS_LOST_LEAF_PREFIX + groupId);
  if (lostLeaf) {
    try {
      return client.joinGroupExternal(groupInfo, {
        removeIndex: Number(lostLeaf),
      });
    } catch (e) {
      console.warn('mls: our old leaf is gone, joining as a new member', e);
    }
  }
  return client.joinGroupExternal(groupInfo);
}

async function joinExternal(
  userId: string,
  client: MlsClient,
  toIdType: string,
  toId: string,
): Promise<MlsGroup> {
  await registerClient(userId, client);
  const groupInfo = await getMlsGroupInfo(toIdType, toId);
  if (!groupInfo) {
    throw new Error('mls: the group has no group info to join with');
  }
  const groupId = groupIdOf(userId, toIdType, toId);
  const { group, commit } = joinWithGroupInfo(
    client,
    groupId,
    fromBase64(groupInfo),
  );
  const clientId = mlsClientId(client);
  setKVStore(storageKey.MLS_JOINING_PREFIX + groupId, clientId);
  await saveMlsClient(userId, client);
  try {
    await sendMlsCommit({
      toIdType,
      toId,
      clientId,
      epoch: group.epoch - 1,
      commit: toBase64(commit),
      groupInfo: toBase64(group.groupInfo()),
    });
  } catch (e) {
    if (isConflict(e)) {
      await dropGroup(userId, client, group);
      throw new CommitConflict();
    }
    // It may still have been stored: openGroup finds out on the next use.
    throw e;
  }
  removeKVStore(storageKey.MLS_JOINING_PREFIX + groupId);
  removeKVStore(storageKey.MLS_LOST_LEAF_PREFIX + groupId);
  return group;
}

export async function ensureGroup(
  userId: string,
  client: MlsClient,
  toIdType: string,
  toId: string,
): Promise<MlsGroup> {
  let group = await openGroup(userId, client, toIdType, toId);
  if (group) {
    group = await syncGroup(userId, client, toIdType, toId, group);
  }
  group ??= await joinFromWelcome(userId, client, toIdType, toId);
  if (!group) {
    if ((await getMlsEpoch(toIdType, toId)) > 0) {
      return joinExternal(userId, client, toIdType, toId);
    }
    group = client.createGroup(groupIdOf(userId, toIdType, toId)).group;
    removeKVStore(storageKey.MLS_JOINING_PREFIX + utf8Decode(group.groupId));
  }
  if (group.epoch === 0) {
    // The first commit claims the room for this group and uploads its GroupInfo.
    await tryCommit(userId, client, toIdType, toId, group, group.update());
  }
  return group;
}
