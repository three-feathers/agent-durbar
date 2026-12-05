- **Agent text out of the app's own log lines** (spec 120): when something fails, Agent Durbar's terminal and developer log lines now name only the place, the kind of error and a code, never the error's message, an agent app's stderr, a reply or a tool's arguments. Checked with planted-marker unit tests and fake agent apps, one per log, each with a mutant.
  Security: yes
