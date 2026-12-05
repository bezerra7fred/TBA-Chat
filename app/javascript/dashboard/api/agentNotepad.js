/* global axios */
import ApiClient from './ApiClient';

// A single private resource per agent inside the current account. The URL is
// `/api/v1/accounts/:account_id/agent_notepad`, so the account comes from the
// route just like the other account-scoped clients.
class AgentNotepad extends ApiClient {
  constructor() {
    super('agent_notepad', { accountScoped: true });
  }

  update(content) {
    return axios.put(this.url, { agent_notepad: { content } });
  }
}

export default new AgentNotepad();
