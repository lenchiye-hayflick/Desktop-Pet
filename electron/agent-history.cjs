const MAX_RUNS = 30;

function createAgentHistory() {
  const runs = [];

  return {
    add(run) {
      const entry = {
        id: run.id,
        title: run.title,
        status: run.status,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt ?? Date.now(),
        logs: Array.isArray(run.logs) ? run.logs : [],
      };

      runs.unshift(entry);
      runs.splice(MAX_RUNS);

      return entry;
    },

    list() {
      return runs.slice();
    },
  };
}

module.exports = {
  createAgentHistory,
};
