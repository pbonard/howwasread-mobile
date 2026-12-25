import { type SQLiteDatabase } from "expo-sqlite";
import { getChatRoomInfo, sendMessage } from "@/api/chat";
import { contentType, roomType, storageKey } from "@/constants";
import { hasMessage, saveRecentMessage } from "@/db/message";
import { loadMlsClient, saveMlsClient } from "@/db/mls";
import { getKVStore, setKVStore } from "@/db/storage";
import { CommitConflict } from "@/lib/mls/commit";
import { openGroup, syncGroup } from "@/lib/mls/group";
import { ensureGroup, joinFromWelcome } from "@/lib/mls/join";
import { reconcileMembers } from "@/lib/mls/members";
import { withMls } from "@/lib/mls/queue";
import { MessagingResponse, SendMessagingRequest } from "@/types/chat";
import { fromBase64, toBase64 } from "@/util/base64";

const UNREADABLE_TEXT = "(encrypted message)";

const CONFLICT_RETRIES = 3;

async function toIdTypeOf(m: MessagingResponse): Promise<string> {
  if (m.roomId === m.fromId) {
    return roomType.PERSONAL;
  }
  let toIdType = getKVStore(storageKey.ROOM_TYPE_PREFIX + m.roomId);
  if (!toIdType) {
    toIdType = (await getChatRoomInfo(m.roomId)).type;
    setKVStore(storageKey.ROOM_TYPE_PREFIX + m.roomId, toIdType);
  }
  return toIdType;
}

async function sealMessage(
  body: SendMessagingRequest,
): Promise<SendMessagingRequest> {
  const userId = getKVStore(storageKey.MY_ID);
  const { toIdType, toId } = body;
  const client = await loadMlsClient(userId);
  for (let attempt = 0; ; attempt++) {
    try {
      const group = await ensureGroup(userId, client, toIdType, toId);
      await reconcileMembers(userId, client, toIdType, toId, group);
      const epoch = group.epoch;
      const { ciphertext } = group.encrypt(body.contents[0]);
      await saveMlsClient(userId, client);
      return {
        ...body,
        contentType: contentType.MLS,
        contents: [String(epoch), toBase64(ciphertext)],
      };
    } catch (e) {
      if (e instanceof CommitConflict && attempt < CONFLICT_RETRIES) {
        continue;
      }
      throw e;
    }
  }
}

export async function sendMlsMessage(
  db: SQLiteDatabase,
  body: SendMessagingRequest,
): Promise<{ id: string }> {
  return withMls(async () => {
    const { id } = await sendMessage(await sealMessage(body));
    await saveRecentMessage(db, {
      id,
      roomId: body.toId,
      fromId: getKVStore(storageKey.MY_ID),
      contentType: body.contentType,
      contents: body.contents,
    });
    return { id };
  });
}

// Call it inside withMls.
export async function decryptMessage(
  db: SQLiteDatabase,
  m: MessagingResponse,
): Promise<MessagingResponse> {
  if (m.contentType !== contentType.MLS) {
    return m;
  }
  const userId = getKVStore(storageKey.MY_ID);
  // The user logged out while this message was waiting: don't save it.
  if (!userId) {
    throw new Error("mls: logged out, dropping the message");
  }
  if (await hasMessage(db, m.id)) {
    return m;
  }
  const unreadable = {
    ...m,
    contentType: contentType.TEXT,
    contents: [UNREADABLE_TEXT],
  };
  try {
    const [rawEpoch, sealed] = m.contents;
    const epoch = Number(rawEpoch);
    if (!sealed) {
      return unreadable;
    }
    const toIdType = await toIdTypeOf(m);
    const toId = m.roomId;
    const client = await loadMlsClient(userId);
    let group = await openGroup(userId, client, toIdType, toId);
    if (group && epoch > group.epoch) {
      group = await syncGroup(userId, client, toIdType, toId, group, epoch);
    }
    // No group yet, or the sync dropped it because we were removed (we left the
    // room and came back): someone may have added us again.
    group ??= await joinFromWelcome(userId, client, toIdType, toId, epoch);
    if (!group) {
      return unreadable;
    }
    const r = group.processMessage(fromBase64(sealed));
    await saveMlsClient(userId, client);
    if (r.type !== "application") {
      return unreadable;
    }
    return { ...m, contentType: contentType.TEXT, contents: [r.text()] };
  } catch (e) {
    console.warn("mls: cannot decrypt message", m.id, e);
    return unreadable;
  }
}
