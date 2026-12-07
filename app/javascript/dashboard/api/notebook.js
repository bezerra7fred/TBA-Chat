/* global axios */
import ApiClient from './ApiClient';

// Proof that this page session typed the notebook password. The token lives
// only in the notebook store's memory and goes in this header.
export const UNLOCK_HEADER = 'X-Notebook-Unlock';

const withUnlock = token =>
  token ? { headers: { [UNLOCK_HEADER]: token } } : {};

// The notebook is scoped to the signed-in user on the server: the URL carries
// no account or user id. The last argument of each call is the unlock token,
// needed only while the notebook has a password.
class NotebookAPI extends ApiClient {
  constructor() {
    super('notebook');
  }

  getState(token) {
    return axios.get(this.url, withUnlock(token));
  }

  updateActiveTab(activeTabId, token) {
    return axios.patch(
      this.url,
      { notebook: { active_tab_id: activeTabId } },
      withUnlock(token)
    );
  }

  createTab(payload, token) {
    return axios.post(
      `${this.baseUrl()}/notebook_tabs`,
      { notebook_tab: payload },
      withUnlock(token)
    );
  }

  updateTab(id, payload, token) {
    return axios.patch(
      `${this.baseUrl()}/notebook_tabs/${id}`,
      { notebook_tab: payload },
      withUnlock(token)
    );
  }

  // Closing a tab archives the note; its content stays on the server.
  archiveTab(id, token) {
    return axios.post(
      `${this.baseUrl()}/notebook_tabs/${id}/archive`,
      {},
      withUnlock(token)
    );
  }

  reopenTab(id, token) {
    return axios.post(
      `${this.baseUrl()}/notebook_tabs/${id}/reopen`,
      {},
      withUnlock(token)
    );
  }

  // Permanent removal; the interface confirms before calling it.
  deleteTab(id, token) {
    return axios.delete(
      `${this.baseUrl()}/notebook_tabs/${id}`,
      withUnlock(token)
    );
  }

  unlock(password) {
    return axios.post(`${this.url}/unlock`, { password });
  }

  // Sets or changes the password; changing needs the current one.
  setPassword(password, currentPassword, token) {
    return axios.put(
      `${this.url}/password`,
      { password, current_password: currentPassword },
      withUnlock(token)
    );
  }

  removePassword(currentPassword, token) {
    return axios.delete(`${this.url}/password`, {
      data: { current_password: currentPassword },
      ...withUnlock(token),
    });
  }
}

export default new NotebookAPI();
