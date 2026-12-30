import memory, { trimChatId } from "./memory.js";

// Resolve the Telegram chat ID that should receive a notification for a given
// address, using the override cascade (most specific wins):
//
//   address.notify.chatId
//     ?? parentItem(extendedKey/descriptor).notify.chatId
//     ?? collection.notify.chatId
//     ?? global db.telegram.chatId
//
// A blank or missing chatId at any level falls through to the next, so a blank
// override simply means "use the inherited default".
const resolveNotifyChatId = ({ addr, parentItem, collectionName }) => {
  const collection = memory.db.collections?.[collectionName];
  return (
    trimChatId(addr?.notify?.chatId) ||
    trimChatId(parentItem?.notify?.chatId) ||
    trimChatId(collection?.notify?.chatId) ||
    trimChatId(memory.db.telegram?.chatId) ||
    null
  );
};

export default resolveNotifyChatId;
