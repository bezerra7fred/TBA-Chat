/* global axios */

// Personal Microsoft Teams chats of the signed-in user. Paths carry local chat
// ids only; the server derives the Teams account from the session.
const URL = '/api/v1/teams';
const id = value => encodeURIComponent(value);

export default {
  getConnection: () => axios.get(`${URL}/connection`),
  authorize: () => axios.post(`${URL}/connection/authorize`),
  disconnect: () => axios.delete(`${URL}/connection`),
  getChats: () => axios.get(`${URL}/chats`),
  markRead: chatId => axios.post(`${URL}/chats/${id(chatId)}/read`),
  getMessages: (chatId, pageToken) =>
    axios.get(`${URL}/chats/${id(chatId)}/messages`, {
      params: pageToken ? { page_token: pageToken } : {},
    }),
  send: (chatId, payload) =>
    axios.post(`${URL}/chats/${id(chatId)}/messages`, payload),
  dismissOutgoing: clientRef =>
    axios.delete(`${URL}/outgoing_messages/${id(clientRef)}`),
  getHostedContent: token =>
    axios.get(`${URL}/hosted_content`, {
      params: { token },
      responseType: 'blob',
    }),
  getUnreadCount: () => axios.get(`${URL}/unread_count`),
  sync: () => axios.post(`${URL}/sync`),
};
