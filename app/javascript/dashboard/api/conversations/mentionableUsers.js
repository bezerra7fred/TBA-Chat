/* global axios */

// Only the server decides who may be mentioned in a conversation. The global
// axios carries the access-token/client/uid headers; importing the package
// directly would send the request unauthenticated.
export default {
  get(accountId, conversationId) {
    return axios.get(
      `/api/v1/accounts/${accountId}/conversations/${conversationId}/mentionable_users`
    );
  },
};
