import { FlatList, StyleSheet } from "react-native";
import { useGetChatRoomInfo, useGetInfiniteMessages } from "@/hooks/useChat";
import { addDatabaseChangeListener, useSQLiteContext } from "expo-sqlite";
import { useEffect, useMemo, useState } from "react";
import { Message } from "@/types/chat";
import { stringify as uuidStringify } from "uuid";
import MessageItem from "@/components/chat/MessageItem";
import { useLocalSearchParams } from "expo-router";
import { findNewMessage } from "@/db/message";
import { useGetMyProfile } from "@/hooks/useProfile";
import { getKVStore } from "@/db/storage";
import { storageKey, contentType, roomType } from "@/constants";

type RoomMessage = Omit<Message, "roomId">;

function isBlockEvent(message: RoomMessage) {
  return message.contentType === contentType.BLOCK || message.contentType === contentType.UNBLOCK;
}

// newest first, without a block or unblock that repeats the one before it: reporting someone blocked blocks them again
function withoutRepeatedBlocks(messages: RoomMessage[]) {
  return messages.filter((message, index) => {
    if (!isBlockEvent(message)) return true;
    const before = messages.slice(index + 1).find(isBlockEvent);
    return message.contentType !== before?.contentType;
  });
}

export default function MessageList() {
  const db = useSQLiteContext();
  const { id: roomId } = useLocalSearchParams();
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useGetInfiniteMessages(db, String(roomId));
  const { data: myProfile } = useGetMyProfile();
  const { data: roomInfo } = useGetChatRoomInfo(String(roomId));

  const isGroup =
    (roomInfo?.type ?? getKVStore(storageKey.ROOM_TYPE_PREFIX + String(roomId))) === roomType.GROUP;

  const [liveMessages, setLiveMessages] = useState<RoomMessage[]>([]);
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());

  const allMessages = useMemo(() => {
    const fetchedMessages = data?.pages?.flat() || [];
    return withoutRepeatedBlocks(
      [...liveMessages, ...fetchedMessages]
        .filter((m) => !deletedIds.has(m.id))
        // files are saved after they are downloaded, maybe after newer messages
        .sort((a, b) => (a.id < b.id ? 1 : -1)),
    );
  }, [data?.pages, liveMessages, deletedIds]);

  useEffect(() => {
    const subscription = addDatabaseChangeListener(async (event) => {
      const newMessageRaw = await findNewMessage(db, event.rowId);
      if (!newMessageRaw) return;
      if (roomId !== uuidStringify(newMessageRaw.room_id)) return;
      const newMessage: RoomMessage = {
        id: uuidStringify(newMessageRaw.id),
        fromId: uuidStringify(newMessageRaw.from_id),
        contentType: newMessageRaw.content_type,
        contents: JSON.parse(newMessageRaw.contents),
        createdAt: newMessageRaw.created_at,
      };
      if (newMessage.contentType === contentType.DELETE) {
        setLiveMessages((prev) =>
          prev.filter((m) => m.id !== newMessage.contents[0]),
        );
        return;
      }
      setLiveMessages((prev) => [newMessage, ...prev]);
    });

    return () => {
      subscription.remove();
    };
  }, [db, roomId]);

  const handleEndReached = () => {
    if (hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  };

  return (
    <FlatList
      data={allMessages}
      renderItem={({ item, index }) => {
        const olderMessage = allMessages[index + 1];
        if (!olderMessage) {
          return (
            <MessageItem
              message={item}
              isDayFirst={true}
              showName={isGroup}
              successDelete={(id) => {
                setLiveMessages((prev) => prev.filter((m) => m.id !== id));
                setDeletedIds((prev) => new Set(prev).add(id));
              }}
            />
          );
        }
        const currentMsgDate = new Date(item.createdAt).toLocaleDateString();
        const olderMsgDate = new Date(
          olderMessage.createdAt,
        ).toLocaleDateString();
        const olderMsgFromId = olderMessage.fromId;
        const isDayFirst = currentMsgDate !== olderMsgDate;
        const isFromChange = olderMsgFromId !== item.fromId;
        const isMyId = item.fromId === (myProfile?.id ?? getKVStore(storageKey.MY_ID));
        const wasEvent =
          olderMessage.contentType === contentType.PARTICIPATE ||
          olderMessage.contentType === contentType.CREATE ||
          olderMessage.contentType === contentType.UNBLOCK;
        return (
          <MessageItem
            message={item}
            isDayFirst={isDayFirst}
            showName={
              (wasEvent || isFromChange || isDayFirst) && !isMyId && isGroup
            }
            successDelete={(id) => {
              console.log("success delete change live messages state ...")
              setLiveMessages((prev) => prev.filter((m) => m.id !== id));
              setDeletedIds((prev) => new Set(prev).add(id));
            }}
          />
        );
      }}
      keyExtractor={(item, index) => `${item.id}-${index}`}
      contentContainerStyle={styles.contentContainer}
      onEndReached={handleEndReached}
      onEndReachedThreshold={0.5}
      inverted={true}
    />
  );
}

const styles = StyleSheet.create({
  contentContainer: {
    backgroundColor: "transparent",
  },
});
