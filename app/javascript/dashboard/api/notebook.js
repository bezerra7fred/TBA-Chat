/* global axios */
import ApiClient from './ApiClient';

// The notebook is scoped to the signed-in user on the server: the URL carries
// no account or user id.
class NotebookAPI extends ApiClient {
  constructor() {
    super('notebook');
  }

  getState() {
    return axios.get(this.url);
  }

  updateActiveTab(activeTabId) {
    return axios.patch(this.url, { notebook: { active_tab_id: activeTabId } });
  }

  createTab(payload) {
    return axios.post(`${this.baseUrl()}/notebook_tabs`, {
      notebook_tab: payload,
    });
  }

  updateTab(id, payload) {
    return axios.patch(`${this.baseUrl()}/notebook_tabs/${id}`, {
      notebook_tab: payload,
    });
  }

  // Closing a tab archives the note; its content stays on the server.
  archiveTab(id) {
    return axios.post(`${this.baseUrl()}/notebook_tabs/${id}/archive`);
  }

  reopenTab(id) {
    return axios.post(`${this.baseUrl()}/notebook_tabs/${id}/reopen`);
  }

  // Permanent removal; the interface confirms before calling it.
  deleteTab(id) {
    return axios.delete(`${this.baseUrl()}/notebook_tabs/${id}`);
  }
}

export default new NotebookAPI();
