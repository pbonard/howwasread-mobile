import {
  MlsClient,
  type MlsGroup,
  utf8Decode,
} from '@react-native-mls/react-native-mls';
import { claimKeyPackages, getMlsClients } from '@/api/mls';
import { mlsIdentity } from '@/db/mls';
import { tryCommit } from '@/lib/mls/commit';
import { identityOf } from '@/lib/mls/ids';
import { fromBase64 } from '@/util/base64';

export async function reconcileMembers(
  userId: string,
  client: MlsClient,
  toIdType: string,
  toId: string,
  group: MlsGroup,
): Promise<void> {
  const identity = mlsIdentity(client);
  const fresh = (await getMlsClients(toIdType, toId)).filter(
    (c) => identityOf(c) !== identity,
  );
  const freshIds = fresh.map(identityOf);
  const local = group.members().map((m) => utf8Decode(m.identity));
  const gone = local.filter((id) => id !== identity && !freshIds.includes(id));
  if (gone.length > 0) {
    const bundle = group.removeMembersByIdentity(gone);
    await tryCommit(userId, client, toIdType, toId, group, bundle);
  }
  const missing = fresh.filter((c) => !local.includes(identityOf(c)));
  if (missing.length > 0) {
    const claimed = await claimKeyPackages({
      toIdType,
      toId,
      clients: missing,
    });
    if (claimed.length > 0) {
      const bundle = group.addMembers(
        claimed.map((c) => fromBase64(c.keyPackage)),
      );
      const added = claimed.map(({ memberId, clientId }) => ({
        memberId,
        clientId,
      }));
      await tryCommit(userId, client, toIdType, toId, group, bundle, added);
    }
  }
}
