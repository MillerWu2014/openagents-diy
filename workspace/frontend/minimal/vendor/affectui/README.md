# affectUI — local source copy

Free MIT components from https://github.com/flohoeller/affectui.
`upstream.json` records the source registry URLs and original source digests.
These URLs are provenance only: the app never reads the registry or an MCP server.
All code, SVG icons, styles, and animation are bundled locally; React is the only dependency.

AgentTeams changes: existing system fonts and theme tokens; Chinese/English labels;
controlled Thinking Loader phases (no simulated progress); a recorded/unknown-result
execution state; reliable local clipboard handling. Feedback, speech simulation,
and tool retries are not exposed. Message retry creates a new authenticated request;
it does not directly repeat a shell/tool action. Existing messages remain unchanged.
