/* global axios */
import ApiClient from './ApiClient';

// Reminders are scoped to the signed-in user on the server: the URL carries
// no account or user id.
class RemindersAPI extends ApiClient {
  constructor() {
    super('reminders');
  }

  get() {
    return axios.get(this.url);
  }

  create(payload) {
    return axios.post(this.url, { reminder: payload });
  }

  update(id, payload) {
    return axios.patch(`${this.url}/${id}`, { reminder: payload });
  }

  delete(id) {
    return axios.delete(`${this.url}/${id}`);
  }

  complete(id) {
    return axios.post(`${this.url}/${id}/complete`);
  }

  reopen(id) {
    return axios.post(`${this.url}/${id}/reopen`);
  }
}

export default new RemindersAPI();
