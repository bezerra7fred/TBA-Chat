import axios from 'axios';

// Only the server decides who may be mentioned in a conversation.
export default {
  get(accountId, conversationId) {
    return axios.get(
      `/api/v1/accounts/${accountId}/conversations/${conversationId}/mentionable_users`
    );
  },
};
