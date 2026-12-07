/* global axios */

// Personal Outlook mailbox of the signed-in user. No call sends a user id or an
// address that selects the mailbox: the server derives it from the session.
const URL = '/api/v1/email';
const id = value => encodeURIComponent(value);

export default {
  getConnection: () => axios.get(`${URL}/connection`),
  authorize: () => axios.post(`${URL}/connection/authorize`),
  disconnect: () => axios.delete(`${URL}/connection`),
  getFolders: () => axios.get(`${URL}/folders`),
  getMessages: params => axios.get(`${URL}/messages`, { params }),
  getMessage: messageId => axios.get(`${URL}/messages/${id(messageId)}`),
  setRead: (messageId, isRead) =>
    axios.patch(`${URL}/messages/${id(messageId)}`, { is_read: isRead }),
  send: payload => axios.post(`${URL}/messages`, payload),
  respond: (messageId, action, payload) =>
    axios.post(`${URL}/messages/${id(messageId)}/${action}`, payload),
  getAttachment: (messageId, attachmentId) =>
    axios.get(
      `${URL}/messages/${id(messageId)}/attachments/${id(attachmentId)}`,
      { responseType: 'blob' }
    ),
  getImage: token =>
    axios.get(`${URL}/image`, { params: { token }, responseType: 'blob' }),
  getUnreadCount: () => axios.get(`${URL}/unread_count`),
  sync: () => axios.post(`${URL}/sync`),
};
